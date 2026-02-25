#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "Usage: DATABASE_URL='postgres://user:pass@host:5432/db' ./scripts/smoke_gateway_postgres.sh"
  exit 1
fi

cd "$ROOT_DIR"
DATABASE_URL="$DATABASE_URL" ./scripts/smoke_gateway.sh
