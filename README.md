# Logstream Analyzer

Bounded-memory observability pipeline for normalized HTTP access logs. Reads NDJSON, emits event-time windows and a summary, detects error-rate and latency symptoms, and tracks approximate most-requested routes without storing every request.

## Run
Node.js 22+; no external dependencies.
```sh
npm test
node src/cli.js --input examples/access.ndjson
cat examples/access.ndjson | node src/cli.js --window 60 --lateness 120 --routes 20
```
Input format (one JSON object per line):
```json
{"timestamp":"2027-01-01T14:00:00Z","route":"/api/orders/:id","status":200,"duration_ms":110}
```

## Architecture
- A streaming line parser caps individual record size; skips and counts malformed input.
- Time-zone-aware timestamps drive fixed event-time windows. Watermarks close old windows; late data beyond the configured allowance is counted separately.
- Exact request and 5xx counts, approximate p95 **upper bound** derived from documented fixed latency buckets, and mean.
- A bounded space-saving heavy-hitter sketch reports upper/lower route count bounds.
- Alert evaluator uses minimum sample size, configurable error rate and p95 upper-bound thresholds.
- Backpressure-aware NDJSON output allows pipelines without unbounded accumulated reports.

## Scope and limitations
Latency p95 is a histogram bound, not an exact percentile. Alert candidates based on upper bounds may be false positives. Windows can be finalized by a single far-future timestamp, so normalize/validate producer clocks upstream. Accepted logs must use normalized route templates and avoid IDs, query strings and other personal data; the analyzer does not guarantee anonymization. It reads local/authorized logs only and never probes services. No persistent state or distributed stream replay.

## Português
Analisador de registros HTTP em fluxo, com agregações por janela de tempo, tolerância a eventos atrasados, contagem de erros 5xx, limites aproximados de p95 e ranking de rotas usando memória limitada. Produz NDJSON para integrações, sem APIs pagas. A suíte verifica formato, memória limitada, alertas, atraso e execução por CLI.

AI-assisted portfolio project. All sample log records are fictional.
