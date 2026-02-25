# OpenAI-Compatible Field Mapping (v1)

Last updated: 2026-02-25

## Runtime Request Mapping

Endpoint: `POST /v1/chat/completions`

| OpenAI field | AgentGrid behavior |
| --- | --- |
| `model` | Treated as requested model hint. Router may override based on policy and health. |
| `messages` | Passed through to selected provider adapter. |
| `temperature`, `top_p`, `max_tokens`, `stop`, `stream` | Passed through when target provider supports them. |
| `user` | Optional passthrough metadata. |
| `routing.strategy` (extension) | Optional, overrides default routing strategy (`cheapest`, `fastest`, `balanced`). |
| `metadata.tenant_request_tag` (extension) | Optional tag stored in usage record metadata. |

Endpoint: `POST /v1/embeddings`

| OpenAI field | AgentGrid behavior |
| --- | --- |
| `model` | Requested embedding model hint. |
| `input` | Passed through to provider adapter. |
| `encoding_format`, `dimensions`, `user` | Passed through if provider supports. |
| `routing.strategy` (extension) | Optional route strategy override. |
| `metadata.tenant_request_tag` (extension) | Optional usage metadata tag. |

## Runtime Response Mapping

OpenAI-compatible response body is preserved and AgentGrid adds `meta`:

| Field | Description |
| --- | --- |
| `meta.provider` | Selected upstream provider key. |
| `meta.selected_model` | Actual model selected by router. |
| `meta.cost_usd` | Estimated/settled request cost in USD. |
| `meta.trace_id` | Request trace identifier for observability and audit. |

## Runtime Error Mapping

| Scenario | HTTP | `error.code` |
| --- | --- | --- |
| Invalid API key | 401 | `AUTH_INVALID_KEY` |
| Monthly budget exceeded | 402 | `BUDGET_EXCEEDED` |
| No candidate after policy filter | 400 | `ROUTING_NO_CANDIDATE` |
| Upstream timeout | 504 | `UPSTREAM_TIMEOUT` |
| All upstream attempts failed | 502 | `UPSTREAM_EXHAUSTED` |
| Tenant or key over rate limit | 429 | `RATE_LIMIT_EXCEEDED` |

## Console Envelope (for `/api/v1/*`)

Success:

```json
{
  "data": {},
  "error": null,
  "request_id": "req_123",
  "timestamp": "2026-02-25T12:00:00Z"
}
```

Error:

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
