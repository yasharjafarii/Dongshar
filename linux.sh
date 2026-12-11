#!/bin/sh
set -eu
cd "$(dirname "$0")"

domain=${1:-}
if [ "$#" -ne 1 ] || ! printf '%s\n' "$domain" | LC_ALL=C grep -Eq '^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$' ||
   [ "${#domain}" -gt 253 ] || [ "$(printf '%s' "$domain" | wc -l)" -ne 0 ]; then
  echo "Usage: sh linux.sh dong.example.com" >&2
  exit 2
fi
if ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "Docker Engine and Compose v2 are required. Start Docker and run with permission to use it." >&2
  exit 1
fi
export DONG_DOMAIN="$domain" APP_URL="https://$domain"
compose() {
  docker compose -p dongshar-linux -f docker-compose.yml -f compose.linux.yml "$@"
}
compose config --quiet
compose up --build -d
printf 'Site: %s\nHealth: %s/api/health\n' "$APP_URL" "$APP_URL"
printf 'Logs: docker compose -p dongshar-linux logs --tail=100 -f\n'
