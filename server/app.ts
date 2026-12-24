import express from "express";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { ZodError } from "zod";
import type { Model, Run, Suite } from "../shared/types.js";
import { Store } from "./store.js";
import { Worker } from "./worker.js";
import { modelSchema, runSchema, suiteSchema } from "./schema.js";
import { htmlReport, publicRun } from "./report.js";
import { validateEndpoint } from "./providers.js";
export interface AppOptions {
  token?: string;
  allowedHosts?: string[];
  webDir?: string;
}
function tokenEquals(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function createApp(
  store: Store,
  worker: Worker,
  options: AppOptions = {},
) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    const host = req.hostname.toLowerCase();
    if (
      ![
        "localhost",
        "127.0.0.1",
        "[::1]",
        "::1",
        ...(options.allowedHosts ?? []),
      ].includes(host)
    ) {
      res.status(403).json({ error: "Host is not allowed" });
      return;
    }
    const origin = req.get("origin");
    if (origin) {
      try {
        const u = new URL(origin);
        if (
          !["http:", "https:"].includes(u.protocol) ||
          u.host !== req.get("host")
        )
          throw Error();
      } catch {
        res
          .status(403)
          .json({ error: "Cross-origin requests are not allowed" });
        return;
      }
    }
    if (req.get("sec-fetch-site") === "cross-site") {
      res.status(403).json({ error: "Cross-site requests are not allowed" });
      return;
    }
    next();
  });
  app.get("/api/health", (_req, res) =>
    res.json({ status: "ok", version: "0.1.0" }),
  );
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      options.token &&
      !tokenEquals(req.get("authorization") ?? "", `Bearer ${options.token}`)
    ) {
      res.status(401).json({ error: "Enter the workspace access token" });
      return;
    }
    next();
  });
  app.use("/api", express.json({ limit: "1mb" }));
  app.use("/api", (req, res, next) => {
    if (
      ["POST", "PUT", "PATCH"].includes(req.method) &&
      !req.is("application/json")
    ) {
      res.status(415).json({ error: "Use application/json" });
      return;
    }
    next();
  });
  for (const [path, kind, schema] of [
    ["models", "model", modelSchema],
    ["suites", "suite", suiteSchema],
  ] as const) {
    app.get(`/api/${path}`, (_req, res) => res.json(store.list(kind)));
    app.post(`/api/${path}`, async (req, res) => {
      const parsed = schema.parse(req.body);
      if (kind === "model" && (parsed as Omit<Model, "id">).provider !== "demo")
        await validateEndpoint((parsed as Omit<Model, "id">).baseUrl);
      res.status(201).json(store.put(kind, { id: randomUUID(), ...parsed }));
    });
    app.put(`/api/${path}/:id`, async (req, res) => {
      if (!store.get(kind, req.params.id)) {
        res.status(404).json({ error: "Not found" });
        return;
      }
      const parsed = schema.parse(req.body);
      if (kind === "model" && (parsed as Omit<Model, "id">).provider !== "demo")
        await validateEndpoint((parsed as Omit<Model, "id">).baseUrl);
      res.json(store.put(kind, { id: req.params.id, ...parsed }));
    });
    app.delete(`/api/${path}/:id`, (req, res) => {
      if (!store.delete(kind, req.params.id)) {
        res.status(404).json({ error: "Not found" });
        return;
      }
      res.status(204).end();
    });
  }
  app.get("/api/runs", (_req, res) => res.json(store.summaries()));
  app.post("/api/runs", (req, res) => {
    const data = runSchema.parse(req.body);
    const suite = store.get<Suite>("suite", data.suiteId);
    const models = [...new Set(data.modelIds)].map((id) =>
      store.get<Model>("model", id),
    );
    if (!suite || models.some((m) => !m)) {
      res.status(400).json({ error: "Select an existing suite and models" });
      return;
    }
    if (suite.cases.length * models.length > 300) {
      res.status(400).json({ error: "A run can contain at most 300 cells" });
      return;
    }
    if (
      store
        .list<Run>("run")
        .filter((r) => ["queued", "running"].includes(r.status)).length >= 20
    ) {
      res.status(409).json({ error: "Queue is full" });
      return;
    }
    res
      .status(201)
      .json(store.createRun(suite, models as Model[], data.budgetUsd));
    worker.kick();
  });
  app.get("/api/runs/:id", (req, res) => {
    const run = store.get<Run>("run", req.params.id);
    if (!run) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(run);
  });
  app.post("/api/runs/:id/cancel", (req, res) => {
    const run = worker.cancel(req.params.id);
    if (!run) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(run);
  });
  app.get("/api/runs/:id/export", (req, res) => {
    const run = store.get<Run>("run", req.params.id);
    if (!run) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const format = req.query.format ?? "html";
    if (!["html", "json"].includes(String(format))) {
      res.status(400).json({ error: "Use html or json format" });
      return;
    }
    res.set(
      "Content-Disposition",
      `attachment; filename="prooflane-${run.id}.${format}"`,
    );
    if (format === "json") {
      res.json(publicRun(run));
      return;
    }
    res.type("html").send(htmlReport(run, req.query.details === "1"));
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found" });
  });
  if (options.webDir) {
    app.use(express.static(resolve(options.webDir)));
    app.get("/{*path}", (_req, res) =>
      res.sendFile(resolve(options.webDir!, "index.html")),
    );
  }
  app.use(
    (
      error: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (error instanceof ZodError) {
        res
          .status(400)
          .json({
            error: error.issues
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .join("; "),
          });
        return;
      }
      if (error instanceof SyntaxError) {
        res.status(400).json({ error: "Invalid JSON" });
        return;
      }
      if (
        error &&
        typeof error === "object" &&
        "type" in error &&
        error.type === "entity.too.large"
      ) {
        res.status(413).json({ error: "Request exceeds 1 MB" });
        return;
      }
      if (
        error instanceof Error &&
        /^(Invalid Base URL|Metadata)/.test(error.message)
      ) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        ["ENOTFOUND", "EAI_AGAIN"].includes(String(error.code))
      ) {
        res
          .status(400)
          .json({ error: "Endpoint hostname could not be resolved" });
        return;
      }
      console.error(
        "Request failed:",
        error instanceof Error ? error.name : "Unknown error",
      );
      res.status(500).json({ error: "Internal error. Check service logs." });
    },
  );
  return app;
}
