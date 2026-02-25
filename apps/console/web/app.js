const APP = document.getElementById("app");
const CONSOLE_TOKEN = "sess_demo_123456";

function esc(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function pageHome() {
  return `
    <section class="panel hero">
      <div>
        <span class="pill">Unified LLM Infrastructure</span>
        <h1 class="title">Unified LLM Infrastructure for AI Agents</h1>
        <p class="subtitle">Route, meter, and bill across providers with one API.</p>
        <p class="subtitle">一套 API 接入多模型，自動路由、計量與結算。</p>
        <div class="row">
          <a class="btn" href="/sign-up">Start Free / 免費開始</a>
          <a class="btn secondary" href="/docs">View Docs / 查看文檔</a>
        </div>
      </div>
      <div class="panel">
        <h3>Why AgentGrid</h3>
        <p class="muted">OpenAI-compatible runtime, routing strategies, budget controls, and billing traceability.</p>
        <div class="cards">
          <div class="card"><h4>Strategies</h4><p>3</p></div>
          <div class="card"><h4>Roles</h4><p>4</p></div>
          <div class="card"><h4>Retention</h4><p>180d</p></div>
          <div class="card"><h4>Latency Target</h4><p>&lt;120ms</p></div>
        </div>
      </div>
    </section>
  `;
}

function pageSimple(title, body) {
  return `<section class="panel"><h2>${esc(title)}</h2><p class="muted">${esc(body)}</p></section>`;
}

function pagePricing() {
  return `
    <section class="panel">
      <h2>Pricing</h2>
      <table class="table">
        <thead><tr><th>Plan</th><th>Price</th><th>Included Tokens</th><th>Retention</th></tr></thead>
        <tbody>
          <tr><td>Free / 免費</td><td>$0</td><td>100K</td><td>30 days</td></tr>
          <tr><td>Pro / 專業版</td><td>$99</td><td>10M</td><td>180 days</td></tr>
          <tr><td>Enterprise / 企業版</td><td>Contact</td><td>Custom</td><td>Custom</td></tr>
        </tbody>
      </table>
      <div class="row">
        <a class="btn" href="/sign-up">Start Free</a>
        <a class="btn secondary" href="/product">Compare Plans</a>
      </div>
    </section>
  `;
}

async function pageConsole() {
  const me = await fetch("/api/v1/me", { headers: { authorization: `Bearer ${CONSOLE_TOKEN}` } }).then((r) => r.json());
  const overview = await fetch("/api/v1/overview", { headers: { authorization: `Bearer ${CONSOLE_TOKEN}` } }).then((r) => r.json());
  const billing = await fetch("/api/v1/billing/overview", { headers: { authorization: `Bearer ${CONSOLE_TOKEN}` } }).then((r) => r.json());

  const k = overview.data.kpis;
  const b = billing.data;
  return `
    <section class="panel">
      <h2>Console Overview</h2>
      <p class="muted">Tenant: ${esc(me.data.tenant.name)} (${esc(me.data.user.role)})</p>
      <div class="kpis">
        <div class="kpi"><h4>Requests Today</h4><p>${k.requests_today}</p></div>
        <div class="kpi"><h4>Success Rate</h4><p>${k.success_rate}%</p></div>
        <div class="kpi"><h4>P95 Latency</h4><p>${k.p95_latency_ms}ms</p></div>
        <div class="kpi"><h4>Cost Today</h4><p>$${k.cost_today_usd}</p></div>
      </div>
      <div class="split">
        <div class="panel">
          <h3>Budget</h3>
          <p class="muted">Monthly: $${b.monthly_budget_usd}</p>
          <p class="muted">Used: $${b.used_usd}</p>
          <p class="muted">Remaining: $${b.remaining_usd}</p>
        </div>
        <div class="panel">
          <h3>Quick Actions</h3>
          <div class="row">
            <a class="btn" href="/console/keys">Create API Key</a>
            <a class="btn secondary" href="/console/policies">Create Policy</a>
            <a class="btn secondary" href="/console/alerts">Add Webhook</a>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function render() {
  const p = location.pathname;
  if (p === "/") return (APP.innerHTML = pageHome());
  if (p === "/product") return (APP.innerHTML = pageSimple("Product", "Routing, metering, billing, and auditability for AI agents."));
  if (p === "/pricing") return (APP.innerHTML = pagePricing());
  if (p === "/docs") return (APP.innerHTML = pageSimple("Docs", "Developer spec and API mapping are available in /docs within this repository."));
  if (p === "/status") return (APP.innerHTML = pageSimple("Status", "Prototype status is healthy when /healthz returns ok."));
  if (p === "/sign-in") return (APP.innerHTML = pageSimple("Sign In", "Use demo token in prototype: sess_demo_123456"));
  if (p === "/sign-up") return (APP.innerHTML = pageSimple("Sign Up", "Self-serve sign-up is available via /api/v1/auth/sign-up."));
  if (p.startsWith("/console")) {
    APP.innerHTML = `<section class="panel"><p class="muted">Loading console...</p></section>`;
    try {
      APP.innerHTML = await pageConsole();
    } catch (e) {
      APP.innerHTML = pageSimple("Console Error", e.message || "Failed to load console data");
    }
    return;
  }
  APP.innerHTML = pageSimple("Not Found", "The page you requested does not exist.");
}

render();
