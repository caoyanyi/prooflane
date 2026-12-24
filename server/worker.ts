import { performance } from "node:perf_hooks";
import type { Run } from "../shared/types.js";
import { Store } from "./store.js";
import { complete } from "./providers.js";
import { evaluate } from "./evaluate.js";
export class Worker {
  private busy = false;
  private stopped = false;
  private active?: { id: string; controller: AbortController };
  constructor(private store: Store) {
    store.recover();
  }
  kick() {
    if (!this.stopped)
      void this.drain().catch(() => {
        console.error(
          "Worker stopped after a storage failure; restart the service.",
        );
        this.stopped = true;
      });
  }
  cancel(id: string): Run | undefined {
    const r = this.store.get<Run>("run", id);
    if (!r) return;
    if (!["queued", "running"].includes(r.status)) return r;
    r.status = "cancelled";
    for (const cell of r.results) {
      if (["queued", "running"].includes(cell.status)) {
        const sent = cell.status === "running";
        const demo =
          r.models.find((m) => m.id === cell.modelId)?.provider === "demo";
        cell.costUsd = sent && !demo ? null : 0;
        cell.error =
          sent && !demo
            ? "Request cancelled; provider cost is unknown."
            : "Cancelled before dispatch or simulated request.";
        cell.status = "cancelled";
      }
    }
    this.store.put("run", r);
    if (this.active?.id === id) this.active.controller.abort();
    return r;
  }
  stop() {
    this.stopped = true;
    this.active?.controller.abort();
  }
  async idle() {
    while (this.busy) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  private async drain() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      while (!this.stopped) {
        const run = this.store
          .list<Run>("run")
          .reverse()
          .find((r) => r.status === "queued");
        if (!run) break;
        run.status = "running";
        this.store.put("run", run);
        for (const cell of run.results) {
          if (this.stopped) break;
          const latest = this.store.get<Run>("run", run.id)!;
          if (latest.status !== "running") break;
          const used = run.results.reduce((n, r) => n + (r.costUsd ?? 0), 0);
          const unknown = run.results.some(
            (r) =>
              ["passed", "failed", "error"].includes(r.status) &&
              r.costUsd === null,
          );
          if (run.budgetUsd !== null && (used >= run.budgetUsd || unknown)) {
            run.status = "budget_exceeded";
            for (const r of run.results)
              if (r.status === "queued") {
                r.status = "skipped";
                r.error = unknown
                  ? "Budget stopped: provider cost is unknown."
                  : "Soft budget reached.";
              }
            this.store.put("run", run);
            break;
          }
          const model = run.models.find((m) => m.id === cell.modelId)!;
          const test = run.suite.cases.find((c) => c.id === cell.caseId)!;
          const controller = new AbortController();
          this.active = { id: run.id, controller };
          const signal = AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(model.timeoutMs),
          ]);
          cell.status = "running";
          this.store.put("run", run);
          const start = performance.now();
          try {
            const response = await complete(model, run.suite, test, signal);
            Object.assign(cell, response);
            cell.costUsd =
              response.inputTokens === null || response.outputTokens === null
                ? null
                : (response.inputTokens * model.inputPrice +
                    response.outputTokens * model.outputPrice) /
                  1_000_000;
            cell.checks = evaluate(cell.output, test.assertions);
            cell.status = cell.checks.every((c) => c.passed)
              ? "passed"
              : "failed";
          } catch (error) {
            cell.status = "error";
            // Fetch errors can include credentials or provider text. Only allow known local messages.
            const message = error instanceof Error ? error.message : "";
            cell.error = signal.aborted
              ? "Request cancelled or timed out"
              : /^(Provider (returned|response)|Configured API key|Metadata|Invalid Base URL)/.test(
                    message,
                  )
                ? message
                : "Provider connection failed. Check endpoint and model configuration.";
          } finally {
            cell.latencyMs = Math.round(performance.now() - start);
            this.active = undefined;
          }
          if (this.store.get<Run>("run", run.id)!.status !== "running") break;
          this.store.put("run", run);
        }
        if (
          !this.stopped &&
          this.store.get<Run>("run", run.id)!.status === "running"
        ) {
          run.status = "completed";
          this.store.put("run", run);
        }
      }
    } finally {
      this.busy = false;
    }
  }
}
