import type { Run } from "../shared/types.js";
import { summarize } from "./evaluate.js";
export const escapeHtml = (v: unknown) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export function publicRun(run: Run) {
  return {
    version: "0.1.0",
    ...run,
    models: run.models.map(({ baseUrl, apiKeyEnv, ...m }) => m),
  };
}
export function htmlReport(run: Run, details = false) {
  const e = escapeHtml;
  const cards = run.models
    .map((m) => {
      const s = summarize(run.results.filter((r) => r.modelId === m.id));
      return `<tr><td>${e(m.name)}${m.provider === "demo" ? " (SIMULATED)" : ""}</td><td>${e(m.model)}</td><td>${s.passed}/${s.total}</td><td>${s.p50 ?? "—"} / ${s.p95 ?? "—"}</td><td>${s.unknownCost ? "Unknown; known subtotal " : ""}$${s.cost.toFixed(6)}</td></tr>`;
    })
    .join("");
  const outputs = details
    ? run.results
        .map((r) => {
          const test = run.suite.cases.find((c) => c.id === r.caseId)!;
          return `<section><h3>${e(test.name)} · ${e(run.models.find((m) => m.id === r.modelId)!.name)} · ${e(r.status)}</h3><h4>Prompt</h4><pre>${e(test.prompt)}</pre><h4>Output</h4><pre>${e(r.output || r.error)}</pre><ul>${r.checks.map((c) => `<li>${c.passed ? "PASS" : "FAIL"} ${e(c.label)}</li>`).join("")}</ul></section>`;
        })
        .join("")
    : "<p>Metrics-only export. Prompts and outputs omitted.</p>";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Prooflane report</title><style>body{font:15px system-ui;max-width:1000px;margin:50px auto;padding:24px;color:#18352e;background:#f8faf8}h1{font-size:36px}small{color:#52635c}table{width:100%;border-collapse:collapse;background:white}td,th{padding:16px;text-align:left;border-bottom:1px solid #ddd}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#edf2ee;padding:16px}section{margin-top:30px;border-top:1px solid #ddd}</style><h1>Prooflane / Evaluation report</h1><p>${e(run.suite.name)} · ${e(run.status)}</p><small>v0.1.0 · ${e(run.createdAt)} · Run ${e(run.id)}</small><p>${run.models.some((m) => m.provider === "demo") ? "Includes deterministic simulated Demo results. These are not model benchmarks." : "Task-specific results, not a universal model ranking."} Pass counts include all planned cells in the denominator. Latencies are full response milliseconds, nearest-rank P50/P95; costs use user-supplied USD/million-token prices.</p><table><thead><tr><th>Model</th><th>Model ID</th><th>Passed</th><th>P50 / P95 ms</th><th>Cost USD</th></tr></thead><tbody>${cards}</tbody></table>${details ? `<h2>Configuration & test evidence</h2><pre>${e(JSON.stringify({ systemPrompt: run.suite.systemPrompt, cases: run.suite.cases, models: publicRun(run).models, budgetUsd: run.budgetUsd }, null, 2))}</pre>` : ""}${outputs}</html>`;
}
