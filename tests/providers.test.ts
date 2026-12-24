import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { complete, validateEndpoint } from "../server/providers.js";
import { demoModels, starterSuite } from "../server/seed.js";
import { Store } from "../server/store.js";
import { Worker } from "../server/worker.js";
import type { Model, Run } from "../shared/types.js";
import { summarize } from "../server/evaluate.js";
test("cancelling an in-flight paid request preserves unknown cost without charging queued cells", async () => {
  let received!: () => void;
  const arrived = new Promise<void>((resolve) => {
    received = resolve;
  });
  const f = await fixture((_req, _res) => received());
  const store = new Store(":memory:");
  const worker = new Worker(store);
  try {
    const run = store.createRun(
      starterSuite,
      [{ ...demoModels[0], provider: "openai", baseUrl: f.url, inputPrice: 1 }],
      null,
    );
    worker.kick();
    await arrived;
    worker.cancel(run.id);
    await worker.idle();
    const saved = store.get<Run>("run", run.id)!;
    assert.equal(saved.results[0].costUsd, null);
    assert.equal(saved.results[1].costUsd, 0);
    assert.equal(summarize(saved.results).unknownCost, true);
    // Restart has the same accounting boundary: in-flight uncertain, undispatched free.
    const interrupted = store.createRun(starterSuite, run.models, null);
    interrupted.status = "running";
    interrupted.results[0].status = "running";
    store.put("run", interrupted);
    store.recover();
    const recovered = store.get<Run>("run", interrupted.id)!;
    assert.equal(recovered.results[0].costUsd, null);
    assert.equal(recovered.results[1].costUsd, 0);
    assert.equal(summarize(recovered.results).unknownCost, true);
  } finally {
    worker.stop();
    await worker.idle();
    store.close();
    await f.close();
  }
});
async function fixture(
  handler: (req: IncomingMessage, res: ServerResponse, body: any) => void,
) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    handler(req, res, JSON.parse(Buffer.concat(chunks).toString() || "{}"));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
test("OpenAI and Ollama adapters map payloads and usage correctly", async () => {
  const seen: any[] = [];
  const f = await fixture((req, res, body) => {
    seen.push({ url: req.url, body, auth: req.headers.authorization });
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify(
        req.url === "/api/chat"
          ? {
              message: { content: "Paris" },
              prompt_eval_count: 12,
              eval_count: 2,
            }
          : {
              choices: [{ message: { content: "Paris" } }],
              usage: { prompt_tokens: 11, completion_tokens: 3 },
            },
      ),
    );
  });
  process.env.PROOFLANE_TEST_KEY = "fixture-secret";
  try {
    const model: Model = {
      ...demoModels[0],
      provider: "openai",
      baseUrl: f.url + "/v1",
      apiKeyEnv: "PROOFLANE_TEST_KEY",
    };
    const open = await complete(
      model,
      starterSuite,
      starterSuite.cases[0],
      AbortSignal.timeout(1000),
    );
    assert.deepEqual(open, {
      output: "Paris",
      inputTokens: 11,
      outputTokens: 3,
    });
    assert.equal(seen[0].url, "/v1/chat/completions");
    assert.equal(seen[0].auth, "Bearer fixture-secret");
    assert.equal(seen[0].body.stream, false);
    assert.equal(seen[0].body.max_tokens, 512);
    const ollama = await complete(
      { ...model, provider: "ollama", baseUrl: f.url, apiKeyEnv: "" },
      starterSuite,
      starterSuite.cases[0],
      AbortSignal.timeout(1000),
    );
    assert.deepEqual(ollama, {
      output: "Paris",
      inputTokens: 12,
      outputTokens: 2,
    });
    assert.equal(seen[1].body.options.num_predict, 512);
  } finally {
    delete process.env.PROOFLANE_TEST_KEY;
    await f.close();
  }
});
test("metadata addresses, credentials and endpoint redirects are rejected", async () => {
  for (const url of [
    "http://169.254.169.254",
    "http://[::ffff:a9fe:a9fe]",
    "http://metadata.google.internal",
    "file:///etc/passwd",
    "https://user:pass@example.com",
  ])
    await assert.rejects(validateEndpoint(url));
  const f = await fixture((_req, res) => {
    res.writeHead(302, { Location: "http://169.254.169.254" });
    res.end();
  });
  try {
    await assert.rejects(
      complete(
        { ...demoModels[0], provider: "openai", baseUrl: f.url },
        starterSuite,
        starterSuite.cases[0],
        AbortSignal.timeout(1000),
      ),
    );
  } finally {
    await f.close();
  }
});
test("soft budget stops subsequent requests, including unknown usage", async () => {
  for (const usage of [
    { prompt_tokens: 100, completion_tokens: 100 },
    undefined,
  ]) {
    let count = 0;
    const f = await fixture((_req, res) => {
      count++;
      res.end(
        JSON.stringify({ choices: [{ message: { content: "Paris" } }], usage }),
      );
    });
    const store = new Store(":memory:");
    const worker = new Worker(store);
    try {
      const model: Model = {
        ...demoModels[0],
        provider: "openai",
        baseUrl: f.url,
        inputPrice: 100,
        outputPrice: 100,
      };
      const run = store.createRun(starterSuite, [model], 0.001);
      worker.kick();
      await worker.idle();
      const saved = store.get<Run>("run", run.id)!;
      assert.equal(saved.status, "budget_exceeded");
      assert.equal(count, 1);
      assert.equal(saved.results[1].status, "skipped");
      assert.equal(
        saved.results[0].costUsd,
        usage?.prompt_tokens ? 0.02 : null,
      );
    } finally {
      worker.stop();
      await worker.idle();
      store.close();
      await f.close();
    }
  }
});
test("provider errors do not expose response body and oversized replies fail", async () => {
  const f = await fixture((_req, res) => {
    res.writeHead(401);
    res.end("API_KEY=should-never-be-stored");
  });
  const store = new Store(":memory:");
  const worker = new Worker(store);
  try {
    const run = store.createRun(
      { ...starterSuite, cases: starterSuite.cases.slice(0, 1) },
      [{ ...demoModels[0], provider: "openai", baseUrl: f.url }],
      null,
    );
    worker.kick();
    await worker.idle();
    const cell = store.get<Run>("run", run.id)!.results[0];
    assert.equal(cell.status, "error");
    assert.equal(cell.error, "Provider returned HTTP 401");
    assert.ok(!JSON.stringify(cell).includes("should-never-be-stored"));
  } finally {
    worker.stop();
    await worker.idle();
    store.close();
    await f.close();
  }
  const big = await fixture((_req, res) =>
    res.end("x".repeat(2 * 1024 * 1024 + 1)),
  );
  try {
    await assert.rejects(
      complete(
        { ...demoModels[0], provider: "openai", baseUrl: big.url },
        starterSuite,
        starterSuite.cases[0],
        AbortSignal.timeout(1000),
      ),
      /exceeded 2 MB/,
    );
  } finally {
    await big.close();
  }
});
