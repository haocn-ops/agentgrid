# Router v1 Scoring and Fallback Pseudocode

Last updated: 2026-02-25

```text
function routeRequest(request, tenant, policy, modelCatalog, providerHealth):
  candidates = buildCandidates(request, policy, modelCatalog)

  if candidates is empty:
    return error ROUTING_NO_CANDIDATE

  healthyCandidates = []
  for c in candidates:
    health = providerHealth[c.provider][c.model]
    if health.circuit_open:
      continue
    if health.success_rate_5m <= 0:
      continue
    healthyCandidates.append(attachRuntimeStats(c, health))

  if healthyCandidates is empty:
    return error UPSTREAM_EXHAUSTED

  scored = []
  for c in healthyCandidates:
    score = scoreCandidate(policy.strategy, c)
    scored.append({candidate: c, score})

  sorted = sortByScoreDesc(scored)
  retryLimit = max(policy.retry_count, 1)
  attempts = 0

  for item in sorted:
    while attempts < retryLimit:
      attempts += 1
      response = callProvider(item.candidate, request, timeout=providerTimeout(item.candidate))

      if response.success:
        return {
          provider: item.candidate.provider,
          model: item.candidate.model,
          latency_ms: response.latency_ms,
          usage: response.usage,
          raw: response
        }

      if response.timeout:
        markTemporaryFailure(item.candidate, reason="timeout")
        if attempts >= retryLimit:
          break
        continue

      if response.rate_limited:
        markTemporaryFailure(item.candidate, reason="rate_limit")
        break

      if response.server_error:
        incrementFailure(item.candidate)
        if shouldOpenCircuit(item.candidate):
          openCircuit(item.candidate)
        break

      break

  return error UPSTREAM_EXHAUSTED


function scoreCandidate(strategy, candidate):
  // Normalize each metric to 0..1 where higher is better.
  costScore = normalizeInverse(candidate.estimated_cost_usd)
  latencyScore = normalizeInverse(candidate.p95_latency_ms)
  reliabilityScore = normalize(candidate.success_rate_5m)

  if strategy == "cheapest":
    return 0.70 * costScore + 0.20 * reliabilityScore + 0.10 * latencyScore

  if strategy == "fastest":
    return 0.70 * latencyScore + 0.20 * reliabilityScore + 0.10 * costScore

  // balanced (default)
  return 0.40 * costScore + 0.30 * latencyScore + 0.30 * reliabilityScore
```

## Notes

- Respect policy constraints before scoring:
  - `allow_models`
  - `deny_models`
  - `max_cost_usd`
  - `max_latency_ms`
- Use tenant-specific override policy if present; else tenant default; else platform default.
- Emit `trace_id` and selected provider/model into runtime response `meta`.
- Record each attempt for observability; record only the final successful attempt into metering/billing in v1.
