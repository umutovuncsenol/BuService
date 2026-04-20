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


def load_trips():
    import csv
    trips_file = os.path.join(os.path.dirname(__file__), "bus_trips.csv")
    trips: dict[str, list] = {}
    if not os.path.isfile(trips_file):
        return trips
    with open(trips_file, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            line = row["line_id"]
            if line not in trips:
                trips[line] = []
            # store only time-of-day in minutes
            dep_str = row["planned_departure"]  # "2025-03-01 05:30:00"
            h, m = int(dep_str[11:13]), int(dep_str[14:16])
            trips[line].append(h * 60 + m)
    for line in trips:
        trips[line] = sorted(set(trips[line]))
    return trips


def load_stop_travel_times():
    import csv
    stops_file = os.path.join(os.path.dirname(__file__), "bus_stops.csv")
    # {line_id: {stop_sequence: cumulative_scheduled_min}}
    result: dict[str, dict[int, float]] = {}
    if not os.path.isfile(stops_file):
        return result
    with open(stops_file, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            line = row["line_id"]
            seq = int(row["stop_sequence"])
            t = float(row["scheduled_travel_time_min"])
            if line not in result:
                result[line] = {}
            result[line][seq] = t
    # convert per-stop times to cumulative from stop 1
    for line, seqs in result.items():
        cumulative = 0.0
        for seq in sorted(seqs):
            cumulative += seqs[seq]
            seqs[seq] = cumulative
    return result


def load_stop_coords():
    import csv
    stops_file = os.path.join(os.path.dirname(__file__), "bus_stops.csv")
    # {line_id: [{seq, lat, lon}]}
    result: dict[str, list] = {}
    if not os.path.isfile(stops_file):
        return result
    with open(stops_file, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            line = row["line_id"]
            if line not in result:
                result[line] = []
            result[line].append({
                "seq": int(row["stop_sequence"]),
                "lat": float(row["latitude"]),
                "lon": float(row["longitude"]),
            })
    for line in result:
        result[line].sort(key=lambda x: x["seq"])
    return result


def minutes_to_next_bus(line_id: str, stop_sequence: int) -> float:
    import datetime
    tz = datetime.timezone(datetime.timedelta(hours=3))
    now = datetime.datetime.now(tz)
    now_min = now.hour * 60 + now.minute + now.second / 60

    trips = models.get("trips", {})
    travel_times = models.get("travel_times", {})

    departures = trips.get(line_id, [])
    cum_time = travel_times.get(line_id, {}).get(stop_sequence, 0.0)

    # arrival time at this stop for each trip (minutes since midnight)
    arrivals = [(d + cum_time) % 1440 for d in departures]
    arrivals.sort()

    # find next arrival after now
    future = [a for a in arrivals if a > now_min]
    if future:
        return round(future[0] - now_min, 1)
    # wrap around midnight
    if arrivals:
        return round((arrivals[0] + 1440) - now_min, 1)
    return 15.0


@asynccontextmanager
async def lifespan(app: FastAPI):
    from catboost import CatBoostRegressor
    models["delay"] = CatBoostRegressor()
    models["delay"].load_model(os.path.join(MODELS_DIR, "model_delay.cbm"))
    models["crowd"] = CatBoostRegressor()
    models["crowd"].load_model(os.path.join(MODELS_DIR, "model_crowd.cbm"))
    with open(os.path.join(MODELS_DIR, "encoders.json")) as f:
        models["encoders"] = json.load(f)
    models["trips"] = load_trips()
    models["travel_times"] = load_stop_travel_times()
    models["stop_coords"] = load_stop_coords()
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

    real_minutes = minutes_to_next_bus(req.line_id, req.stop_sequence)
    model_minutes = min(real_minutes, 60.0)  # cap for model input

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
        model_minutes,
        req.dwell_time_min,
        req.passengers_boarding,
        req.passengers_alighting,
    ]

    X = np.array([features])
    delay = float(models["delay"].predict(X)[0])
    crowd = float(models["crowd"].predict(X)[0])

    departures = models.get("trips", {}).get(req.line_id, [])
    first_dep = departures[0] if departures else None
    first_departure_time = f"{first_dep // 60:02d}:{first_dep % 60:02d}" if first_dep is not None else None

    return {
        "predicted_delay_min": round(delay, 2),
        "predicted_passengers_waiting": round(crowd, 1),
        "delay_level": get_delay_level(delay),
        "crowd_level": get_crowd_level(crowd),
        "minutes_to_next_bus": real_minutes,
        "first_departure_time": first_departure_time,
    }


@app.get("/api/bus-position/{line_id}")
def bus_position(line_id: str):
    import datetime
    tz = datetime.timezone(datetime.timedelta(hours=3))
    now = datetime.datetime.now(tz)
    now_min = now.hour * 60 + now.minute + now.second / 60

    departures = models.get("trips", {}).get(line_id, [])
    travel_times = models.get("travel_times", {}).get(line_id, {})
    stop_coords = models.get("stop_coords", {}).get(line_id, [])

    if not departures or not stop_coords:
        return {"latitude": None, "longitude": None}

    sorted_seqs = sorted(travel_times.keys())
    last_cum = travel_times[sorted_seqs[-1]]

    # find the most recently departed trip that is currently running
    active_dep = None
    for dep in sorted(departures, reverse=True):
        elapsed = now_min - dep
        if elapsed < 0:
            elapsed += 1440
        if 0 <= elapsed <= last_cum + 5:
            active_dep = dep
            break

    if active_dep is None:
        # no active trip — show bus at first stop
        return {"latitude": stop_coords[0]["lat"], "longitude": stop_coords[0]["lon"], "active": False}

    elapsed = now_min - active_dep
    if elapsed < 0:
        elapsed += 1440

    # find which segment the bus is in
    coords_by_seq = {s["seq"]: s for s in stop_coords}
    prev_seq, prev_cum = sorted_seqs[0], 0.0
    for seq in sorted_seqs:
        cum = travel_times[seq]
        if elapsed <= cum:
            # bus is between prev_seq and seq
            seg_duration = cum - prev_cum
            seg_elapsed = elapsed - prev_cum
            t = (seg_elapsed / seg_duration) if seg_duration > 0 else 0
            p = coords_by_seq.get(prev_seq)
            n = coords_by_seq.get(seq)
            if p and n:
                lat = p["lat"] + (n["lat"] - p["lat"]) * t
                lon = p["lon"] + (n["lon"] - p["lon"]) * t
                return {"latitude": round(lat, 6), "longitude": round(lon, 6), "active": True,
                        "between": [prev_seq, seq], "progress": round(t, 2)}
            break
        prev_seq, prev_cum = seq, cum

    # trip completed — show at last stop
    last = coords_by_seq.get(sorted_seqs[-1])
    return {"latitude": last["lat"], "longitude": last["lon"], "active": False}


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