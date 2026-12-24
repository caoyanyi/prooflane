# Delivery checkpoint

Project: Prooflane v0.1.0. Local Git repository: `/data/prooflane`, branch `main`. The owner supplied the GitHub repository after the local MVP checkpoint; `origin` is `git@github.com:caoyanyi/prooflane.git`.

- [x] Research, product strategy and growth hypotheses with primary source links.
- [x] Prioritized MVP requirements and v0.2 / v0.3 / v0.4 plans.
- [x] Persistent evaluation API, adapters, rules, budget and recovery semantics.
- [x] Compare / Models / Test suites / History interface and report exports.
- [x] Core verification: 12 tests, type checks and production build.
- [x] Browser workflows: 2 passing tests, desktop/mobile screenshots, no external UI requests.
- [x] Detached verification verified; systemd service installed, active and enabled.
- [x] Actual service restart: in-flight run interrupted without replay, queued run continued successfully.
- [x] Final documentation and local v0.1.0 release checkpoint.

Docker packaging is provided but not runtime-verified: the external Node base-image download stalled and the build check was stopped. Native Node/systemd deployment is verified. No real paid provider credentials were used; protocol fixtures cover request compatibility.

Live service: `systemctl status prooflane`; logs: `journalctl -u prooflane -n 80 --no-pager`. Detached check state: `.runtime/check.status`; check log: `.runtime/check.log`; browser log: `.runtime/e2e.log`.

The background server and checks survive terminal disconnects. The owner subsequently authorized a two-month development campaign using separately scheduled, bounded Codex CLI sessions. See `docs/06-autonomous-iterations.zh-CN.md` for the current dates, TDD gates and stop controls. Planned future features remain incomplete until their candidate has passed all gates and been published.
