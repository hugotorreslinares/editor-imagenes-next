#!/bin/bash
# Lanza el Editor de Imagenes (Next.js) en segundo plano y abre el navegador.
# Si ya esta corriendo, solo abre el navegador. Puerto: 3000 (3100 si esta ocupado).
set -u
PROJECT="/Users/hugotorres/proyectos-web/editor-imagenes-next"
PORT=3000
ALT_PORT=3100
LOG="/tmp/editor-imagenes-next.log"
URL_PATH="http://localhost"

export PATH="$HOME/.nvm/versions/node/v22.23.1/bin:/usr/local/bin:/opt/homebrew/bin:/usr/sbin:/sbin:$PATH"

notify() {
  if command -v osascript >/dev/null 2>&1; then
    osascript -e "display notification \"$1\" with title \"Editor de Imagenes\"" >/dev/null 2>&1 || true
  fi
}

editor_ok() {
  curl -s --max-time 2 "$URL_PATH:$1" | grep -q "Editor de Im"
}

cd "$PROJECT" || { notify "No se encontro la carpeta del proyecto"; exit 1; }

if editor_ok "$PORT"; then
  open "$URL_PATH:$PORT"
  exit 0
fi

# Puerto ocupado por otra aplicacion: usar el alternativo
if lsof -ti -sTCP:LISTEN ":$PORT" >/dev/null 2>&1; then
  PORT=$ALT_PORT
  if editor_ok "$PORT"; then
    open "$URL_PATH:$PORT"
    exit 0
  fi
fi

if ! command -v npm >/dev/null 2>&1; then
  notify "No se encontro Node/npm en esta Mac"
  exit 1
fi

notify "Iniciando editor... la primera vez puede tardar un minuto"
echo "--- inicio $(date) ---" >> "$LOG"

if [ ! -d node_modules ]; then
  npm install >> "$LOG" 2>&1 || { notify "Fallo npm install. Ver $LOG"; exit 1; }
fi

if [ ! -f .next/BUILD_ID ]; then
  npm run build >> "$LOG" 2>&1 || { notify "Fallo el build. Ver $LOG"; exit 1; }
fi

nohup npm run start -- -p "$PORT" >> "$LOG" 2>&1 &
SERVER_PID=$!
echo "Servidor lanzado pid=$SERVER_PID puerto=$PORT" >> "$LOG"

for i in $(seq 1 40); do
  if editor_ok "$PORT"; then
    open "$URL_PATH:$PORT"
    notify "Editor listo en puerto $PORT"
    exit 0
  fi
  sleep 1
done

notify "El servidor no respondio. Ver $LOG"
exit 1
