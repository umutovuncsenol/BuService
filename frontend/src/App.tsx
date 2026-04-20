import { useState, useEffect } from 'react'
import { predict, fetchStops } from './api'
import type { PredictResponse } from './api'
import './App.css'

const STOPS_BY_LINE: Record<string, string[]> = {
  L01: Array.from({ length: 14 }, (_, i) => `STP-L01-${String(i + 1).padStart(2, '0')}`),
  L02: Array.from({ length: 11 }, (_, i) => `STP-L02-${String(i + 1).padStart(2, '0')}`),
  L03: Array.from({ length: 9 }, (_, i) => `STP-L03-${String(i + 1).padStart(2, '0')}`),
  L04: Array.from({ length: 12 }, (_, i) => `STP-L04-${String(i + 1).padStart(2, '0')}`),
  L05: Array.from({ length: 16 }, (_, i) => `STP-L05-${String(i + 1).padStart(2, '0')}`),
}

const LINE_COLORS: Record<string, string> = {
  L01: '#E53935',
  L02: '#1E88E5',
  L03: '#43A047',
  L04: '#FB8C00',
  L05: '#8E24AA',
}

const WEATHER_OPTIONS = [
  { value: 'clear', emoji: '☀️', label: 'Açık' },
  { value: 'cloudy', emoji: '🌥️', label: 'Bulutlu' },
  { value: 'fog', emoji: '🌫️', label: 'Sisli' },
  { value: 'rain', emoji: '🌧️', label: 'Yağmur' },
  { value: 'snow', emoji: '❄️', label: 'Kar' },
  { value: 'wind', emoji: '💨', label: 'Rüzgar' },
]

const TRAFFIC_OPTIONS = [
  { value: 'congested', emoji: '🔴', label: 'Çok Yoğun', speed: 0.4 },
  { value: 'high', emoji: '🟠', label: 'Yoğun', speed: 0.6 },
  { value: 'moderate', emoji: '🟡', label: 'Normal', speed: 0.8 },
  { value: 'low', emoji: '🟢', label: 'Az', speed: 1.0 },
]

const DELAY_CONFIG = {
  on_time: { color: '#2E7D32', bg: '#E8F5E9', icon: '✅', label: 'ZAMANINDA' },
  low: { color: '#388E3C', bg: '#F1F8E9', icon: '🕐', label: 'AZ GECİKME' },
  moderate: { color: '#F57F17', bg: '#FFFDE7', icon: '⏰', label: 'GECİKME' },
  high: { color: '#C62828', bg: '#FFEBEE', icon: '🚨', label: 'BÜYÜK GECİKME' },
}

const CROWD_CONFIG = {
  empty: { color: '#1565C0', bg: '#E3F2FD', icon: '🟢', label: 'BOŞ', people: 1 },
  low: { color: '#388E3C', bg: '#E8F5E9', icon: '🟡', label: 'SEYREK', people: 2 },
  medium: { color: '#F57F17', bg: '#FFF8E1', icon: '🟠', label: 'DOLU', people: 3 },
  high: { color: '#C62828', bg: '#FFEBEE', icon: '🔴', label: 'ÇOK DOLU', people: 4 },
}

export default function App() {
  const [selectedLine, setSelectedLine] = useState<string>('')
  const [selectedStop, setSelectedStop] = useState<string>('')
  const [weather, setWeather] = useState<string>('clear')
  const [traffic, setTraffic] = useState<string>('moderate')
  const [showConditions, setShowConditions] = useState(false)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<PredictResponse | null>(null)
  const [error, setError] = useState<string>('')
  const [stops, setStops] = useState<Record<string, string[]>>(STOPS_BY_LINE)

  useEffect(() => {
    fetchStops().then(setStops).catch(() => {})
  }, [])

  const handleLineSelect = (line: string) => {
    setSelectedLine(line)
    setSelectedStop('')
    setResult(null)
    setError('')
  }

  const handleStopSelect = (stop: string) => {
    setSelectedStop(stop)
    setResult(null)
    setError('')
  }

  const handlePredict = async () => {
    if (!selectedLine || !selectedStop) return
    setLoading(true)
    setError('')
    try {
      const now = new Date()
      const hour = now.getHours()
      const day = now.getDay()
      const seqPart = selectedStop.split('-')[2]
      const seq = parseInt(seqPart, 10) || 1
      const trafficOpt = TRAFFIC_OPTIONS.find(t => t.value === traffic)
      const speed = trafficOpt?.speed ?? 0.8

      const res = await predict({
        line_id: selectedLine,
        stop_id: selectedStop,
        stop_sequence: seq,
        stop_type: 'regular',
        day_of_week: day,
        hour_of_day: hour,
        time_bucket: '',
        weather_condition: weather,
        traffic_level: traffic,
        speed_factor: speed,
        minutes_to_next_bus: 15.0,
        dwell_time_min: 1.2,
        passengers_boarding: 6,
        passengers_alighting: 3,
      })
      setResult(res)
    } catch {
      setError('Bağlantı hatası. Tekrar deneyin.')
    } finally {
      setLoading(false)
    }
  }

  const stopSeq = (stopId: string) => {
    const p = stopId.split('-')[2]
    return parseInt(p, 10) || 0
  }

  if (result) {
    const dl = DELAY_CONFIG[result.delay_level]
    const cl = CROWD_CONFIG[result.crowd_level]
    const delayAbs = Math.abs(result.predicted_delay_min)
    const crowd = Math.max(0, Math.round(result.predicted_passengers_waiting))

    return (
      <div className="app result-screen">
        <div className="result-header">
          <span className="result-line-badge" style={{ background: LINE_COLORS[selectedLine] }}>
            {selectedLine}
          </span>
          <span className="result-stop-label">📍 Durak {stopSeq(selectedStop)}</span>
        </div>

        <div className="result-card" style={{ background: dl.bg, borderColor: dl.color }}>
          <div className="result-icon">{dl.icon}</div>
          <div className="result-big-number" style={{ color: dl.color }}>
            {result.delay_level === 'on_time'
              ? 'ZAMANINDA'
              : `${delayAbs.toFixed(1)} DAKİKA`}
          </div>
          <div className="result-label" style={{ color: dl.color }}>{dl.label}</div>
        </div>

        <div className="result-card" style={{ background: cl.bg, borderColor: cl.color }}>
          <div className="result-icon">👥</div>
          <div className="result-big-number" style={{ color: cl.color }}>
            {crowd} KİŞİ
          </div>
          <div className="crowd-people">
            {'🧍'.repeat(Math.min(cl.people, 5))}
          </div>
          <div className="result-label" style={{ color: cl.color }}>{cl.label}</div>
        </div>

        <button className="btn-predict" onClick={() => { setResult(null); setError('') }}>
          🔄 Tekrar
        </button>
      </div>
    )
  }

  return (
    <div className="app">
      <header className="app-header">
        <span className="header-emoji">🚌</span>
        <div>
          <div className="header-title">Sivas Otobüs</div>
          <div className="header-sub">Tahmin Sistemi</div>
        </div>
      </header>

      <section className="section">
        <div className="section-title">🚌 Hat Seç</div>
        <div className="line-grid">
          {Object.keys(stops).map(line => (
            <button
              key={line}
              className={`line-btn ${selectedLine === line ? 'selected' : ''}`}
              style={{
                borderColor: LINE_COLORS[line],
                background: selectedLine === line ? LINE_COLORS[line] : '#fff',
                color: selectedLine === line ? '#fff' : LINE_COLORS[line],
              }}
              onClick={() => handleLineSelect(line)}
            >
              <span className="line-number">{line}</span>
              <span className="line-stops-count">{stops[line]?.length} durak</span>
            </button>
          ))}
        </div>
      </section>

      {selectedLine && (
        <section className="section">
          <div className="section-title">📍 Durak Seç</div>
          <div className="stop-grid">
            {(stops[selectedLine] || []).map(stop => {
              const seq = stopSeq(stop)
              return (
                <button
                  key={stop}
                  className={`stop-btn ${selectedStop === stop ? 'selected' : ''}`}
                  style={{
                    borderColor: selectedStop === stop ? LINE_COLORS[selectedLine] : '#ddd',
                    background: selectedStop === stop ? LINE_COLORS[selectedLine] : '#fff',
                    color: selectedStop === stop ? '#fff' : '#333',
                  }}
                  onClick={() => handleStopSelect(stop)}
                >
                  <span className="stop-icon">📍</span>
                  <span className="stop-num">{seq}</span>
                </button>
              )
            })}
          </div>
        </section>
      )}

      <section className="section">
        <button
          className="conditions-toggle"
          onClick={() => setShowConditions(!showConditions)}
        >
          ⚙️ Koşulları Değiştir {showConditions ? '▲' : '▼'}
        </button>

        {showConditions && (
          <div className="conditions-panel">
            <div className="cond-section-title">🌤️ Hava</div>
            <div className="weather-grid">
              {WEATHER_OPTIONS.map(w => (
                <button
                  key={w.value}
                  className={`icon-btn ${weather === w.value ? 'selected' : ''}`}
                  onClick={() => setWeather(w.value)}
                  title={w.label}
                >
                  <span className="icon-emoji">{w.emoji}</span>
                  <span className="icon-label">{w.label}</span>
                </button>
              ))}
            </div>

            <div className="cond-section-title">🚗 Trafik</div>
            <div className="traffic-grid">
              {TRAFFIC_OPTIONS.map(t => (
                <button
                  key={t.value}
                  className={`traffic-btn ${traffic === t.value ? 'selected' : ''}`}
                  onClick={() => setTraffic(t.value)}
                >
                  <span className="traffic-emoji">{t.emoji}</span>
                  <span className="traffic-label">{t.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {error && <div className="error-msg">⚠️ {error}</div>}

      <div className="predict-area">
        <button
          className="btn-predict"
          disabled={!selectedLine || !selectedStop || loading}
          onClick={handlePredict}
        >
          {loading ? (
            <span className="spinner">⏳</span>
          ) : (
            <>🚌 TAHMİN ET</>
          )}
        </button>
      </div>
    </div>
  )
}
