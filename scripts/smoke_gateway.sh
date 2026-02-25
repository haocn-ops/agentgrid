#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-8080}"
BASE_URL="http://127.0.0.1:${PORT}"
SERVER_LOG="${SERVER_LOG:-/tmp/agentgrid_gateway_smoke.log}"
PID_FILE="/tmp/agentgrid_gateway_smoke.pid"
DATABASE_URL="${DATABASE_URL:-}"
POSTGRES_SETUP_SQL="${ROOT_DIR}/apps/gateway/prototype/POSTGRES_SETUP.sql"

RUNTIME_AUTH="authorization: Bearer agk_demo_123456"
CONSOLE_AUTH="authorization: Bearer sess_demo_123456"

cleanup() {
  if [[ -f "$PID_FILE" ]]; then
    local pid
    pid="$(cat "$PID_FILE")"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" >/dev/null 2>&1 || true
      wait "$pid" 2>/dev/null || true
    fi
    rm -f "$PID_FILE"
  fi
}
trap cleanup EXIT

assert_contains() {
  local haystack="$1"
  local needle="$2"
  local label="$3"
  if [[ "$haystack" != *"$needle"* ]]; then
    echo "FAIL: ${label} (missing: ${needle})"
    echo "Body: ${haystack}"
    exit 1
  fi
}

request() {
  local method="$1"
  local path="$2"
  local auth_header="$3"
  local body="${4:-}"

  local tmp_file
  tmp_file="$(mktemp)"
  local code
  if [[ -n "$body" ]]; then
    code="$(curl -s -o "$tmp_file" -w "%{http_code}" -X "$method" "${BASE_URL}${path}" \
      -H "content-type: application/json" -H "$auth_header" -d "$body")"
  else
    code="$(curl -s -o "$tmp_file" -w "%{http_code}" -X "$method" "${BASE_URL}${path}" \
      -H "$auth_header")"
  fi
  local resp
  resp="$(cat "$tmp_file")"
  rm -f "$tmp_file"
  echo "${code}"$'\n'"${resp}"
}

if [[ -n "$DATABASE_URL" ]]; then
  echo "[pre] DATABASE_URL detected, preparing postgres mode"
  if ! command -v psql >/dev/null 2>&1; then
    echo "FAIL: psql is required for postgres mode"
    exit 1
  fi
  if ! (cd "$ROOT_DIR/apps/gateway/prototype" && node -e "require('pg')") >/dev/null 2>&1; then
    echo "FAIL: missing 'pg' module. Run: cd ${ROOT_DIR}/apps/gateway/prototype && npm install"
    exit 1
  fi
  psql "$DATABASE_URL" -f "$POSTGRES_SETUP_SQL" >/dev/null
fi

echo "[1/7] Starting gateway prototype on :${PORT}"
(
  cd "$ROOT_DIR"
  if [[ -n "$DATABASE_URL" ]]; then
    DATABASE_URL="$DATABASE_URL" node apps/gateway/prototype/server.js >"$SERVER_LOG" 2>&1
  else
    node apps/gateway/prototype/server.js >"$SERVER_LOG" 2>&1
  fi
) &
echo $! >"$PID_FILE"
sleep 1

echo "[2/7] Health check"
health="$(curl -s "${BASE_URL}/healthz")"
assert_contains "$health" "\"status\":\"ok\"" "healthz status"

echo "[3/7] Console me"
me_out="$(request GET /api/v1/me "$CONSOLE_AUTH")"
me_code="$(echo "$me_out" | sed -n '1p')"
me_body="$(echo "$me_out" | sed -n '2,$p')"
[[ "$me_code" == "200" ]] || { echo "FAIL: /api/v1/me status=$me_code"; echo "$me_body"; exit 1; }
assert_contains "$me_body" "\"request_id\":" "console envelope request_id"
assert_contains "$me_body" "\"error\":null" "console envelope error"

echo "[4/7] Runtime chat"
chat_out="$(request POST /v1/chat/completions "$RUNTIME_AUTH" '{"model":"gpt-4.1-mini","messages":[{"role":"user","content":"smoke"}],"routing":{"strategy":"balanced"}}')"
chat_code="$(echo "$chat_out" | sed -n '1p')"
chat_body="$(echo "$chat_out" | sed -n '2,$p')"
[[ "$chat_code" == "200" ]] || { echo "FAIL: runtime chat status=$chat_code"; echo "$chat_body"; exit 1; }
assert_contains "$chat_body" "\"meta\":" "runtime meta field"
assert_contains "$chat_body" "\"trace_id\":" "runtime trace_id"

echo "[5/7] Usage summary reflects runtime"
usage_out="$(request GET /api/v1/usage/summary "$CONSOLE_AUTH")"
usage_code="$(echo "$usage_out" | sed -n '1p')"
usage_body="$(echo "$usage_out" | sed -n '2,$p')"
[[ "$usage_code" == "200" ]] || { echo "FAIL: usage summary status=$usage_code"; echo "$usage_body"; exit 1; }
assert_contains "$usage_body" "\"total_tokens\":" "usage summary tokens"
assert_contains "$usage_body" "\"total_cost_usd\":" "usage summary cost"

if [[ -n "$DATABASE_URL" ]]; then
  echo "[5.1/7] Debug state should report postgres storage"
  debug_out="$(request GET /debug/state "$RUNTIME_AUTH")"
  debug_code="$(echo "$debug_out" | sed -n '1p')"
  debug_body="$(echo "$debug_out" | sed -n '2,$p')"
  [[ "$debug_code" == "200" ]] || { echo "FAIL: debug state status=$debug_code"; echo "$debug_body"; exit 1; }
  assert_contains "$debug_body" "\"storage_mode\":\"postgres\"" "postgres storage mode"
fi

echo "[6/7] Force tiny budget"
budget_out="$(request PATCH /api/v1/billing/budget "$CONSOLE_AUTH" '{"monthly_budget_usd":0.000001}')"
budget_code="$(echo "$budget_out" | sed -n '1p')"
budget_body="$(echo "$budget_out" | sed -n '2,$p')"
[[ "$budget_code" == "200" ]] || { echo "FAIL: billing budget patch status=$budget_code"; echo "$budget_body"; exit 1; }

echo "[7/7] Runtime should reject on budget overrun"
deny_out="$(request POST /v1/chat/completions "$RUNTIME_AUTH" '{"model":"gpt-4.1-mini","messages":[{"role":"user","content":"over budget"}],"max_tokens":64}')"
deny_code="$(echo "$deny_out" | sed -n '1p')"
deny_body="$(echo "$deny_out" | sed -n '2,$p')"
[[ "$deny_code" == "402" ]] || { echo "FAIL: expected 402, got $deny_code"; echo "$deny_body"; exit 1; }
assert_contains "$deny_body" "\"BUDGET_EXCEEDED\"" "budget exceeded error code"

echo "PASS: gateway smoke test completed"
