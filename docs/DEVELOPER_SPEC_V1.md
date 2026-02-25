# AgentGrid Developer Spec v1

Last updated: 2026-02-25
Version: v1
Audience: Product, Design, Frontend, Backend, QA

## 1. Scope and Decisions

This document captures the confirmed v1 scope for AgentGrid website and console.

- Product shape: Public Website + Authenticated Console
- Alert channel: Webhook
- Pricing: Public pricing page
- Registration: Open self-serve signup
- RBAC: 4 roles (Owner, Admin, Developer, Billing)
- Budget overrun behavior: Reject requests
- Usage retention: 180 days
- Language: Bilingual (EN/中文)

## 2. Information Architecture (IA)

### 2.1 Public Website

1. Home
2. Product
3. Pricing
4. Docs
5. Status
6. Sign In / Sign Up

### 2.2 Console (Authenticated)

1. Overview
2. API Keys
3. Routing Policies
4. Models & Providers
5. Usage
6. Billing
7. Alerts (Webhook)
8. Audit Logs
9. Settings

## 3. Page-Level Wireframe Fields (EN/中文)

## 3.1 Global Navigation

1. Overview / 概覽
2. API Keys / 密鑰管理
3. Routing Policies / 路由策略
4. Models & Providers / 模型與供應商
5. Usage / 用量分析
6. Billing / 計費與賬單
7. Alerts / 告警通知
8. Audit Logs / 審計日誌
9. Settings / 設置

### 3.2 Home (Public)

- Hero Title: `Unified LLM Infrastructure for AI Agents` / `面向 AI Agents 的統一大模型基礎設施`
- Hero Subtitle: `Route, meter, and bill across providers with one API.` / `一套 API 接入多模型，自動路由、計量與結算。`
- Primary CTA: `Start Free / 免費開始`, `View Docs / 查看文檔`
- Secondary CTA: `View Pricing / 查看價格`, `Book Demo / 預約演示`

### 3.3 Pricing (Public)

- Plans: `Free / 免費`, `Pro / 專業版`, `Enterprise / 企業版`
- Fields: `Price`, `Included Tokens`, `Overage Rate`, `Rate Limits`, `Retention`
- CTAs: `Start Free`, `Upgrade`, `Contact Sales`

### 3.4 Auth

- Sign Up fields: `Work Email`, `Password`
- Sign In fields: `Email`, `Password`
- Flows: Email verification required before full access

### 3.5 Overview

- KPI Cards: `Requests Today`, `Success Rate`, `P95 Latency`, `Cost Today`
- Charts: `Error Rate (24h)`, `Cost Trend (7d)`
- Quick actions: `Create API Key`, `Create Policy`, `Add Webhook`

### 3.6 API Keys

- Columns: `Name`, `Prefix`, `Scope`, `Created By`, `Last Used`, `Status`
- Actions: `Create`, `Rotate`, `Disable`, `Delete`
- Rule: Plain key is shown once only

### 3.7 Routing Policies

- Fields: `Policy Name`, `Strategy`, `Allow Models`, `Deny Models`, `Max Cost`, `Max Latency`, `Retry Count`
- Strategy options: `cheapest`, `fastest`, `balanced`
- Actions: `Save`, `Set as Default`, `Discard`

### 3.8 Models & Providers

- Columns: `Provider`, `Model`, `Health`, `5m Success Rate`, `P95 Latency`, `Price`
- Status tags: `Healthy`, `Degraded`, `Circuit Open`

### 3.9 Usage

- Filters: `Date Range`, `Provider`, `Model`, `Endpoint`, `Status`
- Summaries: `Prompt Tokens`, `Completion Tokens`, `Total Tokens`, `Total Cost`
- Table: `Time`, `Request ID`, `Trace ID`, `Model`, `Tokens`, `Cost`, `Latency`
- Action: `Export CSV`
- Retention: 180 days

### 3.10 Billing

- Budget panel: `Monthly Budget`, `Used`, `Remaining`, `Set Budget`
- Invoices table: `Month`, `Usage Cost`, `Adjustments`, `Total`, `Status`, `Download`
- Ledger table: `Time`, `Type`, `Amount`, `Reference`
- Overrun policy: Reject new runtime requests after budget limit reached

### 3.11 Alerts (Webhook)

- Config: `Webhook URL`, `Signing Secret`, `Enabled`
- Rules: `Success Rate Below`, `P95 Latency Above`, `Budget Reaches`
- Actions: `Save`, `Send Test Event`

### 3.12 Audit Logs

- Filters: `Member`, `Action`, `Date Range`
- Columns: `Time`, `Actor`, `Role`, `Action`, `Resource`, `Change Summary`, `IP`
- Action: `Export CSV`

### 3.13 Settings

- Tenant Profile: `Tenant Name`, `Timezone`, `Language`
- Members: `Invite Member`, `Role`, `Resend Invite`, `Remove`
- Roles: `Owner`, `Admin`, `Developer`, `Billing`

## 4. RBAC Matrix

- Owner: Full permissions including billing, members, webhook, tenant settings
- Admin: Most operational permissions except sensitive billing ownership actions
- Developer: Read usage and ops data, manage dev-facing keys/policies, no billing management
- Billing: Billing and invoice management, read usage, no API key/policy mutations

## 5. Core User Flows

### 5.1 New User Onboarding

1. Visit Home/Pricing
2. Sign up and verify email
3. Create tenant
4. Enter console onboarding
5. Create API key
6. Send first `/v1/chat/completions`
7. Verify metrics in Overview

### 5.2 API Key Lifecycle

1. Create key (plaintext visible once)
2. Use key in runtime
3. Rotate key when needed
4. Disable or delete key

### 5.3 Policy Publish Flow

1. Create/edit policy
2. Configure strategy and constraints
3. Save and validate
4. Publish as default/scoped
5. Write audit log

### 5.4 Runtime Metering/Billing Loop

1. Gateway authenticates runtime key
2. Budget check
3. Router selects model/provider
4. Upstream request execution
5. Metering writes token usage
6. Billing writes ledger entry
7. Overview/Usage/Billing reflects latest state

## 6. API Contract (v1)

## 6.1 Global

- Console base: `/api/v1`
- Runtime base: `/v1`
- Console auth: `Authorization: Bearer <session_jwt>`
- Runtime auth: `Authorization: Bearer <agent_api_key>`

### Standard Console response envelope

```json
{
  "data": {},
  "error": null,
  "request_id": "req_123",
  "timestamp": "2026-02-25T12:00:00Z"
}
```

### Standard error envelope

```json
{
  "data": null,
  "error": {
    "code": "BUDGET_EXCEEDED",
    "message": "Monthly budget exceeded",
    "details": {}
  },
  "request_id": "req_123",
  "timestamp": "2026-02-25T12:00:00Z"
}
```

### 6.2 Auth and Tenant

- `POST /api/v1/auth/sign-up`
- `POST /api/v1/auth/sign-in`
- `POST /api/v1/tenants`
- `GET /api/v1/me`

### 6.3 Overview

- `GET /api/v1/overview?from=<iso>&to=<iso>`

### 6.4 API Keys

- `GET /api/v1/api-keys`
- `POST /api/v1/api-keys`
- `POST /api/v1/api-keys/{id}/rotate`
- `POST /api/v1/api-keys/{id}/disable`
- `DELETE /api/v1/api-keys/{id}`

### 6.5 Routing Policies

- `GET /api/v1/routing/policies`
- `POST /api/v1/routing/policies`
- `PATCH /api/v1/routing/policies/{id}`
- `DELETE /api/v1/routing/policies/{id}`

### 6.6 Models & Providers

- `GET /api/v1/providers/models`

### 6.7 Usage

- `GET /api/v1/usage/summary?from=<date>&to=<date>&provider=<p>&model=<m>`
- `GET /api/v1/usage/records?...&page=1&page_size=50`
- `GET /api/v1/usage/export.csv?from=<date>&to=<date>`

### 6.8 Billing

- `GET /api/v1/billing/overview`
- `PATCH /api/v1/billing/budget`
- `GET /api/v1/billing/invoices?year=<yyyy>`
- `GET /api/v1/billing/invoices/{id}`
- `GET /api/v1/billing/invoices/{id}/download`
- `GET /api/v1/billing/ledger?from=<iso>&to=<iso>`

### 6.9 Alerts (Webhook)

- `GET /api/v1/alerts/webhooks`
- `POST /api/v1/alerts/webhooks`
- `POST /api/v1/alerts/webhooks/{id}/test`
- `PATCH /api/v1/alerts/webhooks/{id}`
- `DELETE /api/v1/alerts/webhooks/{id}`

Webhook event payload example:

```json
{
  "id": "evt_1",
  "type": "budget.threshold",
  "tenant_id": "ten_1",
  "timestamp": "2026-02-25T12:00:00Z",
  "payload": {
    "threshold": 0.8,
    "used_usd": 800,
    "budget_usd": 1000
  }
}
```

### 6.10 Audit Logs

- `GET /api/v1/audit-logs?actor=<id>&action=<name>&from=<iso>&to=<iso>`

### 6.11 Settings and Members

- `GET /api/v1/settings/tenant`
- `PATCH /api/v1/settings/tenant`
- `GET /api/v1/settings/members`
- `POST /api/v1/settings/members/invite`
- `PATCH /api/v1/settings/members/{id}/role`
- `DELETE /api/v1/settings/members/{id}`

### 6.12 Runtime API (OpenAI-compatible)

- `POST /v1/chat/completions`
- `POST /v1/embeddings`

Runtime extension fields (optional):

```json
{
  "routing": { "strategy": "balanced" },
  "metadata": { "tenant_request_tag": "order-agent" }
}
```

Runtime response includes extra `meta`:

```json
{
  "meta": {
    "provider": "openai",
    "selected_model": "gpt-4.1-mini",
    "cost_usd": 0.0021,
    "trace_id": "trc_1"
  }
}
```

## 7. Budget Enforcement and Error Codes

When monthly budget is exceeded, runtime requests must be rejected.

Recommended response:
- HTTP status: `402 Payment Required`
- Error code: `BUDGET_EXCEEDED`

Other suggested runtime error codes:
- `AUTH_INVALID_KEY`
- `RATE_LIMIT_EXCEEDED`
- `ROUTING_NO_CANDIDATE`
- `UPSTREAM_TIMEOUT`
- `UPSTREAM_EXHAUSTED`

## 8. Non-Functional Requirements (v1)

- Availability target: 99.9%
- Router decision overhead: P95 < 50ms
- Platform-added latency overhead: P95 < 120ms (excluding model generation)
- Metering accuracy target: < 0.5% deviation
- Full traceability via `trace_id`

## 9. Delivery Slices

1. Slice A: Auth + Onboarding + API Keys + Overview
2. Slice B: Routing Policies + Models & Providers + Audit Logs
3. Slice C: Usage + Billing + Budget Rejection
4. Slice D: Alerts(Webhook) + i18n polish + release hardening

## 10. Out of Scope (v1)

- Image/audio specialized console
- Advanced approval workflows
- Multi-region data residency controls
- Automated prompt A/B optimization

