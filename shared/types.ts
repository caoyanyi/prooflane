export type Provider = "demo" | "openai" | "ollama";
export interface Model {
  id: string;
  name: string;
  provider: Provider;
  model: string;
  baseUrl: string;
  apiKeyEnv: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  inputPrice: number;
  outputPrice: number;
}
export interface Assertion {
  type: "contains" | "equals" | "json" | "json_keys";
  value?: string;
}
export interface TestCase {
  id: string;
  name: string;
  prompt: string;
  assertions: Assertion[];
}
export interface Suite {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  cases: TestCase[];
}
export interface Check {
  label: string;
  passed: boolean;
}
export type CellStatus =
  | "queued"
  | "running"
  | "passed"
  | "failed"
  | "error"
  | "cancelled"
  | "skipped"
  | "interrupted";
export type RunStatus =
  | "queued"
  | "running"
  | "completed"
  | "cancelled"
  | "budget_exceeded"
  | "interrupted";
export interface Result {
  modelId: string;
  caseId: string;
  status: CellStatus;
  output: string;
  error: string;
  latencyMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  checks: Check[];
}
export interface Run {
  id: string;
  createdAt: string;
  status: RunStatus;
  suite: Suite;
  models: Model[];
  budgetUsd: number | null;
  results: Result[];
}
export interface RunSummary {
  id: string;
  createdAt: string;
  status: RunStatus;
  suiteName: string;
  models: string[];
  total: number;
  finished: number;
  passed: number;
}
