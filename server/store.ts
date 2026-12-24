import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import type { Model, Run, RunSummary, Suite } from "../shared/types.js";
import { demoModels, starterSuite } from "./seed.js";
import { summarize } from "./evaluate.js";
export class Store {
  db: DatabaseSync;
  constructor(filename: string, seed = true) {
    this.db = new DatabaseSync(filename);
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS entities (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,id)); CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);",
    );
    if (
      seed &&
      !this.db.prepare("SELECT value FROM meta WHERE key='seeded'").get()
    ) {
      for (const m of demoModels) this.put("model", m);
      this.put("suite", starterSuite);
      this.db.prepare("INSERT INTO meta(key,value) VALUES('seeded','1')").run();
    }
  }
  list<T>(kind: string): T[] {
    return (
      this.db
        .prepare("SELECT data FROM entities WHERE kind=? ORDER BY rowid DESC")
        .all(kind) as { data: string }[]
    ).map((r) => JSON.parse(r.data));
  }
  get<T>(kind: string, id: string): T | undefined {
    const row = this.db
      .prepare("SELECT data FROM entities WHERE kind=? AND id=?")
      .get(kind, id) as { data: string } | undefined;
    return row ? JSON.parse(row.data) : undefined;
  }
  put<T extends { id: string }>(kind: string, value: T): T {
    this.db
      .prepare(
        "INSERT INTO entities(kind,id,data) VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data",
      )
      .run(kind, value.id, JSON.stringify(value));
    return value;
  }
  delete(kind: string, id: string) {
    return (
      this.db
        .prepare("DELETE FROM entities WHERE kind=? AND id=?")
        .run(kind, id).changes > 0
    );
  }
  summaries(): RunSummary[] {
    return this.list<Run>("run").map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      status: r.status,
      suiteName: r.suite.name,
      models: r.models.map((m) => m.name),
      ...summarize(r.results),
    }));
  }
  createRun(suite: Suite, models: Model[], budgetUsd: number | null): Run {
    return this.put("run", {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      status: "queued",
      suite,
      models,
      budgetUsd,
      results: suite.cases.flatMap((c) =>
        models.map((m) => ({
          modelId: m.id,
          caseId: c.id,
          status: "queued",
          output: "",
          error: "",
          latencyMs: null,
          inputTokens: null,
          outputTokens: null,
          costUsd: null,
          checks: [],
        })),
      ),
    } as Run);
  }
  recover() {
    for (const r of this.list<Run>("run"))
      if (r.status === "running") {
        r.status = "interrupted";
        for (const c of r.results)
          if (["queued", "running"].includes(c.status)) {
            const demo =
              r.models.find((m) => m.id === c.modelId)?.provider === "demo";
            c.costUsd = c.status === "running" && !demo ? null : 0;
            c.status = "interrupted";
            c.error =
              "Service restarted; request was not retried to avoid duplicate charges.";
          }
        this.put("run", r);
      }
  }
  close() {
    this.db.close();
  }
}
