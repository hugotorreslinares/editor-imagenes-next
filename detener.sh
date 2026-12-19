#!/bin/bash
# Detiene el servidor del Editor de Imagenes si esta corriendo en 3000/3100.
export PATH="$HOME/.nvm/versions/node/v22.23.1/bin:/usr/local/bin:/opt/homebrew/bin:/usr/sbin:/sbin:$PATH"
for PORT in 3000 3100; do
  for PID in $(lsof -ti "tcp:$PORT" -sTCP:LISTEN 2>/dev/null); do
    if ps -p "$PID" -o command= 2>/dev/null | grep -q "next"; then
      kill "$PID" 2>/dev/null && echo "Editor detenido (puerto $PORT, pid $PID)"
    fi
  done
done
