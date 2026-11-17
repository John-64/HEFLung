#!/usr/bin/env bash
# Avvia il server del fornitore e l'ospedale.
#   ./run.sh        interfaccia compilata (web/dist), ricompilata se i sorgenti sono cambiati
#   ./run.sh dev    interfaccia servita da Vite, aggiornata a ogni salvataggio
# Porte e percorsi in config.env. Le istanze precedenti vengono chiuse; se una porta è occupata
# da un altro programma si usa la prima libera successiva.
set -euo pipefail
cd "$(dirname "$0")"

# Carica config.env senza sovrascrivere le variabili già impostate nel terminale.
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

# Chiusura di un avvio precedente ancora attivo (stesso progetto, anche in un altro terminale) --------

RUN_FILE=".run.pid"
if [ -f "$RUN_FILE" ]; then
  old="$(cat "$RUN_FILE" 2>/dev/null || true)"
  if [ -n "$old" ] && [ "$old" != "$$" ] && ps -o command= -p "$old" 2>/dev/null | grep -q "run.sh"; then
    echo "Chiusura dell'avvio precedente di HEFLung ancora attivo."
    kill -TERM "$old" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$old" 2>/dev/null || break; sleep 0.3; done
  fi
fi
echo "$$" > "$RUN_FILE"

# Gestione delle porte ------------------------------------------------------------------------------

is_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

# Chiude le istanze di HEFLung rimaste in ascolto su una porta (per esempio dopo la chiusura del terminale).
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
      kill "$parent" 2>/dev/null || true   # processo figlio del ricaricamento automatico
      stopped=1
    fi
  done
  if [ "$stopped" = 1 ]; then
    echo "Chiusa un'istanza precedente di HEFLung sulla porta $port."
    for _ in 1 2 3 4 5 6 7 8 9 10; do is_busy "$port" || break; sleep 0.3; done
  fi
}

# Prima porta libera a partire da quella richiesta, evitando la porta indicata come secondo argomento.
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
[ "$HOSPITAL_PORT" != "$WANT_HOSPITAL" ] && echo "La porta $WANT_HOSPITAL è usata da un altro programma: l'ospedale usa la $HOSPITAL_PORT."
[ "$SERVER_PORT" != "$WANT_SERVER" ] && echo "La porta $WANT_SERVER è usata da un altro programma: il server usa la $SERVER_PORT."
if [ "$MODE" = "dev" ]; then
  WEB_PORT="$(free_port "$WANT_WEB" "")"
  [ "$WEB_PORT" != "$WANT_WEB" ] && echo "La porta $WANT_WEB è usata da un altro programma: l'interfaccia usa la $WEB_PORT."
  export HEFLUNG_WEB_DEV_PORT="$WEB_PORT"
  export HEFLUNG_DEV_WEB_URL="http://localhost:${WEB_PORT}"
fi

# Le porte effettive valgono anche per i servizi Python e per il proxy dell'interfaccia in sviluppo.
export HEFLUNG_HOSPITAL_PORT="$HOSPITAL_PORT"
export HEFLUNG_SERVER_PORT="$SERVER_PORT"
export HEFLUNG_SERVER_URL="http://127.0.0.1:${SERVER_PORT}"

# Ambiente e verifiche ------------------------------------------------------------------------------

if [ -d .venv ]; then source .venv/bin/activate; fi

MODEL_DIR="${HEFLUNG_MODEL_DIR:-modello}"
if [ ! -f "$MODEL_DIR/manifest.json" ]; then
  echo "Artefatti del modello non trovati in $MODEL_DIR/: copiarli come indicato in modello/README.md."
  exit 1
fi

# In sviluppo installa le dipendenze dell'interfaccia se mancano o sono cambiate.
if [ "$MODE" = "dev" ]; then
  stamp="web/node_modules/.package-lock.json"
  if [ ! -f "$stamp" ] || [ web/package.json -nt "$stamp" ] || [ web/package-lock.json -nt "$stamp" ]; then
    echo "Installazione delle dipendenze dell'interfaccia (npm install)..."
    (cd web && npm install --no-audit --no-fund)
  fi
fi
# Senza "dev" si ricompila l'interfaccia se manca o se i sorgenti sono più recenti.
if [ "$MODE" != "dev" ]; then
  if [ ! -f web/dist/index.html ] || [ -n "$(find web/src web/public web/index.html web/package.json -newer web/dist/index.html -print -quit 2>/dev/null)" ]; then
    echo "Compilazione dell'interfaccia (npm run build)..."
    [ -d web/node_modules ] || (cd web && npm install --no-audit --no-fund)
    (cd web && npm run build) || echo "Compilazione non riuscita: l'interfaccia mostrata potrebbe non essere aggiornata."
  fi
fi

# Avvio dei servizi, chiusi tutti insieme all'uscita (Ctrl+C o chiusura del terminale) ---------------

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
  echo "Ospedale (solo API):     http://127.0.0.1:${HOSPITAL_PORT}"
  echo
  echo "  Aprire l'interfaccia su  http://localhost:${WEB_PORT}  (si aggiorna a ogni salvataggio)"
  echo
  (cd web && npm run dev -- --clearScreen false)
else
  echo
  echo "  Aprire l'interfaccia su  http://127.0.0.1:${HOSPITAL_PORT}"
  echo
  uvicorn heflung.hospital_api:app --host 127.0.0.1 --port "$HOSPITAL_PORT" --log-level warning &
  PIDS+=($!)
  wait "${PIDS[@]}"
fi
