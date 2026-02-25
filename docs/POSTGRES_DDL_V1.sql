-- AgentGrid PostgreSQL DDL v1
-- Last updated: 2026-02-25

create extension if not exists "pgcrypto";

create table if not exists tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'UTC',
  language text not null default 'en',
  monthly_budget_usd numeric(12,4) not null default 0,
  budget_enforced boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists tenant_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  email text not null,
  role text not null check (role in ('owner', 'admin', 'developer', 'billing')),
  invited_at timestamptz,
  joined_at timestamptz,
  status text not null default 'active' check (status in ('invited', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  unique (tenant_id, email)
);

create table if not exists api_keys (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  key_prefix text not null,
  key_hash text not null,
  scope text not null default 'runtime',
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_by text not null,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  rotated_from uuid references api_keys(id),
  disabled_at timestamptz
);
create unique index if not exists idx_api_keys_key_prefix on api_keys(key_prefix);
create index if not exists idx_api_keys_tenant_id on api_keys(tenant_id);

create table if not exists routing_policies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  strategy text not null check (strategy in ('cheapest', 'fastest', 'balanced')),
  allow_models text[] not null default '{}',
  deny_models text[] not null default '{}',
  max_cost_usd numeric(12,6),
  max_latency_ms integer,
  retry_count integer not null default 1,
  is_default boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_routing_policies_tenant_id on routing_policies(tenant_id);
create unique index if not exists idx_routing_policy_default_per_tenant
  on routing_policies(tenant_id) where is_default = true;

create table if not exists provider_models (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  model text not null,
  input_token_price_usd numeric(12,8) not null,
  output_token_price_usd numeric(12,8) not null,
  health text not null default 'healthy' check (health in ('healthy', 'degraded', 'circuit_open')),
  success_rate_5m numeric(5,2) not null default 100,
  p95_latency_ms integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (provider, model)
);

create table if not exists usage_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  request_id text not null,
  trace_id text not null,
  endpoint text not null,
  provider text not null,
  model text not null,
  status text not null,
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  total_tokens integer not null default 0,
  cost_usd numeric(12,6) not null default 0,
  latency_ms integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (tenant_id, request_id)
);
create index if not exists idx_usage_records_tenant_time on usage_records(tenant_id, created_at desc);
create index if not exists idx_usage_records_trace_id on usage_records(trace_id);

create table if not exists billing_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  usage_record_id uuid references usage_records(id),
  entry_type text not null check (entry_type in ('usage_debit', 'credit_topup', 'adjustment')),
  amount_usd numeric(12,6) not null,
  currency text not null default 'USD',
  reference text,
  created_at timestamptz not null default now()
);
create index if not exists idx_billing_ledger_tenant_time on billing_ledger_entries(tenant_id, created_at desc);

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  year smallint not null,
  month smallint not null check (month >= 1 and month <= 12),
  usage_cost_usd numeric(12,6) not null default 0,
  adjustments_usd numeric(12,6) not null default 0,
  total_usd numeric(12,6) not null default 0,
  status text not null default 'draft' check (status in ('draft', 'open', 'paid', 'void')),
  generated_at timestamptz,
  due_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, year, month)
);

create table if not exists alert_webhooks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  webhook_url text not null,
  signing_secret text not null,
  enabled boolean not null default true,
  success_rate_below numeric(5,2),
  p95_latency_above_ms integer,
  budget_reaches numeric(5,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  actor text not null,
  role text not null,
  action text not null,
  resource text not null,
  change_summary text not null,
  ip inet,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_tenant_time on audit_logs(tenant_id, created_at desc);
create index if not exists idx_audit_logs_actor on audit_logs(actor);

-- Monthly usage view for billing and dashboard rollups.
create or replace view v_monthly_usage as
select
  tenant_id,
  date_trunc('month', created_at) as month_bucket,
  sum(prompt_tokens) as prompt_tokens,
  sum(completion_tokens) as completion_tokens,
  sum(total_tokens) as total_tokens,
  sum(cost_usd) as total_cost_usd
from usage_records
group by tenant_id, date_trunc('month', created_at);
