import { useEffect, useState, useCallback, useRef } from "react";
import "./App.css";

const API = "http://localhost:8000";

const ROUTE_COLORS: Record<string, string> = {
  L01: "#3b82f6", L02: "#10b981", L03: "#f59e0b", L04: "#a855f7", L05: "#ef4444",
};

const ROUTE_NAMES: Record<string, string> = {
  L01: "Merkez - Üniversite", L02: "Sanayi - Hastane",
  L03: "Bağlar - Çarşı", L04: "Esentepe - Meydan", L05: "Terminal - Kampüs",
};

const STOP_ICON: Record<string, string> = {
  terminal:"🏁", university:"🎓", hospital:"🏥", market:"🛒",
  residential:"🏘️", regular:"⚪", transfer_hub:"🔄",
};

interface StopInfo {
  stop_id: string; stop_sequence: number;
  latitude: number; longitude: number;
  stop_type: string; line_name: string;
  is_terminal: boolean; shelter_available: boolean;
}
interface StopMap { [line: string]: StopInfo[] }
interface Weather { temperature: number | null; condition: string; windspeed: number; precipitation: number; traffic_level: string; }
interface Prediction { predicted_delay_min: number; predicted_passengers_waiting: number; delay_level: string; crowd_level: string; }

function getNow() {
  const n = new Date();
  return { day_of_week: n.getDay(), hour_of_day: n.getHours() };
}

// ── Leaflet Map ──
function LeafletMap({ stops, selectedLine, selectedStopId, onStopClick, colors }: {
  stops: StopMap; selectedLine: string; selectedStopId: string | null;
  onStopClick: (s: StopInfo) => void; colors: Record<string, string>;
}) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInst = useRef<any>(null);
  const layers = useRef<any[]>([]);
  const [leafletReady, setLeafletReady] = useState(false);

  useEffect(() => {
    if ((window as any).L) { setLeafletReady(true); return; }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(link);
    const s = document.createElement("script");
    s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    s.onload = () => setLeafletReady(true);
    document.head.appendChild(s);
  }, []);

  useEffect(() => {
    if (!leafletReady || !mapRef.current || mapInst.current) return;
    const L = (window as any).L;
    mapInst.current = L.map(mapRef.current, { center: [39.72, 37.02], zoom: 12 });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap", maxZoom: 18,
    }).addTo(mapInst.current);
  }, [leafletReady]);

  useEffect(() => {
    if (!leafletReady || !mapInst.current) return;
    const L = (window as any).L;
    const lineStops = stops[selectedLine];
    if (!lineStops || lineStops.length === 0) return;

    layers.current.forEach(l => { try { mapInst.current.removeLayer(l); } catch {} });
    layers.current = [];

    const color = colors[selectedLine];

    const poly = L.polyline(lineStops.map((s: StopInfo) => [s.latitude, s.longitude]), {
      color, weight: 5, opacity: 0.85, dashArray: "10 5",
    }).addTo(mapInst.current);
    layers.current.push(poly);

    lineStops.forEach((stop: StopInfo) => {
      const isSel = stop.stop_id === selectedStopId;
      const m = L.circleMarker([stop.latitude, stop.longitude], {
        radius: stop.is_terminal ? 10 : isSel ? 11 : 7,
        fillColor: isSel ? "#ffffff" : color,
        color: isSel ? color : "#ffffff",
        weight: isSel ? 3 : 2,
        fillOpacity: 0.95,
      }).addTo(mapInst.current);
      m.bindTooltip(
        `<b>Durak ${stop.stop_sequence}</b> · ${stop.stop_id}<br>${STOP_ICON[stop.stop_type] ?? ""} ${stop.stop_type}${stop.shelter_available ? " · ☂" : ""}`,
        { direction: "top", offset: [0, -10], className: "map-tooltip" }
      );
      m.on("click", () => onStopClick(stop));
      layers.current.push(m);
    });

    mapInst.current.fitBounds(poly.getBounds(), { padding: [40, 40] });
  }, [leafletReady, selectedLine, selectedStopId, stops]);

  return <div ref={mapRef} className="the-map" />;
}

function ClockIcon({ level }: { level: string }) {
  const c: Record<string, string> = { on_time: "#22c55e", low: "#22c55e", moderate: "#f59e0b", high: "#ef4444" };
  const col = c[level] ?? "#22c55e";
  const a = { on_time: 90, low: 90, moderate: 135, high: 180 }[level] ?? 90;
  const r = (a * Math.PI) / 180;
  return (
    <svg width="26" height="26" viewBox="0 0 40 40">
      <circle cx="20" cy="20" r="17" fill="none" stroke={col} strokeWidth="3"/>
      <line x1="20" y1="20" x2="20" y2="9" stroke={col} strokeWidth="2.5" strokeLinecap="round"/>
      <line x1="20" y1="20" x2={20+11*Math.cos(r-Math.PI/2)} y2={20+11*Math.sin(r-Math.PI/2)} stroke={col} strokeWidth="2.5" strokeLinecap="round"/>
      <circle cx="20" cy="20" r="2.5" fill={col}/>
    </svg>
  );
}

export default function App() {
  const [stops, setStops] = useState<StopMap>({});
  const [weather, setWeather] = useState<Weather | null>(null);
  const [selectedLine, setSelectedLine] = useState("L01");
  const [selectedStop, setSelectedStop] = useState<StopInfo | null>(null);
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [loading, setLoading] = useState(false);
  const [splash, setSplash] = useState(true);

  useEffect(() => { const t = setTimeout(() => setSplash(false), 3200); return () => clearTimeout(t); }, []);

  useEffect(() => {
    fetch(`${API}/api/stops`).then(r => r.json()).then(d => { setStops(d); }).catch(() => {});
    fetch(`${API}/api/weather`).then(r => r.json()).then(setWeather).catch(() => {});
  }, []);

  const predict = useCallback(async (stop: StopInfo, line: string) => {
    setLoading(true); setPrediction(null);
    try {
      const { day_of_week, hour_of_day } = getNow();
      const res = await fetch(`${API}/api/predict`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          line_id: line, stop_id: stop.stop_id, stop_sequence: stop.stop_sequence,
          stop_type: stop.stop_type, day_of_week, hour_of_day,
          weather_condition: weather?.condition || "clear",
          traffic_level: weather?.traffic_level || "moderate",
          speed_factor: weather?.condition === "snow" ? 0.5 : weather?.condition === "rain" ? 0.65 : 0.8,
          minutes_to_next_bus: 15, dwell_time_min: 1.2,
          passengers_boarding: 6, passengers_alighting: 3,
        }),
      });
      setPrediction(await res.json());
    } catch (e) { console.error(e); } finally { setLoading(false); }
  }, [weather]);

  const handleStop = (stop: StopInfo) => { setSelectedStop(stop); predict(stop, selectedLine); };
  const handleLine = (line: string) => { setSelectedLine(line); setSelectedStop(null); setPrediction(null); };

  if (splash) return <Splash />;

  const lineStops = stops[selectedLine] || [];
  const arrMin = prediction ? Math.max(0, Math.round(15 + prediction.predicted_delay_min)) : null;
  const dc: Record<string, string> = { on_time:"#22c55e", low:"#22c55e", moderate:"#f59e0b", high:"#ef4444" };
  const dl: Record<string, string> = { on_time:"Zamanında ✓", low:"Az gecikme ≈", moderate:"Orta gecikme", high:"Geç kalıyor !" };
  const cp: Record<string, number> = { empty:8, low:28, medium:60, high:92 };
  const cc: Record<string, string> = { empty:"#22c55e", low:"#22c55e", medium:"#f59e0b", high:"#ef4444" };
  const cl: Record<string, string> = { empty:"Boş", low:"Az kalabalık", medium:"Orta", high:"Kalabalık" };

  return (
    <div className="shell">
      <header className="hdr">
        <div className="hdr-brand">
          <span style={{fontSize:22}}>🚌</span>
          <span className="hdr-title">SİVAS Otobüs Tahmin</span>
        </div>
        {weather && (
          <div className="hdr-wx">
            <span>{{"clear":"☀️","cloudy":"☁️","rain":"🌧️","snow":"❄️","fog":"🌫️","wind":"💨"}[weather.condition]??"🌤️"}</span>
            <span className="wx-temp">{weather.temperature}°C</span>
            <span className="wx-info">{weather.windspeed}km/s · {{"low":"Hafif","moderate":"Orta","high":"Yoğun","congested":"Tıkandı"}[weather.traffic_level]??""} trafik</span>
          </div>
        )}
      </header>

      <div className="body">
        {/* LEFT MAP */}
        <div className="map-col">
          <LeafletMap stops={stops} selectedLine={selectedLine} selectedStopId={selectedStop?.stop_id ?? null} onStopClick={handleStop} colors={ROUTE_COLORS} />
        </div>

        {/* RIGHT PANEL */}
        <div className="right-col">

          {/* Lines */}
          <div className="panel-block">
            <div className="panel-label">🚌 HAT SEÇ</div>
            {Object.keys(ROUTE_COLORS).map(line => (
              <button key={line} className={`line-row ${selectedLine === line ? "sel" : ""}`}
                style={{"--lc": ROUTE_COLORS[line]} as React.CSSProperties}
                onClick={() => handleLine(line)}>
                <span className="lr-badge" style={{background: ROUTE_COLORS[line]}}>{line}</span>
                <div className="lr-text">
                  <span className="lr-name">{ROUTE_NAMES[line]}</span>
                  <span className="lr-count">{(stops[line]||[]).length} durak</span>
                </div>
                {selectedLine === line && <span className="lr-check">✓</span>}
              </button>
            ))}
          </div>

          {/* Stops */}
          <div className="panel-block panel-stops">
            <div className="panel-label">📍 {ROUTE_NAMES[selectedLine]}</div>
            <div className="stop-scroll-list">
              {lineStops.map((stop, i) => (
                <button key={stop.stop_id}
                  className={`stop-row ${selectedStop?.stop_id === stop.stop_id ? "sel" : ""}`}
                  style={{"--lc": ROUTE_COLORS[selectedLine]} as React.CSSProperties}
                  onClick={() => handleStop(stop)}>
                  <span className="sr-num">{i+1}</span>
                  <span className="sr-icon">{STOP_ICON[stop.stop_type]??"⚪"}</span>
                  <span className="sr-id">{stop.stop_id}</span>
                  <div className="sr-tags">
                    {stop.is_terminal && <span className="tag tag-term">Terminal</span>}
                    {stop.shelter_available && <span className="tag tag-shlt">☂</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Prediction */}
          {(loading || prediction || selectedStop) && (
            <div className="pred-block" style={{"--lc": ROUTE_COLORS[selectedLine]} as React.CSSProperties}>
              {selectedStop && (
                <div className="pred-hdr">
                  <span className="pred-badge" style={{background: ROUTE_COLORS[selectedLine]}}>{selectedLine}</span>
                  <span className="pred-sid">{selectedStop.stop_id}</span>
                  <span>{STOP_ICON[selectedStop.stop_type]}</span>
                </div>
              )}
              {loading && <div className="pred-loading"><div className="spin"/><span>Hesaplanıyor...</span></div>}
              {prediction && !loading && (
                <>
                  <div className="pred-arrival">
                    <span className="pred-num">{arrMin}</span>
                    <span className="pred-unit">dk</span>
                    <div className="pred-delay">
                      <ClockIcon level={prediction.delay_level}/>
                      <span style={{color: dc[prediction.delay_level], fontWeight:600, fontSize:13}}>{dl[prediction.delay_level]}</span>
                    </div>
                  </div>
                  <div className="pred-crowd">
                    <div style={{display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6}}>
                      <span style={{fontSize:13, color:"#8b949e"}}>👥 Durakta beklenen</span>
                      <span style={{fontSize:14, fontWeight:700, color: cc[prediction.crowd_level]}}>{cl[prediction.crowd_level]}</span>
                    </div>
                    <div style={{fontSize:20, fontWeight:800, fontFamily:"monospace", color:"#fff", marginBottom:8}}>
                      ~{Math.round(prediction.predicted_passengers_waiting)} kişi
                    </div>
                    <div style={{height:6, background:"rgba(255,255,255,0.08)", borderRadius:4, overflow:"hidden"}}>
                      <div style={{height:"100%", width:`${cp[prediction.crowd_level]??28}%`, background: cc[prediction.crowd_level], borderRadius:4, transition:"width 0.6s ease"}}/>
                    </div>
                  </div>
                </>
              )}
              {!loading && !prediction && selectedStop && (
                <div className="pred-hint">Tahmin yükleniyor...</div>
              )}
            </div>
          )}

          {!selectedStop && !loading && (
            <div className="hint-box">
              <div style={{fontSize:32}}>👆</div>
              <div style={{fontSize:14, color:"#8b949e", textAlign:"center", lineHeight:1.6}}>
                Haritada veya listeden<br/>bir durağa tıkla
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Splash ──
function Splash() {
  return (
    <div className="splash">
      <div className="splash-glow"/>
      <svg className="splash-sky" viewBox="0 0 400 130" preserveAspectRatio="xMidYMax meet" fill="none">
        <rect x="15" y="45" width="10" height="70" fill="#1e3a5f" opacity="0.9"/>
        <polygon points="20,28 25,45 15,45" fill="#1e3a5f" opacity="0.9"/>
        <circle cx="20" cy="28" r="3.5" fill="#fbbf24"/>
        <rect x="30" y="58" width="28" height="57" fill="#1e3a5f" opacity="0.8"/>
        <rect x="34" y="63" width="8" height="11" fill="#93c5fd" opacity="0.4"/>
        <rect x="46" y="63" width="8" height="11" fill="#93c5fd" opacity="0.4"/>
        <rect x="63" y="42" width="11" height="73" fill="#1e3a5f" opacity="0.9"/>
        <polygon points="68.5,25 74,42 63,42" fill="#1e3a5f" opacity="0.9"/>
        <circle cx="68.5" cy="25" r="4" fill="#fbbf24"/>
        <rect x="79" y="55" width="32" height="60" fill="#1e3a5f" opacity="0.8"/>
        <rect x="116" y="36" width="11" height="79" fill="#1e3a5f" opacity="0.9"/>
        <polygon points="121.5,19 127,36 116,36" fill="#1e3a5f" opacity="0.9"/>
        <circle cx="121.5" cy="19" r="4" fill="#fbbf24"/>
        <rect x="132" y="50" width="28" height="65" fill="#1e3a5f" opacity="0.85"/>
        <rect x="165" y="40" width="11" height="75" fill="#1e3a5f" opacity="0.9"/>
        <polygon points="170.5,23 176,40 165,40" fill="#1e3a5f" opacity="0.9"/>
        <circle cx="170.5" cy="23" r="4" fill="#fbbf24"/>
        <rect x="181" y="53" width="30" height="62" fill="#1e3a5f" opacity="0.8"/>
        <rect x="249" y="37" width="11" height="78" fill="#1e3a5f" opacity="0.9"/>
        <polygon points="254.5,20 260,37 249,37" fill="#1e3a5f" opacity="0.9"/>
        <circle cx="254.5" cy="20" r="4" fill="#fbbf24"/>
        <rect x="265" y="52" width="28" height="63" fill="#1e3a5f" opacity="0.8"/>
        <rect x="298" y="41" width="11" height="74" fill="#1e3a5f" opacity="0.9"/>
        <polygon points="303.5,24 309,41 298,41" fill="#1e3a5f" opacity="0.9"/>
        <circle cx="303.5" cy="24" r="4" fill="#fbbf24"/>
        <rect x="314" y="55" width="28" height="60" fill="#1e3a5f" opacity="0.8"/>
        <rect x="0" y="115" width="400" height="15" fill="#0f172a"/>
      </svg>
      <div className="splash-bus-row">
        <div className="s-bus">
          <div className="exhaust-group"><div className="puff p1"/><div className="puff p2"/><div className="puff p3"/></div>
          <div className="dust-group"><div className="dust d1"/><div className="dust d2"/><div className="dust d3"/></div>
          <svg width="160" height="74" viewBox="0 0 160 74">
            <rect x="8" y="8" width="124" height="50" rx="9" fill="#1d4ed8"/>
            <rect x="8" y="8" width="124" height="12" rx="9" fill="#1e40af"/>
            <rect x="18" y="17" width="20" height="15" rx="3" fill="#bfdbfe" opacity="0.9"/>
            <rect x="44" y="17" width="20" height="15" rx="3" fill="#bfdbfe" opacity="0.9"/>
            <rect x="70" y="17" width="20" height="15" rx="3" fill="#bfdbfe" opacity="0.9"/>
            <rect x="96" y="17" width="20" height="15" rx="3" fill="#bfdbfe" opacity="0.9"/>
            <rect x="120" y="16" width="12" height="22" rx="3" fill="#60a5fa" opacity="0.7"/>
            <circle cx="130" cy="40" r="5" fill="#fde68a"/>
            <circle cx="130" cy="40" r="2.5" fill="#fbbf24"/>
            <rect x="8" y="36" width="7" height="12" rx="2" fill="#ef4444"/>
            <rect x="12" y="56" width="106" height="6" rx="2" fill="#1e3a8a"/>
            <text x="60" y="48" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#fff" letterSpacing="1">SİVAS</text>
            <circle cx="30" cy="62" r="11" fill="#111827"/>
            <circle cx="30" cy="62" r="7" fill="#374151"/>
            <circle cx="30" cy="62" r="3" fill="#9ca3af"/>
            <circle cx="110" cy="62" r="11" fill="#111827"/>
            <circle cx="110" cy="62" r="7" fill="#374151"/>
            <circle cx="110" cy="62" r="3" fill="#9ca3af"/>
            <rect x="0" y="72" width="160" height="2" fill="#334155"/>
          </svg>
        </div>
      </div>
      <div className="splash-texts">
        <div className="splash-title">SİVAS</div>
        <div className="splash-sub">Otobüs Tahmin Sistemi</div>
      </div>
      <div className="splash-pw"><div className="splash-pf"/></div>
    </div>
  );
}