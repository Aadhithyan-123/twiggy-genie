#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"
ENV_FILE="$BACKEND_DIR/.env"
DEFAULT_DB="twiggy_genie_aadhithyan"

if [[ ! -f "$ENV_FILE" ]]; then
  JWT_GEN="$(openssl rand -hex 32)"
  HMAC_GEN="$(openssl rand -hex 32)"
  cat << EOF > "$ENV_FILE"
NODE_ENV=development
PORT=3001
DATABASE_URL=postgresql://localhost:5432/$DEFAULT_DB
JWT_SECRET=$JWT_GEN
CONFIRMATION_HMAC_SECRET=$HMAC_GEN
JWT_EXPIRES_IN_SECONDS=604800
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
MCP_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://localhost:3001,http://127.0.0.1:3001
CONFIRMATION_TTL_SECONDS=300
RECONFIRM_THRESHOLD_INR=2000
SSE_STEP_INTERVAL_MS=5000
DATA_DIR=../data
GEMINI_API_KEY=${GEMINI_API_KEY:-}
GEMINI_MODEL=gemini-3.5-flash-lite
ENABLE_LIVE_WEATHER=true
OPENWEATHER_API_KEY=${OPENWEATHER_API_KEY:-}
VITE_API_BASE_URL=http://localhost:3001
EOF
  echo "Created $ENV_FILE with DB $DEFAULT_DB and fresh secrets."
fi

set -a && source "$ENV_FILE" && set +a

DB_NAME="$(basename "${DATABASE_URL%%\?*}")"
if command -v createdb >/dev/null 2>&1 && [[ "$DATABASE_URL" == postgresql://localhost* ]]; then
  createdb "$DB_NAME" >/dev/null 2>&1 || true
fi

if [[ ! -d "$BACKEND_DIR/node_modules" ]]; then
  echo "Installing backend dependencies..."
  (cd "$BACKEND_DIR" && npm install)
fi

if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
  echo "Installing frontend dependencies..."
  (cd "$FRONTEND_DIR" && npm install)
fi

if command -v psql >/dev/null 2>&1; then
  echo "Applying schema to $DB_NAME..."
  (cd "$BACKEND_DIR" && psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql)
  if [[ -f "$ROOT_DIR/data/restaurants.json" && -f "$ROOT_DIR/data/dishes.json" ]]; then
    (cd "$BACKEND_DIR" && npm run db:seed)
  else
    echo "Warning: copy restaurants.json, dishes.json, and intents.json into $ROOT_DIR/data/ and run: cd backend && npm run db:seed"
  fi
fi

if [[ -z "${GEMINI_API_KEY:-}" ]]; then
  echo "WARNING: GEMINI_API_KEY is empty in backend/.env — Genie will run offline regex fallback instead of live Gemini AI."
else
  echo "GEMINI_API_KEY loaded — Genie will use live Gemini (${GEMINI_MODEL:-gemini-3.5-flash-lite})."
fi
echo "Starting Backend (:3001) and Frontend (:5173)..."
(cd "$BACKEND_DIR" && npm run dev) &
BACK_PID=$!
(cd "$FRONTEND_DIR" && npm run dev) &
FRONT_PID=$!

trap 'kill "$BACK_PID" "$FRONT_PID" 2>/dev/null || true' EXIT INT TERM
wait
