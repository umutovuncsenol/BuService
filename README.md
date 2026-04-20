# Sivas Otobüs Tahmin Sistemi

Hackathon projesi — Sivas otobüs hatları için gecikme ve yoğunluk tahmin uygulaması.

## Kurulum ve Çalıştırma

### VM'de Deploy (Tek Komut)

```bash
chmod +x ~/project/deploy.sh
~/project/deploy.sh
```

Uygulama şu adreste çalışır: http://team-045.hackaton.sivas.edu.tr

### Manuel Kurulum

#### 1. Frontend Build
```bash
cd ~/project/frontend
npm install
npm run build
```

#### 2. Backend Bağımlılıkları
```bash
cd ~/project/backend
pip install -r requirements.txt
```

#### 3. Uygulamayı Başlat
```bash
cd ~/project/backend
uvicorn main:app --host 0.0.0.0 --port 8000
```

## Proje Yapısı

```
project/
├── backend/
│   ├── main.py              # FastAPI uygulaması
│   ├── requirements.txt
│   ├── start.sh
│   └── models/
│       ├── model_delay.cbm  # Gecikme tahmin modeli
│       ├── model_crowd.cbm  # Yoğunluk tahmin modeli
│       ├── encoders.json    # Kategorik encoder'lar
│       └── model_metadata.json
├── frontend/
│   ├── src/
│   │   ├── App.tsx          # Ana uygulama bileşeni
│   │   ├── api.ts           # API çağrıları
│   │   └── App.css          # Stiller
│   ├── index.html
│   └── vite.config.ts
├── deploy.sh                # Tek komutla deploy
└── README.md
```

## API Endpoints

- `POST /api/predict` — Tahmin yap
- `GET /api/stops` — Durak listesi
- `GET /api/health` — Sağlık kontrolü

## Hatlar

| Hat | Durak Sayısı |
|-----|-------------|
| L01 | 14          |
| L02 | 11          |
| L03 | 9           |
| L04 | 12          |
| L05 | 16          |
