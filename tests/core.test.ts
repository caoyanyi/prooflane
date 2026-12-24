import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluate, percentile } from "../server/evaluate.js";
import { modelSchema, suiteSchema } from "../server/schema.js";
import { Store } from "../server/store.js";
import { Worker } from "../server/worker.js";
import { demoModels, starterSuite } from "../server/seed.js";
import { htmlReport, publicRun } from "../server/report.js";
import type { Run } from "../shared/types.js";

test("rules are strict text checks and safe JSON structure checks", () => {
  assert.equal(
    evaluate(" hello ", [{ type: "equals", value: "hello" }])[0].passed,
    true,
  );
  assert.equal(
    evaluate("Hello", [{ type: "contains", value: "hello" }])[0].passed,
    false,
  );
  assert.equal(
    evaluate("```json\n{}\n```", [{ type: "json" }])[0].passed,
    false,
  );
  assert.equal(
    evaluate('{"name":"Ada"}', [{ type: "json_keys", value: "name,age" }])[0]
      .passed,
    false,
  );
  assert.equal(
    evaluate('{"name":"Ada","age":0}', [
      { type: "json_keys", value: "name,age" },
    ])[0].passed,
    true,
  );
  assert.equal(
    evaluate('["name"]', [{ type: "json_keys", value: "name" }])[0].passed,
    false,
  );
  assert.equal(evaluate("null", [{ type: "json" }])[0].passed, true);
  assert.equal(percentile([4, 1, 3, 2], 0.5), 2);
  assert.equal(percentile([4, 1, 3, 2], 0.95), 4);
  assert.equal(percentile([], 0.95), null);
});
test("schemas reject raw API keys, credential URLs, duplicate case IDs and empty rules", () => {
  const { id, ...model } = demoModels[0];
  assert.equal(
    modelSchema.safeParse({ ...model, apiKey: "secret" }).success,
    false,
  );
  assert.equal(
    modelSchema.safeParse({
      ...model,
      provider: "openai",
      baseUrl: "https://user:password@example.com/v1",
    }).success,
    false,
  );
  const { id: suiteId, ...suite } = starterSuite;
  assert.equal(
    suiteSchema.safeParse({ ...suite, cases: [suite.cases[0], suite.cases[0]] })
      .success,
    false,
  );
  assert.equal(
    suiteSchema.safeParse({
      ...suite,
      cases: [{ ...suite.cases[0], assertions: [] }],
    }).success,
    false,
  );
});
test("snapshot isolation, persistence and restart recovery avoid replaying in-flight requests", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prooflane-"));
  let store = new Store(join(dir, "test.sqlite"));
  try {
    const run = store.createRun(starterSuite, [demoModels[0]], null);
    store.put("model", { ...demoModels[0], name: "Changed later" });
    assert.equal(
      store.get<Run>("run", run.id)!.models[0].name,
      demoModels[0].name,
    );
    run.status = "running";
    run.results[0].status = "running";
    store.put("run", run);
    store.close();
    store = new Store(join(dir, "test.sqlite"));
    const worker = new Worker(store);
    const recovered = store.get<Run>("run", run.id)!;
    assert.equal(recovered.status, "interrupted");
    assert.equal(
      recovered.results.every((r) => r.status === "interrupted"),
      true,
    );
    const queued = store.createRun(
      { ...starterSuite, cases: starterSuite.cases.slice(0, 1) },
      [demoModels[0]],
      null,
    );
    worker.kick();
    await worker.idle();
    assert.equal(store.get<Run>("run", queued.id)!.status, "completed");
    assert.equal(store.get<Run>("run", queued.id)!.results[0].status, "passed");
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("cancellation persists immediately and worker does not overwrite it", async () => {
  const store = new Store(":memory:");
  const worker = new Worker(store);
  try {
    const run = store.createRun(starterSuite, demoModels, null);
    worker.kick();
    assert.equal(worker.cancel(run.id)!.status, "cancelled");
    await worker.idle();
    const saved = store.get<Run>("run", run.id)!;
    assert.equal(saved.status, "cancelled");
    assert.ok(saved.results.every((r) => r.status === "cancelled"));
  } finally {
    worker.stop();
    await worker.idle();
    store.close();
  }
});
test("reports escape untrusted content and default to metrics only", () => {
  const store = new Store(":memory:");
  try {
    const run = store.createRun(
      { ...starterSuite, systemPrompt: "PRIVATE_SYSTEM" },
      [
        {
          ...demoModels[0],
          baseUrl: "http://private.internal",
          apiKeyEnv: "SECRET_KEY",
        },
      ],
      null,
    );
    run.results[0].output = "<script>alert(1)</script>";
    const full = htmlReport(run, true),
      metrics = htmlReport(run);
    assert.ok(full.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(!full.includes("<script>"));
    assert.ok(!metrics.includes("PRIVATE_SYSTEM"));
    assert.ok(!metrics.includes("alert(1)"));
    assert.ok(!JSON.stringify(publicRun(run)).includes("private.internal"));
    assert.ok(!full.includes("SECRET_KEY"));
  } finally {
    store.close();
  }
});
