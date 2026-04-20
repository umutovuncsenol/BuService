export interface PredictRequest {
  line_id: string
  stop_id: string
  stop_sequence: number
  stop_type: string
  day_of_week: number
  hour_of_day: number
  time_bucket: string
  weather_condition: string
  traffic_level: string
  speed_factor: number
  minutes_to_next_bus: number
  dwell_time_min: number
  passengers_boarding: number
  passengers_alighting: number
}

export interface PredictResponse {
  predicted_delay_min: number
  predicted_passengers_waiting: number
  delay_level: 'on_time' | 'low' | 'moderate' | 'high'
  crowd_level: 'empty' | 'low' | 'medium' | 'high'
}

export async function predict(req: PredictRequest): Promise<PredictResponse> {
  const res = await fetch('/api/predict', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

export async function fetchStops(): Promise<Record<string, string[]>> {
  const res = await fetch('/api/stops')
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}
