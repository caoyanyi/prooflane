import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { starterSuite } from "./seed.js";
import type { Model, Suite, TestCase } from "../shared/types.js";
export interface Completion {
  output: string;
  inputTokens: number | null;
  outputTokens: number | null;
}
function forbiddenIp(address: string) {
  let ip = address.toLowerCase().replace(/^\[|\]$/g, "");
  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
    if (!ip.includes(".")) {
      const groups = ip.split(":");
      if (groups.length === 2) {
        const n = parseInt(groups[0], 16) * 65536 + parseInt(groups[1], 16);
        ip = [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
      }
    }
  }
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      (a === 169 && b === 254) ||
      a >= 224 ||
      ip === "100.100.100.200"
    );
  }
  return ip === "::" || /^fe[89ab]/.test(ip) || ip.startsWith("ff");
}
export async function validateEndpoint(raw: string) {
  const url = new URL(raw);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error("Invalid Base URL");
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (
    ["metadata.google.internal", "metadata.goog"].includes(
      hostname.toLowerCase(),
    )
  )
    throw Error("Metadata endpoints are blocked");
  const addresses = isIP(hostname)
    ? [{ address: hostname }]
    : await lookup(hostname, { all: true });
  if (!addresses.length || addresses.some((a) => forbiddenIp(a.address)))
    throw Error("Metadata, link-local and multicast endpoints are blocked");
  return url;
}
function tokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}
async function limitedJson(response: Response) {
  if (!response.ok) {
    await response.body?.cancel();
    throw Error(`Provider returned HTTP ${response.status}`);
  }
  const reader = response.body?.getReader();
  if (!reader) throw Error("Provider returned an empty response");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2 * 1024 * 1024) {
        await reader.cancel();
        throw Error("Provider response exceeded 2 MB");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    reader.releaseLock();
  }
}
export async function complete(
  model: Model,
  suite: Suite,
  test: TestCase,
  signal: AbortSignal,
): Promise<Completion> {
  if (model.provider === "demo") {
    await delay(model.model === "quick" ? 110 : 240, undefined, { signal });
    const answers: Record<string, string> = {
      capital: "Paris",
      json: '{"name":"Ada","age":36}',
      translate: "你好",
      math: "391",
      sentiment: "POSITIVE",
      list: '["red","blue"]',
    };
    const fixture = starterSuite.cases.some(
      (c) => c.id === test.id && c.prompt === test.prompt,
    );
    const output = !fixture
      ? "Demo fixture unavailable. Connect a real model for custom cases."
      : model.model === "quick" && ["json", "math"].includes(test.id)
        ? test.id === "json"
          ? "Ada is 36 years old."
          : "390"
        : (answers[test.id] ??
          "Demo fixture unavailable. Connect a real model for custom cases.");
    return {
      output,
      inputTokens: Math.ceil(test.prompt.length / 4),
      outputTokens: Math.ceil(output.length / 4),
    };
  }
  signal.throwIfAborted();
  await validateEndpoint(model.baseUrl);
  signal.throwIfAborted();
  const key = model.apiKeyEnv ? process.env[model.apiKeyEnv] : undefined;
  if (model.apiKeyEnv && !key)
    throw Error("Configured API key environment variable is missing");
  const messages = [
    ...(suite.systemPrompt
      ? [{ role: "system", content: suite.systemPrompt }]
      : []),
    { role: "user", content: test.prompt },
  ];
  const path = model.provider === "ollama" ? "/api/chat" : "/chat/completions";
  const body =
    model.provider === "ollama"
      ? {
          model: model.model,
          messages,
          stream: false,
          options: {
            temperature: model.temperature,
            num_predict: model.maxTokens,
          },
        }
      : {
          model: model.model,
          messages,
          stream: false,
          temperature: model.temperature,
          max_tokens: model.maxTokens,
        };
  const response = await fetch(model.baseUrl.replace(/\/$/, "") + path, {
    method: "POST",
    redirect: "error",
    signal,
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await limitedJson(response);
  const output =
    model.provider === "ollama"
      ? data.message?.content
      : data.choices?.[0]?.message?.content;
  if (typeof output !== "string")
    throw Error("Provider returned no text content");
  return {
    output,
    inputTokens: tokenCount(
      model.provider === "ollama"
        ? data.prompt_eval_count
        : data.usage?.prompt_tokens,
    ),
    outputTokens: tokenCount(
      model.provider === "ollama"
        ? data.eval_count
        : data.usage?.completion_tokens,
    ),
  };
}
