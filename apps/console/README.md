# agentgrid-console

Admin and tenant management console.

Scope (v1):
- API key and tenant settings
- Budget/quota/rate-limit policy management
- Usage, cost, and latency dashboards

## Prototype UI

The prototype website and console UI are served by gateway:

1. Start gateway:

```bash
node apps/gateway/prototype/server.js
```

2. Open:

- Public website: `http://localhost:8080/`
- Console overview: `http://localhost:8080/console`
