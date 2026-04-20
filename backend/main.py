from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import json
import os
import numpy as np
import urllib.request

MODELS_DIR = os.path.join(os.path.dirname(__file__), "models")
FRONTEND_DIST = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")

models = {}

SIVAS_LAT = 39.7477
SIVAS_LON = 37.0179


def get_time_bucket(hour: int) -> str:
    if 5 <= hour < 7:
        return "early_morning"
    elif 7 <= hour < 9:
        return "morning_rush"
    elif 9 <= hour < 12:
        return "midday"
    elif 12 <= hour < 14:
        return "lunch"
    elif 14 <= hour < 17:
        return "afternoon"
    elif 17 <= hour < 19:
        return "evening_rush"
    elif 19 <= hour < 23:
        return "evening"
    else:
        return "early_morning"


def get_delay_level(delay: float) -> str:
    if delay <= 0:
        return "on_time"
    elif delay <= 2:
        return "low"
    elif delay <= 5:
        return "moderate"
    else:
        return "high"


def get_crowd_level(passengers: float) -> str:
    if passengers < 5:
        return "empty"
    elif passengers < 15:
        return "low"
    elif passengers < 30:
        return "medium"
    else:
        return "high"


def get_time_traffic(hour: int) -> int:
    """Returns a traffic pressure score 0-3 based on time of day."""
    # Morning rush: 07:30-09:00, Lunch: 12:00-13:30, Evening rush: 17:00-19:00
    if 7 <= hour < 9:
        return 3   # peak
    elif hour == 9:
        return 2   # tapering off
    elif 12 <= hour < 14:
        return 2   # lunch rush
    elif 17 <= hour < 19:
        return 3   # peak
    elif hour == 19:
        return 2   # tapering off
    elif 6 <= hour < 23:
        return 1   # normal daytime
    else:
        return 0   # night (23:00-06:00)


def combine_traffic(weather_score: int, time_score: int) -> str:
    total = weather_score + time_score
    if total >= 5:
        return "congested"
    elif total >= 3:
        return "high"
    elif total >= 1:
        return "moderate"
    return "low"


def fetch_weather():
    import datetime
    hour = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3))).hour

    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={SIVAS_LAT}&longitude={SIVAS_LON}"
        f"&current=temperature_2m,precipitation,windspeed_10m,weathercode"
        f"&timezone=Europe/Istanbul"
    )
    try:
        with urllib.request.urlopen(url, timeout=5) as resp:
            data = json.loads(resp.read())
        current = data["current"]
        temp = current["temperature_2m"]
        precip = current["precipitation"]
        wind = current["windspeed_10m"]
        code = current["weathercode"]

        if code in [71, 73, 75, 77, 85, 86]:
            condition = "snow"
        elif code in [51, 53, 55, 61, 63, 65, 80, 81, 82]:
            condition = "rain"
        elif code in [45, 48]:
            condition = "fog"
        elif code in [95, 96, 99]:
            condition = "wind"
        elif code == 0:
            condition = "clear"
        elif code in [1, 2, 3]:
            condition = "cloudy"
        else:
            condition = "clear"

        if wind > 40 or code in [95, 96, 99]:
            weather_score = 3
        elif precip > 2 or code in [71, 73, 75]:
            weather_score = 2
        elif precip > 0 or wind > 20:
            weather_score = 1
        else:
            weather_score = 0

        traffic = combine_traffic(weather_score, get_time_traffic(hour))

        return {
            "temperature": round(temp, 1),
            "precipitation": round(precip, 1),
            "windspeed": round(wind, 1),
            "condition": condition,
            "traffic_level": traffic,
            "weathercode": code,
            "hour": hour,
        }
    except Exception:
        import datetime
        hour = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3))).hour
        return {
            "temperature": None,
            "precipitation": 0,
            "windspeed": 0,
            "condition": "clear",
            "traffic_level": combine_traffic(0, get_time_traffic(hour)),
            "weathercode": 0,
            "hour": hour,
        }


@asynccontextmanager
async def lifespan(app: FastAPI):
    from catboost import CatBoostRegressor
    models["delay"] = CatBoostRegressor()
    models["delay"].load_model(os.path.join(MODELS_DIR, "model_delay.cbm"))
    models["crowd"] = CatBoostRegressor()
    models["crowd"].load_model(os.path.join(MODELS_DIR, "model_crowd.cbm"))
    with open(os.path.join(MODELS_DIR, "encoders.json")) as f:
        models["encoders"] = json.load(f)
    yield
    models.clear()


app = FastAPI(lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class PredictRequest(BaseModel):
    line_id: str
    stop_id: str
    stop_sequence: int
    stop_type: str = "regular"
    day_of_week: int
    hour_of_day: int
    time_bucket: str = ""
    weather_condition: str = "clear"
    traffic_level: str = "moderate"
    speed_factor: float = 0.8
    minutes_to_next_bus: float = 15.0
    dwell_time_min: float = 1.2
    passengers_boarding: int = 6
    passengers_alighting: int = 3


@app.post("/api/predict")
def predict(req: PredictRequest):
    enc = models["encoders"]
    time_bucket = req.time_bucket if req.time_bucket else get_time_bucket(req.hour_of_day)

    def encode(mapping: dict, key: str) -> int:
        return mapping.get(key, 0)

    features = [
        encode(enc["line_id"], req.line_id),
        encode(enc["stop_id"], req.stop_id),
        req.stop_sequence,
        encode(enc["stop_type"], req.stop_type),
        req.day_of_week,
        req.hour_of_day,
        encode(enc["time_bucket"], time_bucket),
        encode(enc["weather_condition"], req.weather_condition),
        encode(enc["traffic_level"], req.traffic_level),
        req.speed_factor,
        req.minutes_to_next_bus,
        req.dwell_time_min,
        req.passengers_boarding,
        req.passengers_alighting,
    ]

    X = np.array([features])
    delay = float(models["delay"].predict(X)[0])
    crowd = float(models["crowd"].predict(X)[0])

    return {
        "predicted_delay_min": round(delay, 2),
        "predicted_passengers_waiting": round(crowd, 1),
        "delay_level": get_delay_level(delay),
        "crowd_level": get_crowd_level(crowd),
    }


@app.get("/api/weather")
def weather():
    return fetch_weather()


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/stops")
def stops():
    import csv
    stops_file = os.path.join(os.path.dirname(__file__), "bus_stops.csv")
    result: dict = {}
    if os.path.isfile(stops_file):
        with open(stops_file, newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                line = row["line_id"]
                if line not in result:
                    result[line] = []
                result[line].append({
                    "stop_id": row["stop_id"],
                    "stop_sequence": int(row["stop_sequence"]),
                    "latitude": float(row["latitude"]),
                    "longitude": float(row["longitude"]),
                    "stop_type": row["stop_type"],
                    "line_name": row["line_name"],
                    "is_terminal": row["is_terminal"] == "1",
                    "is_transfer_hub": row["is_transfer_hub"] == "1",
                    "shelter_available": row["shelter_available"] == "1",
                })
        for line in result:
            result[line].sort(key=lambda x: x["stop_sequence"])
    else:
        enc = models["encoders"]
        for stop_id in enc["stop_id"]:
            parts = stop_id.split("-")
            if len(parts) == 3:
                line = parts[1]
                if line not in result:
                    result[line] = []
                result[line].append({"stop_id": stop_id, "stop_sequence": len(result[line]) + 1,
                                     "latitude": 39.75, "longitude": 37.02, "stop_type": "regular",
                                     "line_name": line, "is_terminal": False})
    return result


if os.path.isdir(FRONTEND_DIST):
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="static")