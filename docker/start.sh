#!/bin/sh
# Starts the app in the container. Everything it keeps goes to /data.
set -eu

if ! { mkdir -p /data/outputs /data/cache && [ -w /data ]; } 2>/dev/null; then
  echo "The folder mounted at /data cannot be written by user $(id -u)." >&2
  echo "Use a volume (-v scenes:/data), or give the folder to that user." >&2
  exit 1
fi

# From inside a container every visitor looks the same, so "only this computer"
# cannot be told from the network. There is always a key instead.
if [ -z "${API_TOKEN:-}" ]; then
  if [ ! -s /data/access-key ]; then
    (umask 077 && python -c "import secrets; print(secrets.token_urlsafe(32))" > /data/access-key)
  fi
  API_TOKEN=$(cat /data/access-key)
  export API_TOKEN
  echo "Open http://localhost:8002 and enter this access key:"
  echo
  echo "    $API_TOKEN"
  echo
fi

exec uvicorn app.main:app --app-dir /app/backend --host 0.0.0.0 --port 8002
