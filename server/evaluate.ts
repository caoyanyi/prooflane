import type { Assertion, Check, Result } from "../shared/types.js";
export function evaluate(output: string, assertions: Assertion[]): Check[] {
  return assertions.map((a) => {
    if (a.type === "contains")
      return {
        label: `Contains: ${a.value}`,
        passed: output.includes(a.value!),
      };
    if (a.type === "equals")
      return {
        label: `Equals: ${a.value}`,
        passed: output.trim() === a.value!.trim(),
      };
    try {
      const parsed: unknown = JSON.parse(output);
      if (a.type === "json") return { label: "Valid JSON", passed: true };
      const keys = a
        .value!.split(",")
        .map((k) => k.trim())
        .filter(Boolean);
      return {
        label: `JSON keys: ${keys.join(", ")}`,
        passed:
          typeof parsed === "object" &&
          parsed !== null &&
          !Array.isArray(parsed) &&
          keys.every((k) => Object.hasOwn(parsed, k)),
      };
    } catch {
      return {
        label: a.type === "json" ? "Valid JSON" : `JSON keys: ${a.value}`,
        passed: false,
      };
    }
  });
}
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
}
export function summarize(results: Result[]) {
  const terminal = results.filter(
    (r) => !["queued", "running"].includes(r.status),
  );
  const latencies = results.flatMap((r) =>
    r.latencyMs === null ? [] : [r.latencyMs],
  );
  const measured = results.filter((r) =>
    ["passed", "failed", "error", "cancelled", "interrupted"].includes(
      r.status,
    ),
  );
  return {
    total: results.length,
    finished: terminal.length,
    passed: results.filter((r) => r.status === "passed").length,
    p50: percentile(latencies, 0.5),
    p95: percentile(latencies, 0.95),
    cost: results.reduce((n, r) => n + (r.costUsd ?? 0), 0),
    unknownCost: measured.some((r) => r.costUsd === null),
  };
}
