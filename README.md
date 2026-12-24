# Prooflane

**Bring your models. Ship with evidence.**

A local-first workspace to compare model outputs, check application-specific expectations, and export shareable evidence. Connect an OpenAI-compatible endpoint or Ollama, or explore with clearly labeled simulated demo models.

> Early MVP, v0.1.0. Demo results are deterministic fixtures, not real model benchmarks. No popularity or performance guarantees.

[中文说明](README.zh-CN.md)

![Prooflane workspace with explicitly simulated Demo results](docs/preview.png)

## Quick start

Requires Node.js 24+ and npm.

```bash
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:4141**, select the starter suite and Demo models, then **Run evaluation**. No API key or external service is needed for the demo.

1. **Models**: add a protocol, exact model identifier and Base URL. For OpenAI-compatible APIs, include `/v1` if your server expects it. For Ollama, use `http://127.0.0.1:11434` without `/api`.
2. Copy `.env.example` to `.env`, set your provider key there, and restart. Enter only the environment variable **name** in the model form. Never paste the key into that form.
3. **Test suites**: edit or import JSON cases with `contains`, `equals`, `json`, or `json_keys` assertions.
4. **Compare**: choose models, optionally set a soft USD budget, and run. Expand cells for outputs, rule checks, errors and usage.
5. Export a metrics-only HTML report, or actively choose full HTML/JSON evidence after reviewing sensitive data.

The key is read by the server; the browser never receives it. Remote model requests send your prompts to the selected provider. Set input/output USD-per-million-token prices manually; missing usage stays unknown.

## Features

- Custom model connections, generation parameters, timeouts and pricing.
- Persistent SQLite workspace and immutable configuration snapshots per run.
- Background queue, cancellation, progress, history and restart interruption tracking.
- Per-case results and model summaries: pass counts, full-response P50/P95 and known cost.
- Script-free standalone reports with escaped content; no automatic public uploads.
- No account, no telemetry, MIT license. Responsive keyboard-accessible interface.

## Keep running after shell disconnects

```bash
bash scripts/service.sh start
bash scripts/service.sh status
tail -f .runtime/server.log
bash scripts/service.sh stop
```

The server is detached with `nohup` + `setsid`; closing the terminal does not terminate it. This does not survive a host reboot. On systemd Linux, install a managed service after building:

```bash
bash scripts/install-systemd.sh
systemctl status prooflane
journalctl -u prooflane -f
systemctl restart prooflane
```

The installer requires root and refuses to overwrite an existing unit. It uses the current Node path and project directory; moving either requires updating the unit. The service in this environment runs as root with filesystem restrictions; a dedicated unprivileged account is recommended for long-term deployment. By default, data is in `.runtime`. If changing `PROOFLANE_DATA_DIR` under systemd, also update the unit's `ReadWritePaths`. Use **one** launch method for a workspace, not both.

Detach verification too:

```bash
bash scripts/check-background.sh
cat .runtime/check.status
tail -f .runtime/check.log
```

These scripts keep the application and verification running. The owner separately authorized a finite autonomous development campaign: see [schedule, TDD gates and stop controls](docs/06-autonomous-iterations.zh-CN.md). That campaign uses its own `prooflane-iterate.timer`, isolated worktrees and bounded Codex CLI sessions.

## Development & verification

```bash
npm run check                 # types, unit/integration tests, production build
npx playwright install chromium
npm run test:e2e              # full browser workflow with isolated temporary data
```

For live UI development, run `npm run dev` and `npm run dev:web` in separate terminals; Vite proxies `/api`. The production build serves UI and API on the same port.

## Docker

Create `.env` with a random `PROOFLANE_TOKEN` of at least 24 characters, then `docker compose up --build -d`. Enter that workspace token in **Workspace access**. Port 4141 binds only to the host loopback interface. Keys such as `OPENAI_API_KEY` are passed from `.env`; add any other key variables explicitly to `compose.yaml`.

Inside a container, `127.0.0.1` refers to the container. To reach Ollama on the host, configure host networking or a reachable host address for your platform. Docker image/runtime validation is separate from local Node validation.

## Boundaries

This is a single-user, single-process MVP. It supports text Chat Completions and native Ollama chat, not native Anthropic/Gemini APIs, Responses API, tools, streaming or arbitrary custom request headers. Some reasoning models reject `temperature` or `max_tokens`; use compatible endpoints/models. Full protocol capability negotiation is planned.

Budgets are **soft**: an in-flight request may exceed the limit. Unknown usage halts further requests in a budgeted run. Interrupted requests are never automatically retried; runs that were active at restart are marked interrupted, while queued runs continue. Manual reruns use current selected configurations and can incur new costs.

Default listener is loopback. Non-loopback use requires a workspace token of 24+ characters and explicit `PROOFLANE_ALLOWED_HOSTS` where needed. Use TLS via a trusted reverse proxy for network access. Custom endpoints are a trusted administrator capability: local/LAN endpoints are allowed for Ollama; basic metadata blocking and redirect rejection do not provide full network isolation against DNS rebinding. Use network egress controls if required. Local prompts and outputs are stored unencrypted in SQLite; protect the data directory.

## Design and roadmap

Chinese documentation includes the research evidence, prioritized MVP requirements and at least three later releases:

- [研究与产品战略](docs/01-research-and-strategy.zh-CN.md)
- [MVP 需求规格](docs/02-requirements.zh-CN.md)
- [版本与开发规划](docs/03-roadmap.zh-CN.md): v0.2 regression baselines & CLI; v0.3 native adapters & task packs; v0.4 team workspaces & distributed workers.
- [架构与操作](docs/04-architecture-and-operations.zh-CN.md)
- [交付验证](docs/05-validation.zh-CN.md)

Project name is provisional. Repository: [caoyanyi/prooflane](https://github.com/caoyanyi/prooflane).
