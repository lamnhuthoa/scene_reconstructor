#!/bin/sh
# Starts an image without any network, and builds a model and a scene in it.
#   docker/smoke_test.sh IMAGE
set -eu
here=$(cd "$(dirname "$0")" && pwd)
engines=$(mktemp -d)
cp -r "$here/smoke_engines/smoke-brush" "$here/../engines/examples/relief" "$engines"
chmod -R a+rX "$engines"
container=$(docker run -d --network none -v "$engines:/app/engines:ro" -v "$here:/smoke:ro" "$1")
trap 'docker rm -fv "$container" > /dev/null; rm -rf "$engines"' EXIT

for _ in $(seq 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$container")" = healthy ] && break
  sleep 2
done
if ! docker exec "$container" python /smoke/smoke_test.py; then
  docker logs "$container" 2>&1 | tail -60
  exit 1
fi
