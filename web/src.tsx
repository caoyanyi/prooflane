import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  Box,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  FlaskConical,
  History,
  Layers3,
  LoaderCircle,
  LockKeyhole,
  Plus,
  Play,
  Settings2,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { Model, Run, RunSummary, Suite } from "../shared/types";
import "./style.css";
let accessToken = sessionStorage.getItem("prooflane-token") ?? "";
const ErrorContext = React.createContext("");
async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...options?.headers,
    },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({ error: "Request failed" }));
    throw Error(data.error);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}
const post = (body: unknown) => ({
  method: "POST",
  body: JSON.stringify(body),
});
const clean = <T extends { id: string }>(value: T) => {
  const { id, ...data } = value;
  return data;
};
const money = (n: number) => `$${n.toFixed(n === 0 ? 2 : 6)}`;
function saveFile(content: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const blankModel: Omit<Model, "id"> = {
  name: "",
  provider: "openai",
  model: "",
  baseUrl: "https://api.openai.com/v1",
  apiKeyEnv: "OPENAI_API_KEY",
  temperature: 0,
  maxTokens: 512,
  timeoutMs: 30000,
  inputPrice: 0,
  outputPrice: 0,
};
const blankSuite: Omit<Suite, "id"> = {
  name: "My evaluation",
  description: "A focused check for my application.",
  systemPrompt: "Follow instructions exactly.",
  cases: [
    {
      id: "first-check",
      name: "First check",
      prompt: "Reply with exactly READY",
      assertions: [{ type: "equals", value: "READY" }],
    },
  ],
};
type Page = "compare" | "models" | "suites" | "history";
function App() {
  const [page, setPage] = useState<Page>("compare");
  const [models, setModels] = useState<Model[]>([]),
    [suites, setSuites] = useState<Suite[]>([]),
    [history, setHistory] = useState<RunSummary[]>([]);
  const [suiteId, setSuiteId] = useState(""),
    [selected, setSelected] = useState<string[]>([]),
    [budget, setBudget] = useState("");
  const [run, setRun] = useState<Run | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [modelEdit, setModelEdit] = useState<Partial<Model> | null>(null),
    [suiteEdit, setSuiteEdit] = useState<{ id?: string; json: string } | null>(
      null,
    );
  const [tokenEdit, setTokenEdit] = useState(false),
    [tokenDraft, setTokenDraft] = useState(accessToken),
    [showDetail, setShowDetail] = useState(false);
  async function refresh() {
    const [m, s, h] = await Promise.all([
      api<Model[]>("/models"),
      api<Suite[]>("/suites"),
      api<RunSummary[]>("/runs"),
    ]);
    setModels(m);
    setSuites(s);
    setHistory(h);
    setSuiteId((current) =>
      s.some((x) => x.id === current) ? current : (s[0]?.id ?? ""),
    );
    setSelected((current) =>
      current.length
        ? current.filter((id) => m.some((x) => x.id === id))
        : m.filter((x) => x.provider === "demo").map((x) => x.id),
    );
  }
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!run || !["queued", "running"].includes(run.status)) return;
    const timer = setInterval(() => {
      api<Run>(`/runs/${run.id}`)
        .then((next) => {
          setRun(next);
          if (!["queued", "running"].includes(next.status))
            refresh().catch((e) => setError(e.message));
        })
        .catch((e) => setError(e.message));
    }, 700);
    return () => clearInterval(timer);
  }, [run?.id, run?.status]);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function launch() {
    await action(async () => {
      if (budget && (!Number.isFinite(Number(budget)) || Number(budget) <= 0))
        throw Error("Enter a positive soft budget or leave it empty.");
      setRun(
        await api<Run>(
          "/runs",
          post({
            suiteId,
            modelIds: selected,
            budgetUsd: budget ? Number(budget) : null,
          }),
        ),
      );
      setPage("compare");
      setNotice("");
      await refresh();
    });
  }
  async function exportRun(format: "json" | "html", details = false) {
    if (!run) return;
    await action(async () => {
      const response = await fetch(
        `/api/runs/${run.id}/export?format=${format}&details=${details ? 1 : 0}`,
        {
          headers: accessToken
            ? { Authorization: `Bearer ${accessToken}` }
            : {},
        },
      );
      if (!response.ok) throw Error("Export failed");
      saveFile(
        await response.blob(),
        `prooflane-${run.id}.${format}`,
        format === "html" ? "text/html" : "application/json",
      );
    });
  }
  const suite = suites.find((s) => s.id === suiteId);
  const active = !!run && ["running", "queued"].includes(run.status);
  const finished =
    run?.results.filter((r) => !["running", "queued"].includes(r.status))
      .length ?? 0;
  const passed = run?.results.filter((r) => r.status === "passed").length ?? 0;
  const nav = [
    { id: "compare" as const, label: "Compare", icon: FlaskConical },
    { id: "models" as const, label: "Models", icon: Box },
    { id: "suites" as const, label: "Test suites", icon: Layers3 },
    { id: "history" as const, label: "Run history", icon: History },
  ];
  return (
    <ErrorContext.Provider value={error}>
      <div className="shell">
        <aside className="sidebar">
          <a className="brand" href="#" onClick={() => setPage("compare")}>
            <span className="brand-icon">
              <Layers3 size={22} />
            </span>
            prooflane<span className="brand-dot">.</span>
          </a>
          <div className="workspace">
            <span className="workspace-icon">P</span>
            <div>
              Personal workspace
              <small>
                <span className="online" /> Local storage
              </small>
            </div>
            <LockKeyhole size={14} />
          </div>
          <p className="nav-label">WORKSPACE</p>
          <nav>
            {nav.map((n) => (
              <button
                key={n.id}
                aria-label={n.label}
                className={page === n.id ? "nav active" : "nav"}
                onClick={() => setPage(n.id)}
              >
                <n.icon size={18} />
                {n.label}
                {n.id === "models" && (
                  <span className="nav-count">{models.length}</span>
                )}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="privacy">
              <ShieldCheck size={20} />
              <strong>Your models. Your evidence.</strong>
              <p>
                Workspace data stays here. Requests go only to your selected
                endpoints.
              </p>
            </div>
            <button className="nav" onClick={() => setTokenEdit(true)}>
              <Settings2 size={17} />
              Workspace access
            </button>
            <small className="version">
              Prooflane v0.1.0 <span>MIT</span>
            </small>
          </div>
        </aside>
        <div className="main">
          <header className="topbar">
            <div>
              Workspace <ChevronRight size={14} />
              <strong>{nav.find((n) => n.id === page)?.label}</strong>
            </div>
            <span className="local-pill">
              <span className="online" /> Local-first workspace
            </span>
          </header>
          <main>
            {error && (
              <div className="alert" role="alert">
                <span>{error}</span>
                <button aria-label="Dismiss error" onClick={() => setError("")}>
                  <X size={16} />
                </button>
              </div>
            )}
            {notice && (
              <div className="notice" role="status">
                {notice}
              </div>
            )}
            {page === "compare" && (
              <>
                <div className="page-heading">
                  <div>
                    <div className="eyebrow">EVALUATION STUDIO</div>
                    <h1>
                      Choose with evidence<span>.</span>
                    </h1>
                    <p>Compare your models on the tasks that matter to you.</p>
                  </div>
                  <span className="heading-mark">
                    <Activity size={32} />
                  </span>
                </div>
                <div className="intro-note">
                  <span className="demo-badge">QUICK START</span>
                  <span>
                    Try the demo models first. No API key, no setup, no cost.
                  </span>
                  <button
                    onClick={() => {
                      setSelected(
                        models
                          .filter((m) => m.provider === "demo")
                          .map((m) => m.id),
                      );
                      setSuiteId(
                        suites.find((s) => s.id === "suite-starter")?.id ??
                          suites[0]?.id ??
                          "",
                      );
                      setNotice(
                        "Demo selected. Click Run evaluation to start deterministic sample results.",
                      );
                    }}
                  >
                    Use demo <ArrowRight size={14} />
                  </button>
                </div>
                <section className="panel setup">
                  <div className="section-title">
                    <h2>
                      <span className="step">01</span> Configure your evaluation
                    </h2>
                    <span className="muted tiny">
                      Text models · Rule-based checks
                    </span>
                  </div>
                  <div className="setup-grid">
                    <div>
                      <label htmlFor="suite-select">TEST SUITE</label>
                      <select
                        id="suite-select"
                        value={suiteId}
                        onChange={(e) => setSuiteId(e.target.value)}
                      >
                        {suites.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <p className="field-hint">
                        {suite?.cases.length ?? 0} test cases <span>·</span>{" "}
                        {suite?.cases.reduce(
                          (n, c) => n + c.assertions.length,
                          0,
                        ) ?? 0}{" "}
                        assertions
                      </p>
                      <label htmlFor="budget">
                        SOFT BUDGET <span className="optional">optional</span>
                      </label>
                      <div className="money-input">
                        <span>$</span>
                        <input
                          id="budget"
                          value={budget}
                          onChange={(e) => setBudget(e.target.value)}
                          placeholder="No budget limit"
                          inputMode="decimal"
                        />
                      </div>
                      <p className="field-hint">
                        Stops before the next request. A request can exceed the
                        limit.
                      </p>
                    </div>
                    <div>
                      <div className="label-line">
                        <label>MODELS TO COMPARE</label>
                        <button
                          className="text-btn"
                          onClick={() => {
                            setPage("models");
                            setModelEdit({ ...blankModel });
                          }}
                        >
                          <Plus size={13} /> Add model
                        </button>
                      </div>
                      <div className="model-picker">
                        {models.map((m) => (
                          <label
                            className={`model-choice ${selected.includes(m.id) ? "selected" : ""}`}
                            key={m.id}
                          >
                            <input
                              type="checkbox"
                              checked={selected.includes(m.id)}
                              onChange={(e) =>
                                setSelected(
                                  e.target.checked
                                    ? [...selected, m.id]
                                    : selected.filter((id) => id !== m.id),
                                )
                              }
                            />
                            <span className="model-avatar">
                              <Box size={18} />
                            </span>
                            <span className="model-meta">
                              <strong>{m.name}</strong>
                              <small>
                                {m.provider === "demo"
                                  ? "Deterministic sample"
                                  : m.model}
                              </small>
                            </span>
                            <span
                              className={
                                m.provider === "demo" ? "tag demo" : "tag"
                              }
                            >
                              {m.provider === "demo"
                                ? "DEMO"
                                : m.provider.toUpperCase()}
                            </span>
                          </label>
                        ))}
                      </div>
                      {!models.length && (
                        <p className="muted">Add a model to begin.</p>
                      )}
                    </div>
                  </div>
                  <div className="setup-footer">
                    <span>
                      <ShieldCheck size={15} />{" "}
                      {selected.length * (suite?.cases.length ?? 0)} model
                      requests <span className="dot-separator">·</span>{" "}
                      Credentials stay on the server
                    </span>
                    <button
                      className="primary"
                      disabled={
                        busy ||
                        !suiteId ||
                        !selected.length ||
                        selected.length > 8
                      }
                      onClick={launch}
                    >
                      {busy ? (
                        <LoaderCircle size={16} className="spin" />
                      ) : (
                        <Play size={15} />
                      )}
                      Run evaluation
                    </button>
                  </div>
                </section>
                {run ? (
                  <section className="results">
                    <div className="results-heading">
                      <div>
                        <div className="eyebrow">EVALUATION RESULTS</div>
                        <h2>
                          {run.suite.name}{" "}
                          <span className={`status ${run.status}`}>
                            {run.status.replaceAll("_", " ")}
                          </span>
                        </h2>
                        <p className="muted tiny">
                          {new Date(run.createdAt).toLocaleString()} ·{" "}
                          {run.id.slice(0, 8)}
                          {run.models.some((m) => m.provider === "demo")
                            ? " · Includes simulated Demo data"
                            : ""}
                        </p>
                      </div>
                      <div className="button-row">
                        {active && (
                          <button
                            className="secondary"
                            disabled={busy}
                            onClick={() =>
                              action(async () => {
                                setRun(
                                  await api<Run>(
                                    `/runs/${run.id}/cancel`,
                                    post({}),
                                  ),
                                );
                                await refresh();
                              })
                            }
                          >
                            <Square size={13} />
                            Stop run
                          </button>
                        )}
                        <button
                          className="secondary"
                          onClick={() => exportRun("html")}
                          disabled={busy}
                        >
                          <ArrowDownToLine size={15} />
                          Metrics report
                        </button>
                      </div>
                    </div>
                    <div
                      className="progress"
                      aria-label={`${finished} of ${run.results.length} finished`}
                    >
                      <div
                        style={{
                          width: `${(finished / run.results.length) * 100}%`,
                        }}
                      />
                    </div>
                    <div className="progress-label">
                      <span>
                        {finished} / {run.results.length} completed
                      </span>
                      <span>{passed} passed</span>
                    </div>
                    <div className="scorecards">
                      {run.models.map((m) => {
                        const cells = run.results.filter(
                            (r) => r.modelId === m.id,
                          ),
                          p = cells.filter((r) => r.status === "passed").length;
                        const costs = cells.reduce(
                          (s, r) => s + (r.costUsd ?? 0),
                          0,
                        );
                        const unknown = cells.some(
                          (r) =>
                            [
                              "passed",
                              "failed",
                              "error",
                              "cancelled",
                              "interrupted",
                            ].includes(r.status) && r.costUsd === null,
                        );
                        const times = cells
                          .flatMap((r) =>
                            r.latencyMs === null ? [] : [r.latencyMs],
                          )
                          .sort((a, b) => a - b);
                        const pct = (n: number) =>
                          times.length
                            ? times[
                                Math.max(0, Math.ceil(times.length * n) - 1)
                              ]
                            : null;
                        return (
                          <article className="scorecard" key={m.id}>
                            <div className="scorecard-top">
                              <span className="model-avatar">
                                <Box size={18} />
                              </span>
                              <strong>{m.name}</strong>
                              <span className="tag">
                                {m.provider === "demo"
                                  ? "SIMULATED"
                                  : m.provider}
                              </span>
                            </div>
                            <div className="score">
                              <span>
                                {Math.round((p / cells.length) * 100)}
                                <small>%</small>
                              </span>
                              <p>
                                pass rate
                                <small>
                                  {p} of {cells.length} cases
                                </small>
                              </p>
                            </div>
                            <div className="score-metrics">
                              <div>
                                <Clock3 size={13} /> P50 / P95{" "}
                                <strong>
                                  {pct(0.5) ?? "—"} / {pct(0.95) ?? "—"} ms
                                </strong>
                              </div>
                              <div>
                                Known cost{" "}
                                <strong>
                                  {money(costs)}
                                  {unknown ? " + unknown" : ""}
                                </strong>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                    <div className="matrix-wrap">
                      <table className="matrix">
                        <thead>
                          <tr>
                            <th>
                              TEST CASE <span>{run.suite.cases.length}</span>
                            </th>
                            {run.models.map((m) => (
                              <th key={m.id}>
                                {m.name}
                                <small>{m.model}</small>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {run.suite.cases.map((c, i) => (
                            <tr key={c.id}>
                              <td>
                                <span className="case-index">
                                  {String(i + 1).padStart(2, "0")}
                                </span>
                                <div>
                                  <strong>{c.name}</strong>
                                  <small>
                                    {c.assertions.length} assertion
                                    {c.assertions.length > 1 ? "s" : ""}
                                  </small>
                                </div>
                              </td>
                              {run.models.map((m) => {
                                const r = run.results.find(
                                  (x) =>
                                    x.caseId === c.id && x.modelId === m.id,
                                )!;
                                return (
                                  <td key={m.id}>
                                    <details>
                                      <summary>
                                        <span
                                          className={`cell-status ${r.status}`}
                                        >
                                          {r.status === "passed" ? (
                                            <Check size={14} />
                                          ) : r.status === "running" ? (
                                            <LoaderCircle
                                              size={14}
                                              className="spin"
                                            />
                                          ) : r.status === "failed" ||
                                            r.status === "error" ? (
                                            <X size={14} />
                                          ) : (
                                            <Clock3 size={14} />
                                          )}{" "}
                                          {r.status}
                                        </span>
                                        <span className="cell-latency">
                                          {r.latencyMs !== null
                                            ? `${r.latencyMs} ms`
                                            : ""}
                                        </span>
                                      </summary>
                                      <div className="cell-detail">
                                        <p>
                                          <strong>Input</strong>
                                        </p>
                                        <pre>{c.prompt}</pre>
                                        <p>
                                          <strong>
                                            {r.error ? "Error" : "Output"}
                                          </strong>
                                        </p>
                                        <pre>
                                          {r.output || r.error || "Waiting…"}
                                        </pre>
                                        {r.checks.map((ch, j) => (
                                          <p
                                            key={j}
                                            className={
                                              ch.passed
                                                ? "check-ok"
                                                : "check-fail"
                                            }
                                          >
                                            {ch.passed ? "✓" : "×"} {ch.label}
                                          </p>
                                        ))}
                                        <p>
                                          Tokens: {r.inputTokens ?? "unknown"}{" "}
                                          in / {r.outputTokens ?? "unknown"} out
                                        </p>
                                        <p>
                                          Cost:{" "}
                                          {r.costUsd === null
                                            ? "unknown"
                                            : money(r.costUsd)}
                                        </p>
                                      </div>
                                    </details>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="export-footer">
                      <span>
                        <CircleHelp size={14} /> Expand a result for outputs,
                        checks and token usage.
                      </span>
                      <button
                        className="text-btn"
                        onClick={() => setShowDetail(!showDetail)}
                      >
                        Export full evidence <ChevronRight size={14} />
                      </button>
                    </div>
                    {!active && (
                      <div className="export-footer">
                        <span>
                          A new run uses the current saved model and suite
                          settings.
                        </span>
                        <button
                          className="text-btn"
                          onClick={() => {
                            if (
                              !suites.some((s) => s.id === run.suite.id) ||
                              run.models.some(
                                (m) =>
                                  !models.some(
                                    (current) => current.id === m.id,
                                  ),
                              )
                            ) {
                              setError(
                                "Some original models or the suite were deleted. Select replacements above.",
                              );
                              return;
                            }
                            setSuiteId(run.suite.id);
                            setSelected(run.models.map((m) => m.id));
                            setNotice(
                              "Current settings selected. Review the configuration above, then click Run evaluation to create a new run.",
                            );
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          Use current settings <ArrowRight size={14} />
                        </button>
                      </div>
                    )}
                    {showDetail && (
                      <div className="intro-note export-note">
                        <span>
                          Full exports include prompts and model outputs. Review
                          for private data before sharing.
                        </span>
                        <button onClick={() => exportRun("html", true)}>
                          Full HTML
                        </button>
                        <button onClick={() => exportRun("json", true)}>
                          Full JSON
                        </button>
                      </div>
                    )}
                  </section>
                ) : (
                  <div className="empty-state">
                    <div className="empty-icon">
                      <FlaskConical size={26} />
                    </div>
                    <h3>A little proof goes a long way.</h3>
                    <p>
                      Select a suite and models, then run your first evaluation.
                      <br />
                      Your comparison and detailed results will appear here.
                    </p>
                    <span className="empty-meta">
                      REPRODUCIBLE TESTS <span>✦</span> CLEARER DECISIONS
                    </span>
                  </div>
                )}
                <div className="bottom-note">
                  <ShieldCheck size={14} /> No telemetry. No account. Your
                  workspace is yours.
                </div>
              </>
            )}
            {page === "models" && (
              <>
                <PageHeading
                  eyebrow="MODEL CONNECTIONS"
                  title="Bring your own models."
                  text="Local or remote. One workspace to compare them."
                />
                <div className="toolbar">
                  <span>{models.length} configured models</span>
                  <button
                    className="primary"
                    onClick={() => setModelEdit({ ...blankModel })}
                  >
                    <Plus size={16} />
                    Add model
                  </button>
                </div>
                <div className="model-cards">
                  {models.map((m) => (
                    <article className="panel model-card" key={m.id}>
                      <div className="scorecard-top">
                        <span className="model-avatar">
                          <Box size={20} />
                        </span>
                        <h3>{m.name}</h3>
                        <span className="tag">{m.provider}</span>
                      </div>
                      <p className="mono">{m.model}</p>
                      <p className="muted endpoint">
                        {m.provider === "demo"
                          ? "Simulated outputs · no network requests"
                          : m.baseUrl}
                      </p>
                      <div className="card-bottom">
                        <small>
                          {m.apiKeyEnv
                            ? `Key from ${m.apiKeyEnv}`
                            : "No API key configured"}
                        </small>
                        <button
                          className="secondary"
                          onClick={() => setModelEdit({ ...m })}
                        >
                          Edit connection
                        </button>
                        <button
                          className="icon-btn danger"
                          aria-label={`Delete ${m.name}`}
                          onClick={() =>
                            action(async () => {
                              await api(`/models/${m.id}`, {
                                method: "DELETE",
                              });
                              await refresh();
                            })
                          }
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
                <p className="help-note">
                  OpenAI-compatible Base URLs include /v1. Ollama uses the
                  server root, e.g. http://127.0.0.1:11434. API keys are read
                  from server environment variables.
                </p>
              </>
            )}
            {page === "suites" && (
              <>
                <PageHeading
                  eyebrow="TEST LIBRARY"
                  title="Test what matters."
                  text="Turn your application's expectations into reusable checks."
                />
                <div className="toolbar">
                  <span>{suites.length} test suites</span>
                  <div className="button-row">
                    <label className="secondary file-button">
                      Import JSON
                      <input
                        type="file"
                        accept="application/json,.json"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f)
                            action(async () => {
                              if (f.size > 1024 * 1024)
                                throw Error("Import must be smaller than 1 MB");
                              const data = JSON.parse(await f.text());
                              const { id, ...rest } = data;
                              setSuiteEdit({
                                json: JSON.stringify(rest, null, 2),
                              });
                            });
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <button
                      className="primary"
                      onClick={() =>
                        setSuiteEdit({
                          json: JSON.stringify(blankSuite, null, 2),
                        })
                      }
                    >
                      <Plus size={16} />
                      New test suite
                    </button>
                  </div>
                </div>
                {suites.map((s) => (
                  <article className="panel suite-card" key={s.id}>
                    <div className="suite-card-icon">
                      <Layers3 size={23} />
                    </div>
                    <div className="suite-description">
                      <h3>{s.name}</h3>
                      <p>{s.description}</p>
                      <span>
                        {s.cases.length} cases ·{" "}
                        {s.cases.reduce((n, c) => n + c.assertions.length, 0)}{" "}
                        assertions
                      </span>
                    </div>
                    <div className="button-row">
                      <button
                        className="secondary"
                        onClick={() =>
                          saveFile(
                            JSON.stringify(clean(s), null, 2),
                            `${s.id}.json`,
                            "application/json",
                          )
                        }
                      >
                        <ArrowDownToLine size={14} />
                        JSON
                      </button>
                      <button
                        className="secondary"
                        onClick={() =>
                          setSuiteEdit({
                            id: s.id,
                            json: JSON.stringify(clean(s), null, 2),
                          })
                        }
                      >
                        Edit
                      </button>
                      <button
                        className="icon-btn danger"
                        aria-label={`Delete ${s.name}`}
                        onClick={() =>
                          action(async () => {
                            await api(`/suites/${s.id}`, { method: "DELETE" });
                            await refresh();
                          })
                        }
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </article>
                ))}
                <p className="help-note">
                  Rules: contains, equals, json, json_keys. Rules run locally
                  and never execute model-generated code.
                </p>
              </>
            )}
            {page === "history" && (
              <>
                <PageHeading
                  eyebrow="RUN ARCHIVE"
                  title="Keep the evidence."
                  text="Every run keeps a frozen copy of its models, cases and rules."
                />
                <div className="toolbar">
                  <span>{history.length} evaluation runs</span>
                  <button className="secondary" onClick={() => action(refresh)}>
                    Refresh
                  </button>
                </div>
                <div className="panel history-list">
                  {history.length ? (
                    history.map((h) => (
                      <button
                        className="history-row"
                        key={h.id}
                        onClick={() =>
                          action(async () => {
                            setRun(await api<Run>(`/runs/${h.id}`));
                            setPage("compare");
                          })
                        }
                      >
                        <span className="history-icon">
                          <FlaskConical size={18} />
                        </span>
                        <div>
                          <strong>{h.suiteName}</strong>
                          <small>
                            {new Date(h.createdAt).toLocaleString()} ·{" "}
                            {h.models.join(" vs ")}
                          </small>
                        </div>
                        <span className={`status ${h.status}`}>
                          {h.status.replaceAll("_", " ")}
                        </span>
                        <span className="history-score">
                          {h.passed}/{h.total}
                          <small>passed</small>
                        </span>
                        <ChevronRight size={18} />
                      </button>
                    ))
                  ) : (
                    <div className="empty-state">
                      <History size={28} />
                      <h3>No runs yet</h3>
                      <p>Your first evaluation will start the story.</p>
                    </div>
                  )}
                </div>
                {run && (
                  <p className="help-note">
                    To rerun with current settings, select the same suite and
                    models on Compare and create a new evaluation. Historical
                    results never change.
                  </p>
                )}
              </>
            )}
          </main>
        </div>
        {modelEdit && (
          <Modal
            title={
              modelEdit.id ? "Edit model connection" : "Add model connection"
            }
            onClose={() => setModelEdit(null)}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                action(async () => {
                  const { id, ...body } = modelEdit;
                  await api(`/models${id ? `/${id}` : ""}`, {
                    ...post(body),
                    method: id ? "PUT" : "POST",
                  });
                  setModelEdit(null);
                  await refresh();
                });
              }}
            >
              <div className="form-grid">
                <Field label="Display name">
                  <input
                    required
                    value={modelEdit.name}
                    onChange={(e) =>
                      setModelEdit({ ...modelEdit, name: e.target.value })
                    }
                  />
                </Field>
                <Field label="Protocol">
                  <select
                    value={modelEdit.provider}
                    onChange={(e) => {
                      const provider = e.target.value as Model["provider"];
                      setModelEdit({
                        ...modelEdit,
                        provider,
                        baseUrl:
                          provider === "ollama"
                            ? "http://127.0.0.1:11434"
                            : provider === "demo"
                              ? ""
                              : "https://api.openai.com/v1",
                        apiKeyEnv:
                          provider === "openai" ? "OPENAI_API_KEY" : "",
                      });
                    }}
                  >
                    <option value="openai">OpenAI compatible</option>
                    <option value="ollama">Ollama</option>
                    <option value="demo">Demo (simulated)</option>
                  </select>
                </Field>
                <Field label="Model identifier">
                  <input
                    required
                    placeholder="Exact model name from your provider"
                    value={modelEdit.model}
                    onChange={(e) =>
                      setModelEdit({ ...modelEdit, model: e.target.value })
                    }
                  />
                </Field>
                <Field label="Base URL">
                  <input
                    disabled={modelEdit.provider === "demo"}
                    required={modelEdit.provider !== "demo"}
                    value={modelEdit.baseUrl}
                    onChange={(e) =>
                      setModelEdit({ ...modelEdit, baseUrl: e.target.value })
                    }
                  />
                </Field>
                <Field label="API key environment variable">
                  <input
                    placeholder="MY_MODEL_API_KEY — never paste a key"
                    value={modelEdit.apiKeyEnv}
                    pattern="[A-Z_][A-Z0-9_]*|"
                    onChange={(e) =>
                      setModelEdit({ ...modelEdit, apiKeyEnv: e.target.value })
                    }
                  />
                </Field>
                {(
                  [
                    {
                      key: "temperature",
                      label: "Temperature",
                      min: 0,
                      max: 2,
                      step: 0.1,
                    },
                    {
                      key: "maxTokens",
                      label: "Max output tokens",
                      min: 1,
                      max: 32768,
                      step: 1,
                    },
                    {
                      key: "timeoutMs",
                      label: "Timeout (milliseconds)",
                      min: 1000,
                      max: 120000,
                      step: 1000,
                    },
                    {
                      key: "inputPrice",
                      label: "Input USD / million tokens",
                      min: 0,
                      max: 100000,
                      step: "any",
                    },
                    {
                      key: "outputPrice",
                      label: "Output USD / million tokens",
                      min: 0,
                      max: 100000,
                      step: "any",
                    },
                  ] as const
                ).map((f) => (
                  <Field key={f.key} label={f.label}>
                    <input
                      type="number"
                      required
                      min={f.min}
                      max={f.max}
                      step={f.step}
                      value={modelEdit[f.key]}
                      onChange={(e) =>
                        setModelEdit({
                          ...modelEdit,
                          [f.key]: Number(e.target.value),
                        })
                      }
                    />
                  </Field>
                ))}
              </div>
              <p className="help-note">
                Set prices yourself using your provider's current pricing. Zero
                means configured free. Unknown token usage remains unknown.
                Requests to remote endpoints transmit your prompts.
              </p>
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setModelEdit(null)}
                >
                  Cancel
                </button>
                <button className="primary" disabled={busy}>
                  Save connection
                </button>
              </div>
            </form>
          </Modal>
        )}
        {suiteEdit && (
          <Modal
            title={suiteEdit.id ? "Edit test suite" : "Create test suite"}
            wide
            onClose={() => setSuiteEdit(null)}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                action(async () => {
                  const body = JSON.parse(suiteEdit.json);
                  await api(
                    `/suites${suiteEdit.id ? `/${suiteEdit.id}` : ""}`,
                    { ...post(body), method: suiteEdit.id ? "PUT" : "POST" },
                  );
                  setSuiteEdit(null);
                  await refresh();
                });
              }}
            >
              <p className="help-note">
                Each case needs a unique id, name, prompt and at least one
                assertion. Supported types: contains, equals, json, json_keys
                (comma-separated top-level keys). Editing creates no model
                requests.
              </p>
              <label htmlFor="suite-json">SUITE JSON</label>
              <textarea
                id="suite-json"
                className="json-editor"
                spellCheck={false}
                value={suiteEdit.json}
                onChange={(e) =>
                  setSuiteEdit({ ...suiteEdit, json: e.target.value })
                }
              />
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setSuiteEdit(null)}
                >
                  Cancel
                </button>
                <button className="primary" disabled={busy}>
                  Save test suite
                </button>
              </div>
            </form>
          </Modal>
        )}
        {tokenEdit && (
          <Modal title="Workspace access" onClose={() => setTokenEdit(false)}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                accessToken = tokenDraft;
                sessionStorage.setItem("prooflane-token", tokenDraft);
                setTokenEdit(false);
                action(refresh);
              }}
            >
              <Field label="Workspace access token">
                <input
                  type="password"
                  autoComplete="off"
                  value={tokenDraft}
                  onChange={(e) => setTokenDraft(e.target.value)}
                />
              </Field>
              <p className="help-note">
                Only needed when PROOFLANE_TOKEN is configured on the server.
                Stored for this browser tab session. This is not a model API
                key.
              </p>
              <div className="modal-actions">
                <button className="primary">Connect workspace</button>
              </div>
            </form>
          </Modal>
        )}
        {busy && (
          <div className="working" role="status">
            <LoaderCircle size={16} className="spin" /> Working…
          </div>
        )}
      </div>
    </ErrorContext.Provider>
  );
}
function PageHeading({
  eyebrow,
  title,
  text,
}: {
  eyebrow: string;
  title: string;
  text: string;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
    </div>
  );
}
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const error = React.useContext(ErrorContext);
  const titleId = React.useId();
  useEffect(() => {
    const old = document.activeElement as HTMLElement;
    ref.current?.showModal();
    return () => {
      old?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`modal ${wide ? "wide" : ""}`}
      onCancel={onClose}
    >
      <div className="modal-heading">
        <h2 id={titleId}>{title}</h2>
        <button
          className="icon-btn"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      {children}
    </dialog>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
