create table if not exists prototype_state (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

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
);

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
);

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
);

create table if not exists prototype_billing_ledger_entries (
  id text primary key,
  tenant_id text not null references prototype_tenants(id) on delete cascade,
  usage_record_id text references prototype_usage_records(id) on delete set null,
  entry_type text not null,
  amount_usd numeric(12,6) not null,
  currency text not null default 'USD',
  reference text,
  created_at timestamptz not null default now()
);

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
);
