#!/usr/bin/env bash
# Starts the model provider server and the hospital.
#   ./run.sh        built interface (web/dist), rebuilt if the sources have changed
#   ./run.sh dev    interface served by Vite, reloaded on every save
# Ports and folders are set in config.env. Previous instances are stopped; if a port is used
# by another program, the next free one is used.
set -euo pipefail
cd "$(dirname "$0")"

# Loads config.env without overriding variables already set in the terminal.
trim() { local v="$1"; v="${v#"${v%%[![:space:]]*}"}"; v="${v%"${v##*[![:space:]]}"}"; printf '%s' "$v"; }
if [ -f config.env ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="$(trim "${line%%#*}")"
    [[ -z "$line" || "$line" != *=* ]] && continue
    key="$(trim "${line%%=*}")"
    value="$(trim "${line#*=}")"
    value="${value%\"}"; value="${value#\"}"
    [[ -z "$value" ]] && continue
    [ -z "${!key:-}" ] && export "$key=$value"
  done < config.env
fi

MODE="${1:-}"
WANT_HOSPITAL="${HEFLUNG_HOSPITAL_PORT:-8008}"
WANT_SERVER="${HEFLUNG_SERVER_PORT:-8009}"

# Stop a previous run that is still active (same project, possibly in another terminal)

RUN_FILE=".run.pid"
if [ -f "$RUN_FILE" ]; then
  old="$(cat "$RUN_FILE" 2>/dev/null || true)"
  if [ -n "$old" ] && [ "$old" != "$$" ] && ps -o command= -p "$old" 2>/dev/null | grep -q "run.sh"; then
    echo "Stopping the previous HEFLung run that is still active."
    kill -TERM "$old" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$old" 2>/dev/null || break; sleep 0.3; done
  fi
fi
echo "$$" > "$RUN_FILE"

# Ports

is_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

# Stops HEFLung instances still listening on a port (for example after the terminal was closed).
stop_previous() {
  local port="$1" pid parent cmd pcmd stopped=0
  for pid in $(lsof -nP -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true); do
    cmd="$(ps -o command= -p "$pid" 2>/dev/null || true)"
    parent="$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ' || true)"
    pcmd="$(ps -o command= -p "${parent:-0}" 2>/dev/null || true)"
    if [[ "$cmd" == *heflung.* || "$cmd" == *"$PWD/web/node_modules"* ]]; then
      kill "$pid" 2>/dev/null || true
      stopped=1
    elif [[ "$pcmd" == *heflung.* ]]; then
      kill "$parent" 2>/dev/null || true   # child process of the auto-reloader
      stopped=1
    fi
  done
  if [ "$stopped" = 1 ]; then
    echo "Stopped a previous HEFLung instance on port $port."
    for _ in 1 2 3 4 5 6 7 8 9 10; do is_busy "$port" || break; sleep 0.3; done
  fi
}

# First free port starting from the requested one, skipping the port given as second argument.
free_port() {
  local port="$1" avoid="$2"
  while is_busy "$port" || [ "$port" = "$avoid" ]; do port=$((port + 1)); done
  echo "$port"
}

stop_previous "$WANT_HOSPITAL"
stop_previous "$WANT_SERVER"
WANT_WEB="${HEFLUNG_WEB_DEV_PORT:-5173}"
[ "$MODE" = "dev" ] && stop_previous "$WANT_WEB"
HOSPITAL_PORT="$(free_port "$WANT_HOSPITAL" "$WANT_SERVER")"
SERVER_PORT="$(free_port "$WANT_SERVER" "$HOSPITAL_PORT")"
[ "$HOSPITAL_PORT" != "$WANT_HOSPITAL" ] && echo "Port $WANT_HOSPITAL is used by another program: the hospital uses $HOSPITAL_PORT."
[ "$SERVER_PORT" != "$WANT_SERVER" ] && echo "Port $WANT_SERVER is used by another program: the server uses $SERVER_PORT."
if [ "$MODE" = "dev" ]; then
  WEB_PORT="$(free_port "$WANT_WEB" "")"
  [ "$WEB_PORT" != "$WANT_WEB" ] && echo "Port $WANT_WEB is used by another program: the interface uses $WEB_PORT."
  export HEFLUNG_WEB_DEV_PORT="$WEB_PORT"
  export HEFLUNG_DEV_WEB_URL="http://localhost:${WEB_PORT}"
fi

# The actual ports also apply to the Python services and to the development proxy.
export HEFLUNG_HOSPITAL_PORT="$HOSPITAL_PORT"
export HEFLUNG_SERVER_PORT="$SERVER_PORT"
export HEFLUNG_SERVER_URL="http://127.0.0.1:${SERVER_PORT}"

# Environment and checks

if [ -d .venv ]; then source .venv/bin/activate; fi

MODEL_DIR="${HEFLUNG_MODEL_DIR:-processed/03_encrypted_inference/app_artifacts}"
if [ ! -f "$MODEL_DIR/manifest.json" ]; then
  echo "Model artifacts not found in $MODEL_DIR/: run notebook 03 and copy its app_artifacts folder there."
  exit 1
fi

# In development, install the interface dependencies if missing or changed.
if [ "$MODE" = "dev" ]; then
  stamp="web/node_modules/.package-lock.json"
  if [ ! -f "$stamp" ] || [ web/package.json -nt "$stamp" ] || [ web/package-lock.json -nt "$stamp" ]; then
    echo "Installing the interface dependencies (npm install)..."
    (cd web && npm install --no-audit --no-fund)
  fi
fi
# Without "dev", rebuild the interface if missing or older than the sources.
if [ "$MODE" != "dev" ]; then
  if [ ! -f web/dist/index.html ] || [ -n "$(find web/src web/public web/index.html web/package.json -newer web/dist/index.html -print -quit 2>/dev/null)" ]; then
    echo "Building the interface (npm run build)..."
    [ -d web/node_modules ] || (cd web && npm install --no-audit --no-fund)
    (cd web && npm run build) || echo "Build failed: the interface shown may be out of date."
  fi
fi

# Start the services; all of them are stopped on exit (Ctrl+C or closing the terminal)

PIDS=()
cleanup() {
  trap - EXIT
  [ "$(cat "$RUN_FILE" 2>/dev/null)" = "$$" ] && rm -f "$RUN_FILE"
  local pid
  for pid in ${PIDS[@]+"${PIDS[@]}"}; do
    pkill -TERM -P "$pid" 2>/dev/null || true
    kill "$pid" 2>/dev/null || true
  done
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

uvicorn heflung.server_api:app --host 127.0.0.1 --port "$SERVER_PORT" --log-level warning &
PIDS+=($!)

if [ "$MODE" = "dev" ]; then
  uvicorn heflung.hospital_api:app --host 127.0.0.1 --port "$HOSPITAL_PORT" --log-level warning \
    --reload --reload-dir src &
  PIDS+=($!)
  echo "Hospital (API only):  http://127.0.0.1:${HOSPITAL_PORT}"
  echo
  echo "  Open the interface at  http://localhost:${WEB_PORT}  (reloaded on every save)"
  echo
  (cd web && npm run dev -- --clearScreen false)
else
  echo
  echo "  Open the interface at  http://127.0.0.1:${HOSPITAL_PORT}"
  echo
  uvicorn heflung.hospital_api:app --host 127.0.0.1 --port "$HOSPITAL_PORT" --log-level warning &
  PIDS+=($!)
  wait "${PIDS[@]}"
fi
