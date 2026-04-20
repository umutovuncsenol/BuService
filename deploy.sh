#!/bin/bash
set -e
echo "🚌 Sivas Otobüs Tahmin - Deploy başlıyor..."

# Stop default app
sudo systemctl stop hackathon-app 2>/dev/null || true

# Build frontend
cd ~/project/frontend
npm install
npm run build
echo "✅ Frontend build tamam"

# Install backend deps
cd ~/project/backend
pip install -r requirements.txt -q
echo "✅ Backend deps kuruldu"

# Kill anything on port 8000
fuser -k 8000/tcp 2>/dev/null || true

# Start backend (serves frontend too)
echo "🚀 Uygulama başlatılıyor port 8000..."
uvicorn main:app --host 0.0.0.0 --port 8000 &

echo "✅ Uygulama hazır: http://team-045.hackaton.sivas.edu.tr"
