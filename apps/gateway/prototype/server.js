const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 8080);
const DEMO_MONTHLY_BUDGET_USD = Number(process.env.DEMO_MONTHLY_BUDGET_USD || 10);
const DATABASE_URL = process.env.DATABASE_URL || "";
const STATE_ROW_ID = "agentgrid_gateway_prototype_state_v1";
const WEB_ROOT = path.resolve(__dirname, "../../console/web");

function nowIso() {
  return new Date().toISOString();
}

function uid(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function parseAuthBearer(req) {
  const auth = req.headers.authorization || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1] : null;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, payload, headers = {}) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(payload));
}

function sendText(res, statusCode, body, headers = {}) {
  res.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8", ...headers });
  res.end(body);
}

function contentTypeFor(filePath) {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".js")) return "application/javascript; charset=utf-8";
  return "application/octet-stream";
}

function isPathInside(base, target) {
  const rel = path.relative(base, target);
  return !rel.startsWith("..") && !path.isAbsolute(rel);
}

function sendStaticFile(res, filePath, method = "GET") {
  try {
    if (!fs.existsSync(filePath)) return false;
    const data = fs.readFileSync(filePath);
    res.writeHead(200, { "Content-Type": contentTypeFor(filePath) });
    if (method === "HEAD") {
      res.end();
    } else {
      res.end(data);
    }
    return true;
  } catch (e) {
    sendText(res, 500, `Static file error: ${e.message}`);
    return true;
  }
}

function requestId() {
  return uid("req");
}

function traceId() {
  return uid("trc");
}

function consoleOk(res, rid, data, statusCode = 200) {
  sendJson(res, statusCode, {
    data,
    error: null,
    request_id: rid,
    timestamp: nowIso(),
  });
}

function consoleErr(res, rid, statusCode, code, message, details = {}) {
  sendJson(res, statusCode, {
    data: null,
    error: { code, message, details },
    request_id: rid,
    timestamp: nowIso(),
  });
}

function runtimeErr(res, rid, statusCode, code, message, details = {}) {
  sendJson(res, statusCode, {
    request_id: rid,
    error: { code, message, details },
  });
}

function hashPassword(password) {
  return crypto.createHash("sha256").update(String(password)).digest("hex");
}

const seedState = {
  tenants: {
    ten_demo: {
      id: "ten_demo",
      name: "Demo Tenant",
      timezone: "UTC",
      language: "en",
      monthlyBudgetUsd: DEMO_MONTHLY_BUDGET_USD,
      usedUsd: 0,
      budgetEnforced: true,
      defaultStrategy: "balanced",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
  },
  users: {
    usr_demo: {
      id: "usr_demo",
      email: "demo@agentgrid.ai",
      passwordHash: hashPassword("demo1234"),
      emailVerified: true,
      tenantId: "ten_demo",
      role: "owner",
      createdAt: nowIso(),
    },
  },
  sessions: {
    sess_demo_123456: {
      token: "sess_demo_123456",
      userId: "usr_demo",
      tenantId: "ten_demo",
      createdAt: nowIso(),
    },
  },
  members: [
    {
      id: "mem_demo_owner",
      tenantId: "ten_demo",
      email: "demo@agentgrid.ai",
      role: "owner",
      status: "active",
      invitedAt: nowIso(),
      joinedAt: nowIso(),
    },
  ],
  apiKeys: [
    {
      id: "key_demo_1",
      key: "agk_demo_123456",
      prefix: "agk_demo",
      tenantId: "ten_demo",
      name: "Default Runtime Key",
      scope: "runtime",
      status: "active",
      createdBy: "demo@agentgrid.ai",
      lastUsedAt: null,
      createdAt: nowIso(),
      rotatedFrom: null,
      disabledAt: null,
    },
  ],
  routingPolicies: [
    {
      id: "pol_demo_default",
      tenantId: "ten_demo",
      name: "Default Balanced",
      strategy: "balanced",
      allowModels: [],
      denyModels: [],
      maxCostUsd: null,
      maxLatencyMs: null,
      retryCount: 1,
      isDefault: true,
      createdBy: "demo@agentgrid.ai",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
  ],
  providerModels: [
    {
      provider: "openai",
      model: "gpt-4.1-mini",
      inputPrice: 0.0000015,
      outputPrice: 0.000002,
      p95LatencyMs: 700,
      successRate5m: 99.5,
      health: "healthy",
    },
    {
      provider: "anthropic",
      model: "claude-3-5-haiku-latest",
      inputPrice: 0.0000012,
      outputPrice: 0.0000018,
      p95LatencyMs: 900,
      successRate5m: 99.2,
      health: "healthy",
    },
  ],
  usageRecords: [],
  ledgerEntries: [],
  invoices: [
    {
      id: "inv_demo_current",
      tenantId: "ten_demo",
      year: new Date().getUTCFullYear(),
      month: new Date().getUTCMonth() + 1,
      usageCostUsd: 0,
      adjustmentsUsd: 0,
      totalUsd: 0,
      status: "open",
      generatedAt: nowIso(),
      dueAt: nowIso(),
    },
  ],
  webhooks: [],
  auditLogs: [],
};

let state = JSON.parse(JSON.stringify(seedState));

async function createStore(initialState) {
  if (!DATABASE_URL) {
    return {
      mode: "memory",
      async load() {
        return JSON.parse(JSON.stringify(initialState));
      },
      async save() {},
      async query() {
        throw new Error("query is unavailable in memory mode");
      },
      async close() {},
    };
  }

  let pg;
  try {
    // Lazy import so memory mode does not require external dependency.
    pg = require("pg");
  } catch {
    throw new Error("DATABASE_URL is set but 'pg' package is not installed. Run: npm install pg");
  }

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  await client.query(`
    create table if not exists prototype_state (
      id text primary key,
      payload jsonb not null,
      updated_at timestamptz not null default now()
    )
  `);
  await client.query(`
    create table if not exists prototype_tenants (
      id text primary key,
      name text not null,
      timezone text not null default 'UTC',
      language text not null default 'en',
      monthly_budget_usd numeric(12,6) not null default 0,
      used_usd numeric(12,6) not null default 0,
      budget_enforced boolean not null default true,
      default_strategy text not null default 'balanced',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  `);
  await client.query(`
    create table if not exists prototype_api_keys (
      id text primary key,
      raw_key text not null unique,
      key_prefix text not null,
      tenant_id text not null references prototype_tenants(id) on delete cascade,
      name text not null,
      scope text not null default 'runtime',
      status text not null default 'active',
      created_by text not null,
      last_used_at timestamptz,
      created_at timestamptz not null default now(),
      rotated_from text,
      disabled_at timestamptz
    )
  `);
  await client.query(`
    create table if not exists prototype_usage_records (
      id text primary key,
      tenant_id text not null references prototype_tenants(id) on delete cascade,
      request_id text not null,
      trace_id text not null,
      endpoint text not null,
      provider text not null,
      model text not null,
      status text not null,
      prompt_tokens integer not null,
      completion_tokens integer not null,
      total_tokens integer not null,
      cost_usd numeric(12,6) not null,
      latency_ms integer not null,
      metadata jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    )
  `);
  await client.query(`
    create table if not exists prototype_billing_ledger_entries (
      id text primary key,
      tenant_id text not null references prototype_tenants(id) on delete cascade,
      usage_record_id text references prototype_usage_records(id) on delete set null,
      entry_type text not null,
      amount_usd numeric(12,6) not null,
      currency text not null default 'USD',
      reference text,
      created_at timestamptz not null default now()
    )
  `);
  await client.query(`
    create table if not exists prototype_invoices (
      id text primary key,
      tenant_id text not null references prototype_tenants(id) on delete cascade,
      year integer not null,
      month integer not null,
      usage_cost_usd numeric(12,6) not null default 0,
      adjustments_usd numeric(12,6) not null default 0,
      total_usd numeric(12,6) not null default 0,
      status text not null default 'open',
      generated_at timestamptz not null default now(),
      due_at timestamptz not null default now(),
      unique (tenant_id, year, month)
    )
  `);
  await client.query(`
    create index if not exists idx_prototype_usage_tenant_created_at
      on prototype_usage_records(tenant_id, created_at desc)
  `);
  await client.query(`
    create index if not exists idx_prototype_ledger_tenant_created_at
      on prototype_billing_ledger_entries(tenant_id, created_at desc)
  `);

  return {
    mode: "postgres",
    async load() {
      const res = await client.query("select payload from prototype_state where id = $1", [STATE_ROW_ID]);
      if (!res.rows.length) {
        await client.query(
          "insert into prototype_state (id, payload, updated_at) values ($1, $2::jsonb, now())",
          [STATE_ROW_ID, JSON.stringify(initialState)]
        );
        return JSON.parse(JSON.stringify(initialState));
      }
      return res.rows[0].payload;
    },
    async save(nextState) {
      await client.query("update prototype_state set payload = $2::jsonb, updated_at = now() where id = $1", [
        STATE_ROW_ID,
        JSON.stringify(nextState),
      ]);
    },
    async query(text, params = []) {
      return client.query(text, params);
    },
    async close() {
      await client.end();
    },
  };
}

function isPostgresMode() {
  return Boolean(serverStore && serverStore.mode === "postgres");
}

function mapTenantRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    timezone: r.timezone,
    language: r.language,
    monthlyBudgetUsd: Number(r.monthly_budget_usd),
    usedUsd: Number(r.used_usd),
    budgetEnforced: Boolean(r.budget_enforced),
    defaultStrategy: r.default_strategy,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

function mapApiKeyRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    key: r.raw_key,
    prefix: r.key_prefix,
    tenantId: r.tenant_id,
    name: r.name,
    scope: r.scope,
    status: r.status,
    createdBy: r.created_by,
    lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    rotatedFrom: r.rotated_from,
    disabledAt: r.disabled_at ? new Date(r.disabled_at).toISOString() : null,
  };
}

async function pgEnsureDemoRows() {
  if (!isPostgresMode()) return;
  await serverStore.query(
    `insert into prototype_tenants
      (id, name, timezone, language, monthly_budget_usd, used_usd, budget_enforced, default_strategy, created_at, updated_at)
     values
      ($1, $2, $3, $4, $5, $6, $7, $8, now(), now())
     on conflict (id) do update
       set name = excluded.name,
           timezone = excluded.timezone,
           language = excluded.language,
           monthly_budget_usd = excluded.monthly_budget_usd,
           budget_enforced = excluded.budget_enforced,
           default_strategy = excluded.default_strategy,
           updated_at = now()`,
    ["ten_demo", "Demo Tenant", "UTC", "en", DEMO_MONTHLY_BUDGET_USD, 0, true, "balanced"]
  );
  await serverStore.query(
    `insert into prototype_api_keys
      (id, raw_key, key_prefix, tenant_id, name, scope, status, created_by, created_at)
     values
      ($1, $2, $3, $4, $5, $6, $7, $8, now())
     on conflict (raw_key) do nothing`,
    ["key_demo_1", "agk_demo_123456", "agk_demo", "ten_demo", "Default Runtime Key", "runtime", "active", "demo@agentgrid.ai"]
  );
  await serverStore.query(
    `insert into prototype_invoices
      (id, tenant_id, year, month, usage_cost_usd, adjustments_usd, total_usd, status, generated_at, due_at)
     values
      ($1, $2, extract(year from now())::int, extract(month from now())::int, 0, 0, 0, 'open', now(), now())
     on conflict (tenant_id, year, month) do nothing`,
    ["inv_demo_current", "ten_demo"]
  );
}

async function pgGetTenant(tenantId) {
  const res = await serverStore.query("select * from prototype_tenants where id = $1", [tenantId]);
  return mapTenantRow(res.rows[0]);
}

async function pgAuthRuntime(rawKey) {
  const keyRes = await serverStore.query(
    "select * from prototype_api_keys where raw_key = $1 and status = 'active' limit 1",
    [rawKey]
  );
  if (!keyRes.rows.length) return null;
  const r = keyRes.rows[0];
  const tenant = await pgGetTenant(r.tenant_id);
  if (!tenant) return null;
  return {
    apiKey: mapApiKeyRow(r),
    tenant,
  };
}

async function pgMarkApiKeyUsed(keyId) {
  await serverStore.query("update prototype_api_keys set last_used_at = now() where id = $1", [keyId]);
}

async function pgIncreaseTenantUsed(tenantId, amountUsd) {
  await serverStore.query(
    "update prototype_tenants set used_usd = used_usd + $2::numeric, updated_at = now() where id = $1",
    [tenantId, amountUsd]
  );
}

async function pgSetTenantBudget(tenantId, amountUsd) {
  await serverStore.query("update prototype_tenants set monthly_budget_usd = $2::numeric, updated_at = now() where id = $1", [
    tenantId,
    amountUsd,
  ]);
}

async function pgListApiKeys(tenantId) {
  const res = await serverStore.query(
    "select * from prototype_api_keys where tenant_id = $1 order by created_at desc",
    [tenantId]
  );
  return res.rows.map(mapApiKeyRow);
}

async function pgInsertApiKey({ id, key, prefix, tenantId, name, scope, status, createdBy, rotatedFrom = null }) {
  await serverStore.query(
    `insert into prototype_api_keys
      (id, raw_key, key_prefix, tenant_id, name, scope, status, created_by, created_at, rotated_from)
     values ($1,$2,$3,$4,$5,$6,$7,$8,now(),$9)`,
    [id, key, prefix, tenantId, name, scope, status, createdBy, rotatedFrom]
  );
}

async function pgDisableApiKey(tenantId, keyId) {
  const res = await serverStore.query(
    `update prototype_api_keys
     set status = 'disabled', disabled_at = now()
     where id = $1 and tenant_id = $2
     returning *`,
    [keyId, tenantId]
  );
  return mapApiKeyRow(res.rows[0]);
}

async function pgDeleteApiKey(tenantId, keyId) {
  const res = await serverStore.query("delete from prototype_api_keys where id = $1 and tenant_id = $2 returning id", [
    keyId,
    tenantId,
  ]);
  return res.rows.length > 0;
}

async function pgInsertUsageAndLedgerAndInvoice(tenantId, usage) {
  const usageId = uid("usg");
  const requestId = uid("rqt");
  await serverStore.query(
    `insert into prototype_usage_records
      (id, tenant_id, request_id, trace_id, endpoint, provider, model, status, prompt_tokens, completion_tokens, total_tokens, cost_usd, latency_ms, metadata, created_at)
     values
      ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb, now())`,
    [
      usageId,
      tenantId,
      requestId,
      usage.traceId,
      usage.endpoint,
      usage.provider,
      usage.model,
      usage.status,
      usage.promptTokens,
      usage.completionTokens,
      usage.totalTokens,
      usage.costUsd,
      usage.latencyMs,
      JSON.stringify(usage.metadata || {}),
    ]
  );
  await serverStore.query(
    `insert into prototype_billing_ledger_entries
      (id, tenant_id, usage_record_id, entry_type, amount_usd, currency, reference, created_at)
     values
      ($1,$2,$3,'usage_debit',$4,'USD',$5, now())`,
    [uid("led"), tenantId, usageId, usage.costUsd, requestId]
  );
  await serverStore.query(
    `insert into prototype_invoices
      (id, tenant_id, year, month, usage_cost_usd, adjustments_usd, total_usd, status, generated_at, due_at)
     values
      ($1, $2, extract(year from now())::int, extract(month from now())::int, $3, 0, $3, 'open', now(), now())
     on conflict (tenant_id, year, month)
     do update set
       usage_cost_usd = prototype_invoices.usage_cost_usd + excluded.usage_cost_usd,
       total_usd = (prototype_invoices.usage_cost_usd + excluded.usage_cost_usd) + prototype_invoices.adjustments_usd`,
    [uid("inv"), tenantId, usage.costUsd]
  );
}

async function pgListUsage(tenantId, query) {
  const values = [tenantId];
  const where = ["tenant_id = $1"];
  const addFilter = (v, column) => {
    if (!v) return;
    values.push(v);
    where.push(`${column} = $${values.length}`);
  };
  addFilter(query.get("provider"), "provider");
  addFilter(query.get("model"), "model");
  addFilter(query.get("endpoint"), "endpoint");
  addFilter(query.get("status"), "status");

  const from = query.get("from");
  const to = query.get("to");
  if (from) {
    values.push(from);
    where.push(`created_at >= $${values.length}::timestamptz`);
  }
  if (to) {
    values.push(to);
    where.push(`created_at <= $${values.length}::timestamptz`);
  }

  const res = await serverStore.query(
    `select * from prototype_usage_records where ${where.join(" and ")} order by created_at desc`,
    values
  );
  return res.rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    requestId: r.request_id,
    traceId: r.trace_id,
    endpoint: r.endpoint,
    provider: r.provider,
    model: r.model,
    status: r.status,
    promptTokens: r.prompt_tokens,
    completionTokens: r.completion_tokens,
    totalTokens: r.total_tokens,
    costUsd: Number(r.cost_usd),
    latencyMs: r.latency_ms,
    metadata: r.metadata || {},
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

async function pgListInvoices(tenantId, year = 0) {
  const res = await serverStore.query(
    "select * from prototype_invoices where tenant_id = $1 and ($2::int = 0 or year = $2::int) order by year desc, month desc",
    [tenantId, year]
  );
  return res.rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    year: r.year,
    month: r.month,
    usageCostUsd: Number(r.usage_cost_usd),
    adjustmentsUsd: Number(r.adjustments_usd),
    totalUsd: Number(r.total_usd),
    status: r.status,
    generatedAt: new Date(r.generated_at).toISOString(),
    dueAt: new Date(r.due_at).toISOString(),
  }));
}

async function pgGetInvoice(tenantId, invoiceId) {
  const rows = await pgListInvoices(tenantId, 0);
  return rows.find((x) => x.id === invoiceId) || null;
}

async function pgListLedger(tenantId, from, to) {
  const values = [tenantId];
  const where = ["tenant_id = $1"];
  if (from) {
    values.push(from);
    where.push(`created_at >= $${values.length}::timestamptz`);
  }
  if (to) {
    values.push(to);
    where.push(`created_at <= $${values.length}::timestamptz`);
  }
  const res = await serverStore.query(
    `select * from prototype_billing_ledger_entries where ${where.join(" and ")} order by created_at desc`,
    values
  );
  return res.rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    usageRecordId: r.usage_record_id,
    entryType: r.entry_type,
    amountUsd: Number(r.amount_usd),
    currency: r.currency,
    reference: r.reference,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

function pushAuditLog(tenantId, actor, role, action, resource, changeSummary, ip = null) {
  state.auditLogs.push({
    id: uid("aud"),
    tenantId,
    actor,
    role,
    action,
    resource,
    changeSummary,
    ip,
    createdAt: nowIso(),
  });
}

function getUserByEmail(email) {
  return Object.values(state.users).find((u) => u.email.toLowerCase() === String(email || "").toLowerCase());
}

function authConsole(req) {
  const token = parseAuthBearer(req);
  if (!token) return { ok: false, status: 401, code: "AUTH_UNAUTHORIZED", message: "Missing session token" };
  const session = state.sessions[token];
  if (!session) return { ok: false, status: 401, code: "AUTH_UNAUTHORIZED", message: "Invalid session token" };
  const user = state.users[session.userId];
  const tenant = state.tenants[session.tenantId];
  if (!user || !tenant) return { ok: false, status: 401, code: "AUTH_UNAUTHORIZED", message: "Invalid session context" };
  return { ok: true, token, session, user, tenant };
}

async function authRuntime(req) {
  const key = parseAuthBearer(req);
  if (!key) return { ok: false, status: 401, code: "AUTH_INVALID_KEY", message: "Invalid API key" };
  if (isPostgresMode()) {
    const row = await pgAuthRuntime(key);
    if (!row) return { ok: false, status: 401, code: "AUTH_INVALID_KEY", message: "Invalid API key" };
    return { ok: true, apiKey: row.apiKey, tenant: row.tenant };
  }
  const apiKey = state.apiKeys.find((k) => k.key === key && k.status === "active");
  if (!apiKey) return { ok: false, status: 401, code: "AUTH_INVALID_KEY", message: "Invalid API key" };
  const tenant = state.tenants[apiKey.tenantId];
  if (!tenant) return { ok: false, status: 401, code: "AUTH_INVALID_KEY", message: "Invalid API key" };
  return { ok: true, apiKey, tenant };
}

function roleAllowed(role, allowedRoles) {
  return allowedRoles.includes(role);
}

function estimateTokensChat(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const text = messages.map((m) => String(m.content || "")).join(" ");
  const promptTokens = Math.max(1, Math.ceil(text.length / 4));
  const requestedMaxTokens = Number(body.max_tokens || 120);
  const completionTokens = Math.max(1, Math.min(requestedMaxTokens, 4000));
  return { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens };
}

function estimateTokensEmbedding(body) {
  const src = Array.isArray(body.input) ? body.input.join(" ") : String(body.input || "");
  const promptTokens = Math.max(1, Math.ceil(src.length / 4));
  return { promptTokens, completionTokens: 0, totalTokens: promptTokens };
}

function chooseCandidate(strategy, requestedModel) {
  const candidates = state.providerModels.filter((m) => m.health !== "circuit_open");
  if (!candidates.length) return null;

  if (requestedModel) {
    const exact = candidates.find((c) => c.model === requestedModel);
    if (exact) return exact;
  }

  const copy = [...candidates];
  if (strategy === "cheapest") {
    copy.sort((a, b) => a.inputPrice + a.outputPrice - (b.inputPrice + b.outputPrice));
  } else if (strategy === "fastest") {
    copy.sort((a, b) => a.p95LatencyMs - b.p95LatencyMs);
  } else {
    copy.sort((a, b) => {
      const aScore = 0.4 * (1 / (a.inputPrice + a.outputPrice)) + 0.3 * (1 / a.p95LatencyMs) + 0.3 * (a.successRate5m / 100);
      const bScore = 0.4 * (1 / (b.inputPrice + b.outputPrice)) + 0.3 * (1 / b.p95LatencyMs) + 0.3 * (b.successRate5m / 100);
      return bScore - aScore;
    });
  }
  return copy[0];
}

function estimateCostUsd(tokens, candidate) {
  return Number((tokens.promptTokens * candidate.inputPrice + tokens.completionTokens * candidate.outputPrice).toFixed(6));
}

function budgetCheck(tenant, estimatedCostUsd) {
  if (!tenant.budgetEnforced) return { ok: true };
  if (tenant.monthlyBudgetUsd <= 0) return { ok: true };
  if (tenant.usedUsd + estimatedCostUsd > tenant.monthlyBudgetUsd) {
    return { ok: false, status: 402, code: "BUDGET_EXCEEDED", message: "Monthly budget exceeded" };
  }
  return { ok: true };
}

function addUsageAndLedger(tenantId, endpoint, provider, model, status, tokens, costUsd, latencyMs, trace, metadata) {
  const rec = {
    id: uid("usg"),
    tenantId,
    requestId: uid("rqt"),
    traceId: trace,
    endpoint,
    provider,
    model,
    status,
    promptTokens: tokens.promptTokens,
    completionTokens: tokens.completionTokens,
    totalTokens: tokens.totalTokens,
    costUsd,
    latencyMs,
    metadata: metadata || {},
    createdAt: nowIso(),
  };
  state.usageRecords.push(rec);

  const ledger = {
    id: uid("led"),
    tenantId,
    usageRecordId: rec.id,
    entryType: "usage_debit",
    amountUsd: costUsd,
    currency: "USD",
    reference: rec.requestId,
    createdAt: nowIso(),
  };
  state.ledgerEntries.push(ledger);

  const d = new Date();
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  let invoice = state.invoices.find((i) => i.tenantId === tenantId && i.year === year && i.month === month);
  if (!invoice) {
    invoice = {
      id: uid("inv"),
      tenantId,
      year,
      month,
      usageCostUsd: 0,
      adjustmentsUsd: 0,
      totalUsd: 0,
      status: "open",
      generatedAt: nowIso(),
      dueAt: nowIso(),
    };
    state.invoices.push(invoice);
  }
  invoice.usageCostUsd = Number((invoice.usageCostUsd + costUsd).toFixed(6));
  invoice.totalUsd = Number((invoice.usageCostUsd + invoice.adjustmentsUsd).toFixed(6));
}

function openAIChatResponse(body, selectedModel, tokens, trace, meta) {
  const userPrompt = Array.isArray(body.messages) ? body.messages.map((m) => String(m.content || "")).join("\n") : "";
  return {
    id: `chatcmpl_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: selectedModel,
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: `Prototype response from ${meta.provider}/${selectedModel}. Received ${userPrompt.length} chars.`,
        },
        finish_reason: "stop",
      },
    ],
    usage: {
      prompt_tokens: tokens.promptTokens,
      completion_tokens: tokens.completionTokens,
      total_tokens: tokens.totalTokens,
    },
    meta: {
      provider: meta.provider,
      selected_model: selectedModel,
      cost_usd: meta.costUsd,
      trace_id: trace,
    },
  };
}

function openAIEmbeddingResponse(selectedModel, input, tokens, trace, meta) {
  const seed = crypto.createHash("sha256").update(String(input || "")).digest();
  const vector = Array.from(seed.slice(0, 8)).map((x) => Number((x / 255).toFixed(6)));
  return {
    object: "list",
    data: [{ object: "embedding", index: 0, embedding: vector }],
    model: selectedModel,
    usage: {
      prompt_tokens: tokens.promptTokens,
      total_tokens: tokens.totalTokens,
    },
    meta: {
      provider: meta.provider,
      selected_model: selectedModel,
      cost_usd: meta.costUsd,
      trace_id: trace,
    },
  };
}

async function handleRuntime(req, res, url) {
  const rid = requestId();
  const trace = traceId();
  const auth = await authRuntime(req);
  if (!auth.ok) return runtimeErr(res, rid, auth.status, auth.code, auth.message);

  let body;
  try {
    body = await parseBody(req);
  } catch (e) {
    return runtimeErr(res, rid, 400, "INVALID_JSON", e.message);
  }

  const strategy = body.routing?.strategy || auth.tenant.defaultStrategy || "balanced";
  const candidate = chooseCandidate(strategy, body.model);
  if (!candidate) return runtimeErr(res, rid, 400, "ROUTING_NO_CANDIDATE", "No healthy candidate available");

  const isChat = url.pathname === "/v1/chat/completions";
  const tokens = isChat ? estimateTokensChat(body) : estimateTokensEmbedding(body);
  const estimatedCostUsd = estimateCostUsd(tokens, candidate);
  const budget = budgetCheck(auth.tenant, estimatedCostUsd);
  if (!budget.ok) return runtimeErr(res, rid, budget.status, budget.code, budget.message);

  if (isPostgresMode()) {
    await pgIncreaseTenantUsed(auth.tenant.id, estimatedCostUsd);
    await pgMarkApiKeyUsed(auth.apiKey.id);
    await pgInsertUsageAndLedgerAndInvoice(auth.tenant.id, {
      traceId: trace,
      endpoint: url.pathname,
      provider: candidate.provider,
      model: candidate.model,
      status: "success",
      promptTokens: tokens.promptTokens,
      completionTokens: tokens.completionTokens,
      totalTokens: tokens.totalTokens,
      costUsd: estimatedCostUsd,
      latencyMs: candidate.p95LatencyMs,
      metadata: body.metadata || {},
    });
  } else {
    auth.tenant.usedUsd = Number((auth.tenant.usedUsd + estimatedCostUsd).toFixed(6));
    auth.apiKey.lastUsedAt = nowIso();
    addUsageAndLedger(
      auth.tenant.id,
      url.pathname,
      candidate.provider,
      candidate.model,
      "success",
      tokens,
      estimatedCostUsd,
      candidate.p95LatencyMs,
      trace,
      body.metadata || {}
    );
  }

  const meta = { provider: candidate.provider, costUsd: estimatedCostUsd };
  if (isChat) return sendJson(res, 200, openAIChatResponse(body, candidate.model, tokens, trace, meta));
  return sendJson(res, 200, openAIEmbeddingResponse(candidate.model, body.input, tokens, trace, meta));
}

function parseIsoOrNull(v) {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function withinRange(isoString, from, to) {
  const t = new Date(isoString).getTime();
  if (from && t < from.getTime()) return false;
  if (to && t > to.getTime()) return false;
  return true;
}

function computeOverview(tenantId, from, to) {
  const rows = state.usageRecords.filter((r) => r.tenantId === tenantId && withinRange(r.createdAt, from, to));
  const now = Date.now();
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  const todayRows = rows.filter((r) => new Date(r.createdAt).getTime() >= dayStart.getTime());
  const reqToday = todayRows.length;
  const successRate = rows.length ? (rows.filter((r) => r.status === "success").length * 100) / rows.length : 100;
  const latency = rows.length ? rows.map((r) => r.latencyMs).sort((a, b) => a - b) : [0];
  const p95 = latency[Math.min(latency.length - 1, Math.floor(latency.length * 0.95))] || 0;
  const costToday = todayRows.reduce((acc, r) => acc + r.costUsd, 0);
  const errorRate24h = rows.length ? Number((100 - successRate).toFixed(2)) : 0;

  return {
    kpis: {
      requests_today: reqToday,
      success_rate: Number(successRate.toFixed(2)),
      p95_latency_ms: p95,
      cost_today_usd: Number(costToday.toFixed(6)),
    },
    charts: {
      error_rate_24h: errorRate24h,
      cost_trend_7d: [],
    },
    quick_actions: ["Create API Key", "Create Policy", "Add Webhook"],
  };
}

function listApiKeys(tenantId) {
  return state.apiKeys
    .filter((k) => k.tenantId === tenantId)
    .map((k) => ({
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      scope: k.scope,
      created_by: k.createdBy,
      last_used: k.lastUsedAt,
      status: k.status,
      created_at: k.createdAt,
    }));
}

function listRoutingPolicies(tenantId) {
  return state.routingPolicies.filter((p) => p.tenantId === tenantId);
}

function listWebhooks(tenantId) {
  return state.webhooks.filter((w) => w.tenantId === tenantId);
}

function listUsage(tenantId, query) {
  const from = parseIsoOrNull(query.get("from"));
  const to = parseIsoOrNull(query.get("to"));
  const provider = query.get("provider");
  const model = query.get("model");
  const endpoint = query.get("endpoint");
  const status = query.get("status");

  let rows = state.usageRecords.filter((r) => r.tenantId === tenantId && withinRange(r.createdAt, from, to));
  if (provider) rows = rows.filter((r) => r.provider === provider);
  if (model) rows = rows.filter((r) => r.model === model);
  if (endpoint) rows = rows.filter((r) => r.endpoint === endpoint);
  if (status) rows = rows.filter((r) => r.status === status);
  rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return rows;
}

async function handleConsole(req, res, url) {
  const rid = requestId();
  const { pathname, searchParams } = url;

  if (req.method === "POST" && pathname === "/api/v1/auth/sign-up") {
    const body = await parseBody(req).catch((e) => ({ __error: e.message }));
    if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
    if (!body.email || !body.password) return consoleErr(res, rid, 400, "VALIDATION_ERROR", "Email and password are required");
    if (getUserByEmail(body.email)) return consoleErr(res, rid, 409, "EMAIL_ALREADY_EXISTS", "Email already exists");

    const userId = uid("usr");
    state.users[userId] = {
      id: userId,
      email: String(body.email).toLowerCase(),
      passwordHash: hashPassword(body.password),
      emailVerified: true,
      tenantId: null,
      role: "owner",
      createdAt: nowIso(),
    };
    const token = uid("sess");
    state.sessions[token] = { token, userId, tenantId: null, createdAt: nowIso() };
    return consoleOk(res, rid, {
      user: { id: userId, email: state.users[userId].email, email_verified: true },
      session_token: token,
      next_step: "create_tenant",
    }, 201);
  }

  if (req.method === "POST" && pathname === "/api/v1/auth/sign-in") {
    const body = await parseBody(req).catch((e) => ({ __error: e.message }));
    if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
    const user = getUserByEmail(body.email);
    if (!user || user.passwordHash !== hashPassword(body.password || "")) {
      return consoleErr(res, rid, 401, "AUTH_INVALID_CREDENTIALS", "Invalid email or password");
    }
    const token = uid("sess");
    state.sessions[token] = { token, userId: user.id, tenantId: user.tenantId, createdAt: nowIso() };
    return consoleOk(res, rid, { session_token: token, email_verified: user.emailVerified });
  }

  const auth = authConsole(req);
  if (!auth.ok) return consoleErr(res, rid, auth.status, auth.code, auth.message);

  if (req.method === "POST" && pathname === "/api/v1/tenants") {
    const body = await parseBody(req).catch((e) => ({ __error: e.message }));
    if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
    if (auth.user.tenantId) return consoleErr(res, rid, 409, "TENANT_EXISTS", "User already belongs to a tenant");
    const tenantId = uid("ten");
    const tenantObj = {
      id: tenantId,
      name: body.name || "New Tenant",
      timezone: body.timezone || "UTC",
      language: body.language || "en",
      monthlyBudgetUsd: Number(body.monthly_budget_usd || 0),
      usedUsd: 0,
      budgetEnforced: true,
      defaultStrategy: "balanced",
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.tenants[tenantId] = tenantObj;
    if (isPostgresMode()) {
      await serverStore.query(
        `insert into prototype_tenants
          (id, name, timezone, language, monthly_budget_usd, used_usd, budget_enforced, default_strategy, created_at, updated_at)
         values
          ($1,$2,$3,$4,$5,$6,$7,$8,now(),now())`,
        [
          tenantObj.id,
          tenantObj.name,
          tenantObj.timezone,
          tenantObj.language,
          tenantObj.monthlyBudgetUsd,
          tenantObj.usedUsd,
          tenantObj.budgetEnforced,
          tenantObj.defaultStrategy,
        ]
      );
    }
    auth.user.tenantId = tenantId;
    auth.session.tenantId = tenantId;
    state.members.push({
      id: uid("mem"),
      tenantId,
      email: auth.user.email,
      role: "owner",
      status: "active",
      invitedAt: nowIso(),
      joinedAt: nowIso(),
    });
    pushAuditLog(tenantId, auth.user.email, auth.user.role, "tenant.create", `tenant:${tenantId}`, "Created tenant");
    return consoleOk(res, rid, tenantObj, 201);
  }

  if (!auth.session.tenantId) {
    return consoleErr(res, rid, 403, "TENANT_REQUIRED", "Create or join a tenant first");
  }
  if (isPostgresMode()) {
    auth.tenant = await pgGetTenant(auth.session.tenantId);
  } else {
    auth.tenant = state.tenants[auth.session.tenantId];
  }
  if (!auth.tenant) return consoleErr(res, rid, 403, "TENANT_REQUIRED", "Create or join a tenant first");

  if (req.method === "GET" && pathname === "/api/v1/me") {
    return consoleOk(res, rid, {
      user: { id: auth.user.id, email: auth.user.email, role: auth.user.role, email_verified: auth.user.emailVerified },
      tenant: { id: auth.tenant.id, name: auth.tenant.name, timezone: auth.tenant.timezone, language: auth.tenant.language },
    });
  }

  if (req.method === "GET" && pathname === "/api/v1/overview") {
    const from = parseIsoOrNull(searchParams.get("from"));
    const to = parseIsoOrNull(searchParams.get("to"));
    if (isPostgresMode()) {
      const rows = await pgListUsage(auth.tenant.id, searchParams);
      const now = Date.now();
      const dayStart = new Date(now);
      dayStart.setUTCHours(0, 0, 0, 0);
      const todayRows = rows.filter((r) => new Date(r.createdAt).getTime() >= dayStart.getTime());
      const reqToday = todayRows.length;
      const successRate = rows.length ? (rows.filter((r) => r.status === "success").length * 100) / rows.length : 100;
      const latency = rows.length ? rows.map((r) => r.latencyMs).sort((a, b) => a - b) : [0];
      const p95 = latency[Math.min(latency.length - 1, Math.floor(latency.length * 0.95))] || 0;
      const costToday = todayRows.reduce((acc, r) => acc + r.costUsd, 0);
      return consoleOk(res, rid, {
        kpis: {
          requests_today: reqToday,
          success_rate: Number(successRate.toFixed(2)),
          p95_latency_ms: p95,
          cost_today_usd: Number(costToday.toFixed(6)),
        },
        charts: {
          error_rate_24h: rows.length ? Number((100 - successRate).toFixed(2)) : 0,
          cost_trend_7d: [],
        },
        quick_actions: ["Create API Key", "Create Policy", "Add Webhook"],
      });
    }
    return consoleOk(res, rid, computeOverview(auth.tenant.id, from, to));
  }

  if (req.method === "GET" && pathname === "/api/v1/api-keys") {
    const keys = isPostgresMode() ? await pgListApiKeys(auth.tenant.id) : listApiKeys(auth.tenant.id);
    return consoleOk(
      res,
      rid,
      keys.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        scope: k.scope,
        created_by: k.createdBy,
        last_used: k.lastUsedAt,
        status: k.status,
        created_at: k.createdAt,
      }))
    );
  }

  if (req.method === "POST" && pathname === "/api/v1/api-keys") {
    if (!roleAllowed(auth.user.role, ["owner", "admin", "developer"])) {
      return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
    }
    const body = await parseBody(req).catch((e) => ({ __error: e.message }));
    if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
    const key = `agk_${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}`;
    const prefix = key.slice(0, 8);
    const row = {
      id: uid("key"),
      key,
      prefix,
      tenantId: auth.tenant.id,
      name: body.name || "Runtime Key",
      scope: body.scope || "runtime",
      status: "active",
      createdBy: auth.user.email,
      lastUsedAt: null,
      createdAt: nowIso(),
      rotatedFrom: null,
      disabledAt: null,
    };
    if (isPostgresMode()) {
      await pgInsertApiKey(row);
    } else {
      state.apiKeys.push(row);
    }
    pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "api_key.create", `api_key:${row.id}`, `Created key ${row.name}`);
    return consoleOk(
      res,
      rid,
      {
        id: row.id,
        name: row.name,
        prefix: row.prefix,
        scope: row.scope,
        created_by: row.createdBy,
        status: row.status,
        plain_key: row.key,
        shown_once: true,
      },
      201
    );
  }

  {
    const mRotate = pathname.match(/^\/api\/v1\/api-keys\/([^/]+)\/rotate$/);
    if (req.method === "POST" && mRotate) {
      if (!roleAllowed(auth.user.role, ["owner", "admin", "developer"])) {
        return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
      }
      const id = mRotate[1];
      const target = isPostgresMode()
        ? await pgDisableApiKey(auth.tenant.id, id)
        : state.apiKeys.find((k) => k.id === id && k.tenantId === auth.tenant.id);
      if (!target) return consoleErr(res, rid, 404, "NOT_FOUND", "API key not found");
      if (!isPostgresMode()) {
        target.status = "disabled";
        target.disabledAt = nowIso();
      }
      const newKey = `agk_${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}`;
      const newRow = {
        ...target,
        id: uid("key"),
        key: newKey,
        prefix: newKey.slice(0, 8),
        status: "active",
        disabledAt: null,
        rotatedFrom: target.id,
        createdAt: nowIso(),
        lastUsedAt: null,
      };
      if (isPostgresMode()) {
        await pgInsertApiKey(newRow);
      } else {
        state.apiKeys.push(newRow);
      }
      pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "api_key.rotate", `api_key:${id}`, "Rotated key");
      return consoleOk(res, rid, { id: newRow.id, prefix: newRow.prefix, plain_key: newRow.key, shown_once: true });
    }
  }

  {
    const mDisable = pathname.match(/^\/api\/v1\/api-keys\/([^/]+)\/disable$/);
    if (req.method === "POST" && mDisable) {
      if (!roleAllowed(auth.user.role, ["owner", "admin", "developer"])) {
        return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
      }
      const id = mDisable[1];
      const target = isPostgresMode()
        ? await pgDisableApiKey(auth.tenant.id, id)
        : state.apiKeys.find((k) => k.id === id && k.tenantId === auth.tenant.id);
      if (!target) return consoleErr(res, rid, 404, "NOT_FOUND", "API key not found");
      if (!isPostgresMode()) {
        target.status = "disabled";
        target.disabledAt = nowIso();
      }
      pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "api_key.disable", `api_key:${id}`, "Disabled key");
      return consoleOk(res, rid, { id: target.id, status: target.status });
    }
  }

  {
    const mDelete = pathname.match(/^\/api\/v1\/api-keys\/([^/]+)$/);
    if (req.method === "DELETE" && mDelete) {
      if (!roleAllowed(auth.user.role, ["owner", "admin", "developer"])) {
        return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
      }
      const id = mDelete[1];
      if (isPostgresMode()) {
        const ok = await pgDeleteApiKey(auth.tenant.id, id);
        if (!ok) return consoleErr(res, rid, 404, "NOT_FOUND", "API key not found");
      } else {
        const idx = state.apiKeys.findIndex((k) => k.id === id && k.tenantId === auth.tenant.id);
        if (idx === -1) return consoleErr(res, rid, 404, "NOT_FOUND", "API key not found");
        state.apiKeys.splice(idx, 1);
      }
      pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "api_key.delete", `api_key:${id}`, "Deleted key");
      return consoleOk(res, rid, { id, deleted: true });
    }
  }

  if (req.method === "GET" && pathname === "/api/v1/routing/policies") {
    return consoleOk(res, rid, listRoutingPolicies(auth.tenant.id));
  }

  if (req.method === "POST" && pathname === "/api/v1/routing/policies") {
    if (!roleAllowed(auth.user.role, ["owner", "admin", "developer"])) {
      return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
    }
    const body = await parseBody(req).catch((e) => ({ __error: e.message }));
    if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
    if (!["cheapest", "fastest", "balanced"].includes(body.strategy)) {
      return consoleErr(res, rid, 400, "VALIDATION_ERROR", "Invalid strategy");
    }
    if (body.is_default) {
      state.routingPolicies.forEach((p) => {
        if (p.tenantId === auth.tenant.id) p.isDefault = false;
      });
    }
    const policy = {
      id: uid("pol"),
      tenantId: auth.tenant.id,
      name: body.name || "New Policy",
      strategy: body.strategy,
      allowModels: Array.isArray(body.allow_models) ? body.allow_models : [],
      denyModels: Array.isArray(body.deny_models) ? body.deny_models : [],
      maxCostUsd: body.max_cost ?? null,
      maxLatencyMs: body.max_latency ?? null,
      retryCount: Number(body.retry_count ?? 1),
      isDefault: Boolean(body.is_default),
      createdBy: auth.user.email,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.routingPolicies.push(policy);
    pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "policy.create", `policy:${policy.id}`, "Created routing policy");
    return consoleOk(res, rid, policy, 201);
  }

  {
    const mPatchPolicy = pathname.match(/^\/api\/v1\/routing\/policies\/([^/]+)$/);
    if (req.method === "PATCH" && mPatchPolicy) {
      if (!roleAllowed(auth.user.role, ["owner", "admin", "developer"])) {
        return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
      }
      const id = mPatchPolicy[1];
      const body = await parseBody(req).catch((e) => ({ __error: e.message }));
      if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
      const policy = state.routingPolicies.find((p) => p.id === id && p.tenantId === auth.tenant.id);
      if (!policy) return consoleErr(res, rid, 404, "NOT_FOUND", "Policy not found");
      if (body.strategy && !["cheapest", "fastest", "balanced"].includes(body.strategy)) {
        return consoleErr(res, rid, 400, "VALIDATION_ERROR", "Invalid strategy");
      }
      if (body.is_default) {
        state.routingPolicies.forEach((p) => {
          if (p.tenantId === auth.tenant.id) p.isDefault = false;
        });
      }
      policy.name = body.name ?? policy.name;
      policy.strategy = body.strategy ?? policy.strategy;
      policy.allowModels = Array.isArray(body.allow_models) ? body.allow_models : policy.allowModels;
      policy.denyModels = Array.isArray(body.deny_models) ? body.deny_models : policy.denyModels;
      policy.maxCostUsd = body.max_cost ?? policy.maxCostUsd;
      policy.maxLatencyMs = body.max_latency ?? policy.maxLatencyMs;
      policy.retryCount = body.retry_count ?? policy.retryCount;
      policy.isDefault = body.is_default ?? policy.isDefault;
      policy.updatedAt = nowIso();
      pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "policy.update", `policy:${id}`, "Updated routing policy");
      return consoleOk(res, rid, policy);
    }
    if (req.method === "DELETE" && mPatchPolicy) {
      if (!roleAllowed(auth.user.role, ["owner", "admin", "developer"])) {
        return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
      }
      const id = mPatchPolicy[1];
      const idx = state.routingPolicies.findIndex((p) => p.id === id && p.tenantId === auth.tenant.id);
      if (idx === -1) return consoleErr(res, rid, 404, "NOT_FOUND", "Policy not found");
      state.routingPolicies.splice(idx, 1);
      pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "policy.delete", `policy:${id}`, "Deleted routing policy");
      return consoleOk(res, rid, { id, deleted: true });
    }
  }

  if (req.method === "GET" && pathname === "/api/v1/providers/models") {
    return consoleOk(
      res,
      rid,
      state.providerModels.map((m) => ({
        provider: m.provider,
        model: m.model,
        health: m.health,
        success_rate_5m: m.successRate5m,
        p95_latency_ms: m.p95LatencyMs,
        price: { input_token_usd: m.inputPrice, output_token_usd: m.outputPrice },
      }))
    );
  }

  if (req.method === "GET" && pathname === "/api/v1/usage/summary") {
    const rows = isPostgresMode() ? await pgListUsage(auth.tenant.id, searchParams) : listUsage(auth.tenant.id, searchParams);
    const prompt = rows.reduce((acc, r) => acc + r.promptTokens, 0);
    const completion = rows.reduce((acc, r) => acc + r.completionTokens, 0);
    const total = rows.reduce((acc, r) => acc + r.totalTokens, 0);
    const cost = rows.reduce((acc, r) => acc + r.costUsd, 0);
    return consoleOk(res, rid, {
      prompt_tokens: prompt,
      completion_tokens: completion,
      total_tokens: total,
      total_cost_usd: Number(cost.toFixed(6)),
      retention_days: 180,
    });
  }

  if (req.method === "GET" && pathname === "/api/v1/usage/records") {
    const rows = isPostgresMode() ? await pgListUsage(auth.tenant.id, searchParams) : listUsage(auth.tenant.id, searchParams);
    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const pageSize = Math.max(1, Math.min(200, Number(searchParams.get("page_size") || 50)));
    const start = (page - 1) * pageSize;
    const slice = rows.slice(start, start + pageSize);
    return consoleOk(res, rid, {
      page,
      page_size: pageSize,
      total: rows.length,
      records: slice.map((r) => ({
        time: r.createdAt,
        request_id: r.requestId,
        trace_id: r.traceId,
        model: r.model,
        provider: r.provider,
        endpoint: r.endpoint,
        status: r.status,
        tokens: r.totalTokens,
        cost_usd: r.costUsd,
        latency_ms: r.latencyMs,
      })),
    });
  }

  if (req.method === "GET" && pathname === "/api/v1/usage/export.csv") {
    const rows = isPostgresMode() ? await pgListUsage(auth.tenant.id, searchParams) : listUsage(auth.tenant.id, searchParams);
    const header = "time,request_id,trace_id,provider,model,endpoint,status,tokens,cost_usd,latency_ms";
    const csv = [header]
      .concat(
        rows.map(
          (r) =>
            `${r.createdAt},${r.requestId},${r.traceId},${r.provider},${r.model},${r.endpoint},${r.status},${r.totalTokens},${r.costUsd},${r.latencyMs}`
        )
      )
      .join("\n");
    res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8" });
    return res.end(csv);
  }

  if (req.method === "GET" && pathname === "/api/v1/billing/overview") {
    const tenant = isPostgresMode() ? await pgGetTenant(auth.tenant.id) : auth.tenant;
    const used = tenant.usedUsd;
    const remaining = Math.max(0, tenant.monthlyBudgetUsd - used);
    return consoleOk(res, rid, {
      monthly_budget_usd: tenant.monthlyBudgetUsd,
      used_usd: Number(used.toFixed(6)),
      remaining_usd: Number(remaining.toFixed(6)),
      overrun_policy: "reject",
    });
  }

  if (req.method === "PATCH" && pathname === "/api/v1/billing/budget") {
    if (!roleAllowed(auth.user.role, ["owner", "admin", "billing"])) {
      return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
    }
    const body = await parseBody(req).catch((e) => ({ __error: e.message }));
    if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
    const amount = Number(body.monthly_budget_usd);
    if (!Number.isFinite(amount) || amount < 0) {
      return consoleErr(res, rid, 400, "VALIDATION_ERROR", "monthly_budget_usd must be >= 0");
    }
    if (isPostgresMode()) {
      await pgSetTenantBudget(auth.tenant.id, amount);
      auth.tenant = await pgGetTenant(auth.tenant.id);
    } else {
      auth.tenant.monthlyBudgetUsd = amount;
      auth.tenant.updatedAt = nowIso();
    }
    pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "billing.budget.update", `tenant:${auth.tenant.id}`, `Set budget to ${amount}`);
    return consoleOk(res, rid, { monthly_budget_usd: auth.tenant.monthlyBudgetUsd });
  }

  if (req.method === "GET" && pathname === "/api/v1/billing/invoices") {
    const year = Number(searchParams.get("year") || 0);
    const rows = isPostgresMode()
      ? await pgListInvoices(auth.tenant.id, year)
      : state.invoices.filter((i) => i.tenantId === auth.tenant.id && (!year || i.year === year));
    return consoleOk(res, rid, rows);
  }

  {
    const mInvoice = pathname.match(/^\/api\/v1\/billing\/invoices\/([^/]+)$/);
    if (req.method === "GET" && mInvoice) {
      const inv = isPostgresMode()
        ? await pgGetInvoice(auth.tenant.id, mInvoice[1])
        : state.invoices.find((i) => i.id === mInvoice[1] && i.tenantId === auth.tenant.id);
      if (!inv) return consoleErr(res, rid, 404, "NOT_FOUND", "Invoice not found");
      return consoleOk(res, rid, inv);
    }
    const mInvoiceDownload = pathname.match(/^\/api\/v1\/billing\/invoices\/([^/]+)\/download$/);
    if (req.method === "GET" && mInvoiceDownload) {
      const inv = isPostgresMode()
        ? await pgGetInvoice(auth.tenant.id, mInvoiceDownload[1])
        : state.invoices.find((i) => i.id === mInvoiceDownload[1] && i.tenantId === auth.tenant.id);
      if (!inv) return consoleErr(res, rid, 404, "NOT_FOUND", "Invoice not found");
      const text = `Invoice ${inv.id}\nTenant ${inv.tenantId}\nPeriod ${inv.year}-${String(inv.month).padStart(2, "0")}\nTotal USD ${inv.totalUsd}\n`;
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(text);
    }
  }

  if (req.method === "GET" && pathname === "/api/v1/billing/ledger") {
    const from = parseIsoOrNull(searchParams.get("from"));
    const to = parseIsoOrNull(searchParams.get("to"));
    const rows = isPostgresMode()
      ? await pgListLedger(auth.tenant.id, from ? from.toISOString() : null, to ? to.toISOString() : null)
      : state.ledgerEntries.filter((l) => l.tenantId === auth.tenant.id && withinRange(l.createdAt, from, to));
    return consoleOk(res, rid, rows);
  }

  if (req.method === "GET" && pathname === "/api/v1/alerts/webhooks") {
    return consoleOk(res, rid, listWebhooks(auth.tenant.id));
  }

  if (req.method === "POST" && pathname === "/api/v1/alerts/webhooks") {
    if (!roleAllowed(auth.user.role, ["owner", "admin"])) return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
    const body = await parseBody(req).catch((e) => ({ __error: e.message }));
    if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
    if (!body.webhook_url) return consoleErr(res, rid, 400, "VALIDATION_ERROR", "webhook_url is required");
    const webhook = {
      id: uid("whk"),
      tenantId: auth.tenant.id,
      webhook_url: body.webhook_url,
      signing_secret: body.signing_secret || uid("sec"),
      enabled: body.enabled ?? true,
      success_rate_below: body.success_rate_below ?? null,
      p95_latency_above_ms: body.p95_latency_above_ms ?? null,
      budget_reaches: body.budget_reaches ?? null,
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    state.webhooks.push(webhook);
    pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "webhook.create", `webhook:${webhook.id}`, "Created webhook");
    return consoleOk(res, rid, webhook, 201);
  }

  {
    const mWebhookTest = pathname.match(/^\/api\/v1\/alerts\/webhooks\/([^/]+)\/test$/);
    if (req.method === "POST" && mWebhookTest) {
      const target = state.webhooks.find((w) => w.id === mWebhookTest[1] && w.tenantId === auth.tenant.id);
      if (!target) return consoleErr(res, rid, 404, "NOT_FOUND", "Webhook not found");
      const evt = {
        id: uid("evt"),
        type: "budget.threshold",
        tenant_id: auth.tenant.id,
        timestamp: nowIso(),
        payload: {
          threshold: target.budget_reaches ?? 0.8,
          used_usd: auth.tenant.usedUsd,
          budget_usd: auth.tenant.monthlyBudgetUsd,
        },
      };
      return consoleOk(res, rid, { sent: true, event: evt });
    }
    const mWebhookPatch = pathname.match(/^\/api\/v1\/alerts\/webhooks\/([^/]+)$/);
    if (req.method === "PATCH" && mWebhookPatch) {
      if (!roleAllowed(auth.user.role, ["owner", "admin"])) return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
      const body = await parseBody(req).catch((e) => ({ __error: e.message }));
      if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
      const target = state.webhooks.find((w) => w.id === mWebhookPatch[1] && w.tenantId === auth.tenant.id);
      if (!target) return consoleErr(res, rid, 404, "NOT_FOUND", "Webhook not found");
      target.webhook_url = body.webhook_url ?? target.webhook_url;
      target.signing_secret = body.signing_secret ?? target.signing_secret;
      target.enabled = body.enabled ?? target.enabled;
      target.success_rate_below = body.success_rate_below ?? target.success_rate_below;
      target.p95_latency_above_ms = body.p95_latency_above_ms ?? target.p95_latency_above_ms;
      target.budget_reaches = body.budget_reaches ?? target.budget_reaches;
      target.updated_at = nowIso();
      pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "webhook.update", `webhook:${target.id}`, "Updated webhook");
      return consoleOk(res, rid, target);
    }
    if (req.method === "DELETE" && mWebhookPatch) {
      if (!roleAllowed(auth.user.role, ["owner", "admin"])) return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
      const idx = state.webhooks.findIndex((w) => w.id === mWebhookPatch[1] && w.tenantId === auth.tenant.id);
      if (idx === -1) return consoleErr(res, rid, 404, "NOT_FOUND", "Webhook not found");
      const deleted = state.webhooks[idx].id;
      state.webhooks.splice(idx, 1);
      pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "webhook.delete", `webhook:${deleted}`, "Deleted webhook");
      return consoleOk(res, rid, { id: deleted, deleted: true });
    }
  }

  if (req.method === "GET" && pathname === "/api/v1/audit-logs") {
    const actor = searchParams.get("actor");
    const action = searchParams.get("action");
    const from = parseIsoOrNull(searchParams.get("from"));
    const to = parseIsoOrNull(searchParams.get("to"));
    let rows = state.auditLogs.filter((a) => a.tenantId === auth.tenant.id && withinRange(a.createdAt, from, to));
    if (actor) rows = rows.filter((a) => a.actor === actor);
    if (action) rows = rows.filter((a) => a.action === action);
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return consoleOk(res, rid, rows);
  }

  if (req.method === "GET" && pathname === "/api/v1/settings/tenant") {
    return consoleOk(res, rid, {
      tenant_name: auth.tenant.name,
      timezone: auth.tenant.timezone,
      language: auth.tenant.language,
    });
  }

  if (req.method === "PATCH" && pathname === "/api/v1/settings/tenant") {
    if (!roleAllowed(auth.user.role, ["owner", "admin"])) return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
    const body = await parseBody(req).catch((e) => ({ __error: e.message }));
    if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
    auth.tenant.name = body.tenant_name ?? auth.tenant.name;
    auth.tenant.timezone = body.timezone ?? auth.tenant.timezone;
    auth.tenant.language = body.language ?? auth.tenant.language;
    auth.tenant.updatedAt = nowIso();
    pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "settings.tenant.update", `tenant:${auth.tenant.id}`, "Updated tenant settings");
    return consoleOk(res, rid, { tenant_name: auth.tenant.name, timezone: auth.tenant.timezone, language: auth.tenant.language });
  }

  if (req.method === "GET" && pathname === "/api/v1/settings/members") {
    return consoleOk(res, rid, state.members.filter((m) => m.tenantId === auth.tenant.id));
  }

  if (req.method === "POST" && pathname === "/api/v1/settings/members/invite") {
    if (!roleAllowed(auth.user.role, ["owner", "admin"])) return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
    const body = await parseBody(req).catch((e) => ({ __error: e.message }));
    if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
    if (!body.email || !body.role) return consoleErr(res, rid, 400, "VALIDATION_ERROR", "email and role are required");
    if (!["owner", "admin", "developer", "billing"].includes(body.role)) return consoleErr(res, rid, 400, "VALIDATION_ERROR", "Invalid role");
    const member = {
      id: uid("mem"),
      tenantId: auth.tenant.id,
      email: body.email,
      role: body.role,
      status: "invited",
      invitedAt: nowIso(),
      joinedAt: null,
    };
    state.members.push(member);
    pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "member.invite", `member:${member.id}`, `Invited ${member.email}`);
    return consoleOk(res, rid, member, 201);
  }

  {
    const mRole = pathname.match(/^\/api\/v1\/settings\/members\/([^/]+)\/role$/);
    if (req.method === "PATCH" && mRole) {
      if (!roleAllowed(auth.user.role, ["owner", "admin"])) return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
      const body = await parseBody(req).catch((e) => ({ __error: e.message }));
      if (body.__error) return consoleErr(res, rid, 400, "INVALID_JSON", body.__error);
      if (!["owner", "admin", "developer", "billing"].includes(body.role)) return consoleErr(res, rid, 400, "VALIDATION_ERROR", "Invalid role");
      const member = state.members.find((m) => m.id === mRole[1] && m.tenantId === auth.tenant.id);
      if (!member) return consoleErr(res, rid, 404, "NOT_FOUND", "Member not found");
      member.role = body.role;
      pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "member.role.update", `member:${member.id}`, `Role => ${member.role}`);
      return consoleOk(res, rid, member);
    }
    const mDeleteMember = pathname.match(/^\/api\/v1\/settings\/members\/([^/]+)$/);
    if (req.method === "DELETE" && mDeleteMember) {
      if (!roleAllowed(auth.user.role, ["owner", "admin"])) return consoleErr(res, rid, 403, "FORBIDDEN", "Insufficient role");
      const idx = state.members.findIndex((m) => m.id === mDeleteMember[1] && m.tenantId === auth.tenant.id);
      if (idx === -1) return consoleErr(res, rid, 404, "NOT_FOUND", "Member not found");
      const id = state.members[idx].id;
      state.members.splice(idx, 1);
      pushAuditLog(auth.tenant.id, auth.user.email, auth.user.role, "member.remove", `member:${id}`, "Removed member");
      return consoleOk(res, rid, { id, deleted: true });
    }
  }

  return consoleErr(res, rid, 404, "NOT_FOUND", "Route not found");
}

function handleHealth(res) {
  sendJson(res, 200, { status: "ok", service: "agentgrid-gateway-prototype", timestamp: nowIso() });
}

async function handleDebugState(req, res) {
  const runtimeAuth = await authRuntime(req);
  if (!runtimeAuth.ok) return sendJson(res, runtimeAuth.status, { error: runtimeAuth.code, message: runtimeAuth.message });
  let usageCount = 0;
  let ledgerCount = 0;
  if (isPostgresMode()) {
    const usageRes = await serverStore.query("select count(*)::int as c from prototype_usage_records where tenant_id = $1", [
      runtimeAuth.tenant.id,
    ]);
    const ledgerRes = await serverStore.query(
      "select count(*)::int as c from prototype_billing_ledger_entries where tenant_id = $1",
      [runtimeAuth.tenant.id]
    );
    usageCount = usageRes.rows[0].c;
    ledgerCount = ledgerRes.rows[0].c;
  } else {
    usageCount = state.usageRecords.filter((r) => r.tenantId === runtimeAuth.tenant.id).length;
    ledgerCount = state.ledgerEntries.filter((l) => l.tenantId === runtimeAuth.tenant.id).length;
  }
  sendJson(res, 200, {
    tenant_id: runtimeAuth.tenant.id,
    monthly_budget_usd: runtimeAuth.tenant.monthlyBudgetUsd,
    used_usd: runtimeAuth.tenant.usedUsd,
    remaining_usd: Number((runtimeAuth.tenant.monthlyBudgetUsd - runtimeAuth.tenant.usedUsd).toFixed(6)),
    usage_records: usageCount,
    ledger_entries: ledgerCount,
    storage_mode: serverStore ? serverStore.mode : "memory",
  });
}

let serverStore = null;
let persistQueue = Promise.resolve();

function isMutatingRequest(req) {
  return req.method === "POST" || req.method === "PATCH" || req.method === "DELETE";
}

function queuePersist() {
  if (!serverStore || serverStore.mode !== "postgres") return Promise.resolve();
  persistQueue = persistQueue
    .then(() => serverStore.save(state))
    .catch((e) => {
      process.stderr.write(`persist error: ${e.message}\n`);
    });
  return persistQueue;
}

const server = http.createServer(async (req, res) => {
  let needsPersist = false;
  try {
    const url = new URL(req.url, "http://localhost");

    if (req.method === "GET" && url.pathname === "/healthz") return handleHealth(res);
    if (req.method === "GET" && url.pathname === "/debug/state") return handleDebugState(req, res);
    if ((req.method === "GET" || req.method === "HEAD") && url.pathname.startsWith("/assets/")) {
      const assetPath = path.resolve(WEB_ROOT, `.${url.pathname.replace("/assets/", "/")}`);
      if (!isPathInside(WEB_ROOT, assetPath)) return sendText(res, 403, "Forbidden");
      if (sendStaticFile(res, assetPath, req.method)) return;
      return sendText(res, 404, "Asset not found");
    }
    if (req.method === "POST" && (url.pathname === "/v1/chat/completions" || url.pathname === "/v1/embeddings")) {
      needsPersist = true;
      return handleRuntime(req, res, url);
    }
    if (url.pathname.startsWith("/api/v1/")) {
      needsPersist = isMutatingRequest(req);
      return handleConsole(req, res, url);
    }
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      [
        "/",
        "/product",
        "/pricing",
        "/docs",
        "/status",
        "/sign-in",
        "/sign-up",
        "/console",
        "/console/keys",
        "/console/policies",
        "/console/alerts",
      ].includes(url.pathname)
    ) {
      const indexPath = path.resolve(WEB_ROOT, "index.html");
      if (sendStaticFile(res, indexPath, req.method)) return;
      return sendText(res, 500, "Website is not available");
    }

    sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Route not found", details: {} } });
  } catch (e) {
    sendJson(res, 500, { error: { code: "INTERNAL_ERROR", message: e.message, details: {} } });
  } finally {
    if (needsPersist) await queuePersist();
  }
});

async function start() {
  serverStore = await createStore(seedState);
  state = await serverStore.load();
  if (isPostgresMode()) {
    await pgEnsureDemoRows();
  }
  server.listen(PORT, () => {
    process.stdout.write(`agentgrid-gateway prototype listening on :${PORT}\n`);
    process.stdout.write(`Storage mode: ${serverStore.mode}\n`);
    process.stdout.write("Demo runtime key: agk_demo_123456\n");
    process.stdout.write("Demo console session token: sess_demo_123456\n");
  });
}

start().catch((e) => {
  process.stderr.write(`startup error: ${e.message}\n`);
  process.exit(1);
});
