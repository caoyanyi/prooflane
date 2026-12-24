import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { Store } from "../server/store.js";
import { Worker } from "../server/worker.js";
import { createApp } from "../server/app.js";
import { starterSuite } from "../server/seed.js";
import type { Run } from "../shared/types.js";

test("API enforces auth, origin, Host, request format and strict validation", async () => {
  const store = new Store(":memory:");
  const worker = new Worker(store);
  const app = createApp(store, worker, { token: "test-token" });
  const auth = { Authorization: "Bearer test-token" };
  try {
    await request(app).get("/api/health").expect(200);
    await request(app).get("/api/models").expect(401);
    await request(app).get("/api/models").set(auth).expect(200);
    await request(app)
      .get("/api/models")
      .set(auth)
      .set("Host", "attacker.example")
      .expect(403);
    await request(app)
      .post("/api/runs")
      .set(auth)
      .set("Origin", "https://attacker.example")
      .send({})
      .expect(403);
    await request(app)
      .get("/api/models")
      .set(auth)
      .set("Sec-Fetch-Site", "cross-site")
      .expect(403);
    await request(app)
      .post("/api/models")
      .set(auth)
      .type("form")
      .send({})
      .expect(415);
    await request(app)
      .post("/api/models")
      .set(auth)
      .send({
        name: "bad",
        provider: "openai",
        model: "x",
        baseUrl: "http://169.254.169.254",
      })
      .expect(400);
    await request(app)
      .post("/api/models")
      .set(auth)
      .send({
        name: "bad",
        provider: "openai",
        model: "x",
        baseUrl: "http://localhost",
        apiKey: "raw-key",
      })
      .expect(400);
    await request(app)
      .post("/api/suites")
      .set(auth)
      .set("Content-Type", "application/json")
      .send("{broken")
      .expect(400);
    await request(app)
      .post("/api/runs")
      .set(auth)
      .send({ suiteId: "missing", modelIds: ["demo-precise"] })
      .expect(400);
    await request(app).get("/api/unknown").set(auth).expect(404);
  } finally {
    worker.stop();
    await worker.idle();
    store.close();
  }
});
test("CRUD, frozen runs, export and model deletion preserve historical evidence", async () => {
  const store = new Store(":memory:");
  const worker = new Worker(store);
  const app = createApp(store, worker);
  try {
    const { id, ...body } = starterSuite;
    const created = await request(app)
      .post("/api/suites")
      .send({ ...body, cases: body.cases.slice(0, 1) })
      .expect(201);
    const started = await request(app)
      .post("/api/runs")
      .send({ suiteId: created.body.id, modelIds: ["demo-precise"] })
      .expect(201);
    await request(app)
      .put(`/api/suites/${created.body.id}`)
      .send({ ...body, name: "Edited later" })
      .expect(200);
    await worker.idle();
    const loaded = await request(app)
      .get(`/api/runs/${started.body.id}`)
      .expect(200);
    assert.equal(loaded.body.status, "completed");
    assert.equal(loaded.body.suite.name, starterSuite.name);
    assert.equal(loaded.body.results[0].status, "passed");
    await request(app)
      .get(`/api/runs/${started.body.id}/export?format=html`)
      .expect("Content-Type", /html/)
      .expect("Content-Disposition", /attachment/)
      .expect(200);
    const json = await request(app)
      .get(`/api/runs/${started.body.id}/export?format=json`)
      .expect(200);
    assert.equal("baseUrl" in json.body.models[0], false);
    assert.equal("apiKeyEnv" in json.body.models[0], false);
    await request(app).delete("/api/models/demo-precise").expect(204);
    assert.equal(
      store.get<Run>("run", started.body.id)!.models[0].name,
      "Precise · Demo",
    );
    await request(app).delete(`/api/suites/${created.body.id}`).expect(204);
    await request(app).delete(`/api/suites/${created.body.id}`).expect(404);
    await request(app).get("/api/runs/missing").expect(404);
  } finally {
    worker.stop();
    await worker.idle();
    store.close();
  }
});
