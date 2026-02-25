# agentgrid-gateway

OpenAI-compatible API gateway for AI agents.

Scope (v1):
- `/v1/chat/completions`
- `/v1/embeddings`
- Auth, tenant context, request normalization, tracing

## Prototype (minimal deployable)

Path: `apps/gateway/prototype/server.js`

Run:

```bash
node apps/gateway/prototype/server.js
```

Default port: `8080` (override via `PORT`).
Demo budget: `10 USD` (override via `DEMO_MONTHLY_BUDGET_USD`).
Storage: memory by default; PostgreSQL when `DATABASE_URL` is set.

Website routes served by gateway:

- Public: `/`, `/product`, `/pricing`, `/docs`, `/status`, `/sign-in`, `/sign-up`
- Console UI: `/console` (and `/console/keys`, `/console/policies`, `/console/alerts`)

Demo runtime key:

- `Authorization: Bearer agk_demo_123456`
- Demo console session token: `Authorization: Bearer sess_demo_123456`

### Example: Chat Completions

```bash
curl -s http://localhost:8080/v1/chat/completions \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer agk_demo_123456' \
  -d '{
    "model": "gpt-4.1-mini",
    "messages": [{"role":"user","content":"hello"}],
    "routing": {"strategy":"balanced"},
    "metadata": {"tenant_request_tag":"order-agent"}
  }'
```

### Example: Embeddings

```bash
curl -s http://localhost:8080/v1/embeddings \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer agk_demo_123456' \
  -d '{"model":"text-embedding-3-small","input":"hello world"}'
```

### Budget behavior

- Tenant budget is enforced.
- If monthly budget is exceeded, runtime returns:
  - HTTP `402`
  - `error.code = BUDGET_EXCEEDED`

Quick check:

```bash
DEMO_MONTHLY_BUDGET_USD=0.000001 node apps/gateway/prototype/server.js
```

## Console API skeleton (`/api/v1`)

Prototype includes the v1 console API skeleton with standard envelope:

```json
{
  "data": {},
  "error": null,
  "request_id": "req_xxx",
  "timestamp": "2026-02-25T12:00:00Z"
}
```

Implemented groups:

- Auth + Tenant: `/api/v1/auth/sign-up`, `/api/v1/auth/sign-in`, `/api/v1/tenants`, `/api/v1/me`
- Overview: `/api/v1/overview`
- API Keys: list/create/rotate/disable/delete
- Routing Policies: list/create/patch/delete
- Models & Providers: `/api/v1/providers/models`
- Usage: summary/records/export CSV
- Billing: overview/budget/invoices/ledger
- Alerts(Webhook): list/create/test/patch/delete
- Audit Logs: list
- Settings: tenant + members CRUD

### Quick check

```bash
curl -s http://localhost:8080/api/v1/me \
  -H 'authorization: Bearer sess_demo_123456'
```

## Smoke test script

Run from repo root:

```bash
./scripts/smoke_gateway.sh
```

The script will:

- Start the prototype server
- Verify health, console envelope, runtime success path
- Verify usage summary updates
- Patch budget and verify runtime `402 BUDGET_EXCEEDED`

PostgreSQL mode:

```bash
DATABASE_URL='postgres://user:pass@localhost:5432/agentgrid' ./scripts/smoke_gateway.sh
```

or:

```bash
DATABASE_URL='postgres://user:pass@localhost:5432/agentgrid' ./scripts/smoke_gateway_postgres.sh
```

Notes:

- Postgres smoke requires `psql` in PATH.
- Postgres smoke requires `pg` dependency installed under `apps/gateway/prototype`.

## PostgreSQL mode (optional)

1. Install dependency:

```bash
cd apps/gateway/prototype
npm install
```

2. Ensure DB table exists:

```bash
psql "$DATABASE_URL" -f apps/gateway/prototype/POSTGRES_SETUP.sql
```

3. Run with database:

```bash
DATABASE_URL='postgres://user:pass@localhost:5432/agentgrid' node apps/gateway/prototype/server.js
```

`/debug/state` will include `"storage_mode":"postgres"` when active.

Table-backed in postgres mode: tenant budget/usage, API keys, usage records, billing ledger, invoices.
