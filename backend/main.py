from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import json
import os
import numpy as np

MODELS_DIR = os.path.join(os.path.dirname(__file__), "models")
FRONTEND_DIST = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")

models = {}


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


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/stops")
def stops():
    enc = models["encoders"]
    stop_ids = list(enc["stop_id"].keys())
    result = {}
    for stop_id in stop_ids:
        parts = stop_id.split("-")
        if len(parts) == 3:
            line = parts[1]
            if line not in result:
                result[line] = []
            result[line].append(stop_id)
    for line in result:
        result[line].sort()
    return result


if os.path.isdir(FRONTEND_DIST):
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="static")
