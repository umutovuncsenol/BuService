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
  residential:"🏘️", regular:"🔵", transfer_hub:"🔄",
};

const LINE_TERMINALS: Record<string, [string, string]> = {
  L01: ["Merkez", "Üniversite Kampüsü"],
  L02: ["Sanayi", "Hastane"],
  L03: ["Bağlar", "Çarşı"],
  L04: ["Esentepe", "Meydan"],
  L05: ["Otogar", "Kampüs"],
};

const TYPE_LABEL: Record<string, string> = {
  university: "Üniversite", hospital: "Hastane",
  market: "Çarşı", residential: "Mahalle",
  transfer_hub: "Aktarma", regular: "Durak",
};

function getStopName(stop: StopInfo, lineStops: StopInfo[]): string {
  const lineKey = stop.stop_id.slice(4, 7);
  const [s, e] = LINE_TERMINALS[lineKey] ?? ["Başlangıç", "Son Durak"];
  if (stop.is_terminal) {
    const isFirst = stop.stop_sequence === Math.min(...lineStops.map(x => x.stop_sequence));
    return isFirst ? `${s} Durağı` : `${e} Durağı`;
  }
  if (stop.stop_type === "regular") return `${stop.stop_sequence}. Durak`;
  const sameType = lineStops.filter(x => x.stop_type === stop.stop_type && !x.is_terminal);
  const idx = sameType.findIndex(x => x.stop_id === stop.stop_id) + 1;
  const label = TYPE_LABEL[stop.stop_type] ?? "Durak";
  return sameType.length > 1 ? `${label} ${idx}` : label;
}

interface StopInfo {
  stop_id: string; stop_sequence: number;
  latitude: number; longitude: number;
  stop_type: string; line_name: string;
  is_terminal: boolean; shelter_available: boolean;
}
interface StopMap { [line: string]: StopInfo[] }
interface Weather { temperature: number | null; condition: string; windspeed: number; precipitation: number; traffic_level: string; }
interface Prediction { predicted_delay_min: number; predicted_passengers_waiting: number; delay_level: string; crowd_level: string; minutes_to_next_bus: number; first_departure_time?: string; }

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
  const busMarker = useRef<any>(null);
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
      const stopName = getStopName(stop, lineStops);
      m.bindTooltip(
        `<b>${stop.stop_sequence}. ${stopName}</b>${stop.shelter_available ? " · ☂ Kapalı Durak" : ""}`,
        { direction: "top", offset: [0, -10], className: "map-tooltip" }
      );
      m.on("click", () => onStopClick(stop));
      layers.current.push(m);
    });

    mapInst.current.fitBounds(poly.getBounds(), { padding: [40, 40] });
  }, [leafletReady, selectedLine, selectedStopId, stops]);

  // bus position polling
  useEffect(() => {
    if (!leafletReady || !mapInst.current) return;
    const L = (window as any).L;

    const busIcon = L.divIcon({
      className: "",
      html: `<div style="background:#C0392B;width:32px;height:32px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 8px rgba(192,57,43,0.5);display:flex;align-items:center;justify-content:center;font-size:15px;">🚌</div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });

    const fetchPos = () => {
      fetch(`${API}/api/bus-position/${selectedLine}`)
        .then(r => r.json())
        .then(d => {
          if (d.latitude == null || !mapInst.current) return;
          if (!busMarker.current) {
            busMarker.current = L.marker([d.latitude, d.longitude], { icon: busIcon, zIndexOffset: 1000 })
              .addTo(mapInst.current);
            busMarker.current.bindTooltip(`🚌 ${selectedLine} — Tahmini Konum`, { direction: "top", offset: [0, -30] });
          } else {
            busMarker.current.setLatLng([d.latitude, d.longitude]);
          }
        })
        .catch(() => {});
    };

    fetchPos();
    const interval = setInterval(fetchPos, 10000);

    return () => {
      clearInterval(interval);
      if (busMarker.current && mapInst.current) {
        try { mapInst.current.removeLayer(busMarker.current); } catch {}
        busMarker.current = null;
      }
    };
  }, [leafletReady, selectedLine]);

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
  const [linesOpen, setLinesOpen] = useState(true);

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
  const noService = prediction ? prediction.minutes_to_next_bus > 90 : false;
  const arrMin = prediction && !noService ? Math.max(0, Math.round(prediction.minutes_to_next_bus + prediction.predicted_delay_min)) : null;
  const dl: Record<string, string> = { on_time:"Zamanında ✓", low:"Az gecikme ≈", moderate:"Orta gecikme", high:"Geç kalıyor !" };
  const cp: Record<string, number> = { empty:8, low:28, medium:60, high:92 };
  const cc: Record<string, string> = { empty:"#22c55e", low:"#22c55e", medium:"#f59e0b", high:"#ef4444" };
  const cl: Record<string, string> = { empty:"Boş", low:"Az kalabalık", medium:"Orta", high:"Kalabalık" };

  return (
    <div className="shell">
      <header className="hdr">
        <div className="hdr-brand">
          <div className="hdr-wordmark">
            <span className="hdr-city">BuService</span>
            <span className="hdr-product">Sivas</span>
          </div>
        </div>
        {weather && (
          <div className="hdr-wx">
            <span className="wx-icon">{{"clear":"☀️","cloudy":"☁️","rain":"🌧️","snow":"❄️","fog":"🌫️","wind":"💨"}[weather.condition]??"🌤️"}</span>
            <span className="wx-temp">{weather.temperature}°C</span>
            <div className="wx-dot"/>
            <span className="wx-info">{weather.windspeed} km/s · {{"low":"Hafif trafik","moderate":"Orta trafik","high":"Yoğun trafik","congested":"Trafik sıkışık"}[weather.traffic_level]??""}</span>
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
          <div className="panel-block lines-block">
            {linesOpen ? (
              <>
                <div className="panel-label">Hat Seç</div>
                {Object.keys(ROUTE_COLORS).map(line => (
                  <button key={line} className={`line-row ${selectedLine === line ? "sel" : ""}`}
                    style={{"--lc": ROUTE_COLORS[line]} as React.CSSProperties}
                    onClick={() => { handleLine(line); setLinesOpen(false); }}>
                    <span className="lr-badge" style={{background: ROUTE_COLORS[line]}}>{line}</span>
                    <div className="lr-text">
                      <span className="lr-name">{ROUTE_NAMES[line]}</span>
                      <span className="lr-count">{(stops[line]||[]).length} durak</span>
                    </div>
                    {selectedLine === line && <span className="lr-check">●</span>}
                  </button>
                ))}
              </>
            ) : (
              <button className="line-row sel line-collapsed"
                style={{"--lc": ROUTE_COLORS[selectedLine]} as React.CSSProperties}
                onClick={() => setLinesOpen(true)}>
                <span className="lr-badge" style={{background: ROUTE_COLORS[selectedLine]}}>{selectedLine}</span>
                <div className="lr-text">
                  <span className="lr-name">{ROUTE_NAMES[selectedLine]}</span>
                </div>
                <span className="lr-chevron">▾</span>
              </button>
            )}
          </div>

          {/* Stops */}
          <div className="panel-stops">
            <div className="panel-label" style={{padding: "12px 16px 6px"}}>{ROUTE_NAMES[selectedLine]}</div>
            <div className="stop-scroll-list">
              {lineStops.map((stop, i) => (
                <button key={stop.stop_id}
                  className={`stop-row ${selectedStop?.stop_id === stop.stop_id ? "sel" : ""}`}
                  style={{"--lc": ROUTE_COLORS[selectedLine], "--i": i} as React.CSSProperties}
                  onClick={() => handleStop(stop)}>
                  <span className="sr-num">{i+1}</span>
                  <span className="sr-icon">{STOP_ICON[stop.stop_type]??"🔵"}</span>
                  <div className="sr-info">
                    <span className="sr-name">{getStopName(stop, lineStops)}</span>
                    <div className="sr-tags">
                      {stop.is_terminal && <span className="tag tag-term">Terminal</span>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Prediction */}
          <div className="pred-block" style={{"--lc": ROUTE_COLORS[selectedLine]} as React.CSSProperties}>
              {selectedStop && (
                <div className="pred-hdr">
                  <span className="pred-badge" style={{background: ROUTE_COLORS[selectedLine]}}>{selectedLine}</span>
                  <span className="pred-sid">{getStopName(selectedStop, lineStops)}</span>
                  <span style={{marginLeft:"auto"}}>{STOP_ICON[selectedStop.stop_type]}</span>
                </div>
              )}
              {loading && <div className="pred-loading"><div className="spin"/><span>Tahmin yapılıyor, biraz bekleyin...</span></div>}
              {prediction && !loading && noService && (
                <div className="no-service">
                  <span className="no-service-moon">🌙</span>
                  <span className="no-service-title">Henüz yola çıkmadı.</span>
                  {prediction.first_departure_time && (
                    <span className="no-service-sub">İlk sefer <strong>{prediction.first_departure_time}</strong>'de terminalden kalkıyor</span>
                  )}
                </div>
              )}
              {prediction && !loading && !noService && (
                <>
                  <div className="pred-arrival">
                    <span className="pred-num">{arrMin}</span>
                    <span className="pred-unit">dk</span>
                    <div className="pred-delay">
                      <ClockIcon level={prediction.delay_level}/>
                      <span className={`pred-delay-label ${prediction.delay_level === "high" ? "delay-bad" : prediction.delay_level === "moderate" ? "delay-mid" : "delay-ok"}`}>
                        {dl[prediction.delay_level]}
                      </span>
                    </div>
                  </div>
                  <div className="pred-crowd">
                    <div className="crowd-header">
                      <span className="crowd-label">👥 Durakta beklenen</span>
                      <span className="crowd-level" style={{color: cc[prediction.crowd_level]}}>{cl[prediction.crowd_level]}</span>
                    </div>
                    <div className="crowd-count">~{Math.round(prediction.predicted_passengers_waiting)} kişi</div>
                    <div className="crowd-bar-track">
                      <div className="crowd-bar-fill" style={{width:`${cp[prediction.crowd_level]??28}%`, background: cc[prediction.crowd_level]}}/>
                    </div>
                  </div>
                </>
              )}
              {!loading && !prediction && selectedStop && (
                <div className="pred-hint">Sonuç bekleniyor...</div>
              )}
              {!selectedStop && !loading && (
                <div className="hint-box">
                  <SivasKalesi />
                  <div className="hint-text">Haritada veya listeden<br/>bir durağa tıklayın</div>
                </div>
              )}
            </div>
        </div>
      </div>
    </div>
  );
}

// ── Sivas Kale Silueti ──
function SivasKalesi() {
  return (
    <svg className="kale-svg" viewBox="0 0 340 90" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
      {/* Sol kule */}
      <rect x="0" y="28" width="48" height="62"/>
      <rect x="0" y="14" width="11" height="17"/>
      <rect x="15" y="14" width="11" height="17"/>
      <rect x="30" y="14" width="11" height="17"/>
      {/* Sol duvar */}
      <rect x="48" y="44" width="66" height="46"/>
      <rect x="50" y="31" width="11" height="15"/>
      <rect x="67" y="31" width="11" height="15"/>
      <rect x="84" y="31" width="11" height="15"/>
      <rect x="101" y="31" width="11" height="15"/>
      {/* Orta ana kule */}
      <rect x="114" y="6" width="112" height="84"/>
      <rect x="114" y="-6" width="14" height="16"/>
      <rect x="135" y="-6" width="14" height="16"/>
      <rect x="156" y="-6" width="14" height="16"/>
      <rect x="177" y="-6" width="14" height="16"/>
      <rect x="198" y="-6" width="14" height="16"/>
      {/* Kapı kemeri */}
      <path d="M150 90 L150 57 Q170 42 190 57 L190 90 Z" fill="var(--bg,#F2F0EB)"/>
      {/* Pencere */}
      <rect x="162" y="14" width="16" height="26" rx="8" fill="var(--bg,#F2F0EB)"/>
      {/* Sağ duvar */}
      <rect x="226" y="44" width="66" height="46"/>
      <rect x="228" y="31" width="11" height="15"/>
      <rect x="245" y="31" width="11" height="15"/>
      <rect x="262" y="31" width="11" height="15"/>
      <rect x="279" y="31" width="11" height="15"/>
      {/* Sağ kule */}
      <rect x="292" y="28" width="48" height="62"/>
      <rect x="292" y="14" width="11" height="17"/>
      <rect x="307" y="14" width="11" height="17"/>
      <rect x="322" y="14" width="11" height="17"/>
    </svg>
  );
}

// ── Splash ──
function Splash() {
  const topDiamonds    = [36,76,116,156,196,236,276,316];
  const sideDiamonds   = [55,95,135,175,215,255,295,345];
  return (
    <div className="splash">
      <div className="splash-glow"/>

      {/* ── Divriği Ulu Camii portal ── */}
      <svg className="splash-portal" viewBox="0 0 360 420" fill="none" xmlns="http://www.w3.org/2000/svg">

        {/* Outer frame */}
        <rect x="12" y="12" width="336" height="396" stroke="#8B6914" strokeWidth="1.5" strokeOpacity="0.3"/>

        {/* Border diamonds — top */}
        {topDiamonds.map(x => <rect key={`t${x}`} transform={`translate(${x},20) rotate(45)`} x="-7" y="-7" width="14" height="14" fill="none" stroke="#8B6914" strokeWidth="0.9" strokeOpacity="0.45"/>)}
        {/* Border diamonds — bottom */}
        {topDiamonds.map(x => <rect key={`b${x}`} transform={`translate(${x},400) rotate(45)`} x="-7" y="-7" width="14" height="14" fill="none" stroke="#8B6914" strokeWidth="0.9" strokeOpacity="0.45"/>)}
        {/* Border diamonds — left */}
        {sideDiamonds.map(y => <rect key={`l${y}`} transform={`translate(20,${y}) rotate(45)`} x="-7" y="-7" width="14" height="14" fill="none" stroke="#8B6914" strokeWidth="0.9" strokeOpacity="0.45"/>)}
        {/* Border diamonds — right */}
        {sideDiamonds.map(y => <rect key={`r${y}`} transform={`translate(340,${y}) rotate(45)`} x="-7" y="-7" width="14" height="14" fill="none" stroke="#8B6914" strokeWidth="0.9" strokeOpacity="0.45"/>)}

        {/* Corner L-marks in red */}
        <path d="M28,42 L28,28 L42,28"   stroke="#C0392B" strokeWidth="2" strokeOpacity="0.65" fill="none"/>
        <path d="M318,28 L332,28 L332,42" stroke="#C0392B" strokeWidth="2" strokeOpacity="0.65" fill="none"/>
        <path d="M28,378 L28,392 L42,392" stroke="#C0392B" strokeWidth="2" strokeOpacity="0.65" fill="none"/>
        <path d="M332,378 L332,392 L318,392" stroke="#C0392B" strokeWidth="2" strokeOpacity="0.65" fill="none"/>

        {/* Spandrel 8-pointed stars — left */}
        <g transform="translate(48,205)">
          <rect x="-17" y="-17" width="34" height="34" fill="none" stroke="#8B6914" strokeWidth="1.1" strokeOpacity="0.5"/>
          <rect x="-17" y="-17" width="34" height="34" transform="rotate(45)" fill="none" stroke="#8B6914" strokeWidth="1.1" strokeOpacity="0.5"/>
          <circle cx="0" cy="0" r="6.5" fill="none" stroke="#8B6914" strokeWidth="0.7" strokeOpacity="0.4"/>
        </g>
        {/* Spandrel stars — right */}
        <g transform="translate(312,205)">
          <rect x="-17" y="-17" width="34" height="34" fill="none" stroke="#8B6914" strokeWidth="1.1" strokeOpacity="0.5"/>
          <rect x="-17" y="-17" width="34" height="34" transform="rotate(45)" fill="none" stroke="#8B6914" strokeWidth="1.1" strokeOpacity="0.5"/>
          <circle cx="0" cy="0" r="6.5" fill="none" stroke="#8B6914" strokeWidth="0.7" strokeOpacity="0.4"/>
        </g>
        {/* Smaller lower stars */}
        <g transform="translate(48,320)">
          <rect x="-11" y="-11" width="22" height="22" fill="none" stroke="#8B6914" strokeWidth="0.8" strokeOpacity="0.3"/>
          <rect x="-11" y="-11" width="22" height="22" transform="rotate(45)" fill="none" stroke="#8B6914" strokeWidth="0.8" strokeOpacity="0.3"/>
        </g>
        <g transform="translate(312,320)">
          <rect x="-11" y="-11" width="22" height="22" fill="none" stroke="#8B6914" strokeWidth="0.8" strokeOpacity="0.3"/>
          <rect x="-11" y="-11" width="22" height="22" transform="rotate(45)" fill="none" stroke="#8B6914" strokeWidth="0.8" strokeOpacity="0.3"/>
        </g>

        {/* === Main pointed arch — 3 molding layers === */}
        <path d="M60,420 L60,238 C60,132 180,74 180,74 C180,74 300,132 300,238 L300,420"
              stroke="#D4A84B" strokeWidth="2.5" strokeOpacity="0.55"/>
        <path d="M78,420 L78,246 C78,150 180,97 180,97 C180,97 282,150 282,246 L282,420"
              stroke="#C4A265" strokeWidth="1.8" strokeOpacity="0.45"/>
        <path d="M94,420 L94,253 C94,165 180,118 180,118 C180,118 266,165 266,253 L266,420"
              stroke="#C4A265" strokeWidth="1.1" strokeOpacity="0.35"/>

        {/* Arch interior glow */}
        <path d="M94,420 L94,253 C94,165 180,118 180,118 C180,118 266,165 266,253 L266,420 Z"
              fill="rgba(192,57,43,0.04)"/>

        {/* Impost (column capital) horizontal lines */}
        <line x1="30"  y1="238" x2="60"  y2="238" stroke="#8B6914" strokeWidth="0.8" strokeOpacity="0.35"/>
        <line x1="300" y1="238" x2="330" y2="238" stroke="#8B6914" strokeWidth="0.8" strokeOpacity="0.35"/>

        {/* Column base plinths */}
        <rect x="46"  y="408" width="30" height="5" rx="1" fill="#C4A265" fillOpacity="0.4"/>
        <rect x="51"  y="402" width="20" height="7" rx="1" fill="#C4A265" fillOpacity="0.3"/>
        <rect x="284" y="408" width="30" height="5" rx="1" fill="#C4A265" fillOpacity="0.4"/>
        <rect x="289" y="402" width="20" height="7" rx="1" fill="#C4A265" fillOpacity="0.3"/>

        {/* Apex keystone gem */}
        <circle cx="180" cy="74" r="11" fill="none" stroke="#C0392B" strokeWidth="1.5" strokeOpacity="0.6"/>
        <circle cx="180" cy="74" r="6"  fill="#C0392B" fillOpacity="0.85"/>
        <circle cx="180" cy="74" r="3"  fill="#F2E8D0"/>
      </svg>

      {/* City label — inside the arch */}
      <div className="splash-texts">
        <div className="splash-title">BuService</div>
        <div className="splash-sub">SİVAS</div>
      </div>

      {/* Bus drives along the bottom */}
      <div className="splash-bus-row">
        <div className="s-bus">
          <div className="exhaust-group"><div className="puff p1"/><div className="puff p2"/><div className="puff p3"/></div>
          <div className="dust-group"><div className="dust d1"/><div className="dust d2"/><div className="dust d3"/></div>
          <svg width="160" height="74" viewBox="0 0 160 74">
            <rect x="8"  y="8"  width="124" height="50" rx="9" fill="#C0392B"/>
            <rect x="8"  y="8"  width="124" height="12" rx="9" fill="#962d22"/>
            <rect x="18" y="17" width="20"  height="15" rx="3" fill="#bfdbfe" opacity="0.85"/>
            <rect x="44" y="17" width="20"  height="15" rx="3" fill="#bfdbfe" opacity="0.85"/>
            <rect x="70" y="17" width="20"  height="15" rx="3" fill="#bfdbfe" opacity="0.85"/>
            <rect x="96" y="17" width="20"  height="15" rx="3" fill="#bfdbfe" opacity="0.85"/>
            <rect x="120" y="16" width="12" height="22" rx="3" fill="#93c5fd" opacity="0.6"/>
            <circle cx="130" cy="40" r="5"   fill="#fde68a"/>
            <circle cx="130" cy="40" r="2.5" fill="#D97706"/>
            <rect x="8"  y="36" width="7"   height="12" rx="2" fill="#D97706"/>
            <rect x="12" y="56" width="106" height="6"  rx="2" fill="#78120a"/>
            <text x="60" y="48" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#fff" letterSpacing="1">SİVAS</text>
            <circle cx="30"  cy="62" r="11" fill="#1A0E06"/>
            <circle cx="30"  cy="62" r="7"  fill="#2C1A0C"/>
            <circle cx="30"  cy="62" r="3"  fill="#6B5744"/>
            <circle cx="110" cy="62" r="11" fill="#1A0E06"/>
            <circle cx="110" cy="62" r="7"  fill="#2C1A0C"/>
            <circle cx="110" cy="62" r="3"  fill="#6B5744"/>
            <rect x="0" y="72" width="160" height="2" fill="#2C1A0C"/>
          </svg>
        </div>
      </div>

      <div className="splash-pw"><div className="splash-pf"/></div>
    </div>
  );
}