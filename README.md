# BuService

BuService is a hackathon project that predicts bus delays and passenger density for public transport routes in Sivas. It combines machine-learning predictions with timetables, stop data, current weather, time-based traffic pressure, and an interactive route map.

## Highlights

- Delay and waiting-passenger predictions using CatBoost regression models
- Five routes with structured stop and timetable data
- Estimated arrival time for a selected route and stop
- Weather-aware and time-aware traffic conditions
- Interactive Leaflet map with routes, stops, and estimated bus positions
- Passenger-density and delay-level indicators
- Responsive React interface
- FastAPI backend that serves both the API and production frontend

## How It Works

The prediction service combines categorical and numerical features including:

- Route and stop identifiers
- Stop sequence and stop type
- Day of week and time bucket
- Weather and traffic conditions
- Speed and dwell-time factors
- Timetable-derived time to the next bus
- Passenger boarding and alighting estimates

Two CatBoost regression models estimate delay in minutes and the number of passengers waiting at a stop.

## Tech Stack

| Layer | Technologies |
|---|---|
| Backend | Python, FastAPI, Uvicorn |
| Machine learning | CatBoost, NumPy |
| Frontend | React, TypeScript, Vite |
| Mapping | Leaflet, OpenStreetMap |
| External data | Open-Meteo API |

## Project Structure

```text
.
├── backend/
│   ├── main.py
│   ├── bus_stops.csv
│   ├── bus_trips.csv
│   ├── requirements.txt
│   └── models/
│       ├── model_delay.cbm
│       ├── model_crowd.cbm
│       ├── encoders.json
│       └── model_metadata.json
├── frontend/
│   └── src/
│       ├── App.tsx
│       ├── api.ts
│       └── App.css
└── deploy.sh
```

## Getting Started

### Prerequisites

- Python 3.10+
- Node.js and npm

### Build the Frontend

```bash
cd frontend
npm install
npm run build
```

### Start the Backend

```bash
cd ../backend
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

Open `http://localhost:8000`.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/predict` | Predict delay and passenger density |
| `GET` | `/api/stops` | Return routes and stops |
| `GET` | `/api/bus-position/{line_id}` | Estimate the current bus position |
| `GET` | `/api/weather` | Return current weather and traffic context |
| `GET` | `/api/health` | Service health check |

## Routes

| Route | Stops |
|---|---:|
| L01 | 14 |
| L02 | 11 |
| L03 | 9 |
| L04 | 12 |
| L05 | 16 |

## My Contributions

My work on this team project included:

- FastAPI endpoints and prediction-service integration
- CatBoost model loading and feature preparation
- Timetable, stop, weather, and traffic logic
- Estimated bus-position calculations
- React and TypeScript interface development
- Leaflet map integration and prediction visualization
- Deployment preparation and end-to-end integration

## Project Background

BuService was developed collaboratively for a hackathon. This repository preserves the original commit history and contributor attribution.
