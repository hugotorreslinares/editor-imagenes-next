#!/bin/bash
# Detiene el servidor del Editor de Imagenes si esta corriendo en 3000/3100.
for PORT in 3000 3100; do
  for PID in $(lsof -ti "tcp:$PORT" -sTCP:LISTEN 2>/dev/null); do
    if ps -p "$PID" -o command= 2>/dev/null | grep -q "next"; then
      kill "$PID" 2>/dev/null && echo "Editor detenido (puerto $PORT, pid $PID)"
    fi
  done
done
