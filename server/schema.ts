import { z } from "zod";
const text = z.string().trim().min(1).max(160);
export const modelSchema = z
  .object({
    name: text,
    provider: z.enum(["demo", "openai", "ollama"]),
    model: text,
    baseUrl: z.string().trim().max(1000).default(""),
    apiKeyEnv: z
      .string()
      .regex(/^$|^[A-Z_][A-Z0-9_]{0,99}$/)
      .default(""),
    temperature: z.number().min(0).max(2).default(0),
    maxTokens: z.number().int().min(1).max(32768).default(512),
    timeoutMs: z.number().int().min(1000).max(120000).default(30000),
    inputPrice: z.number().min(0).max(100000).default(0),
    outputPrice: z.number().min(0).max(100000).default(0),
  })
  .strict()
  .superRefine((m, ctx) => {
    if (m.provider !== "demo") {
      try {
        const url = new URL(m.baseUrl);
        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.search ||
          url.hash
        )
          throw Error();
      } catch {
        ctx.addIssue({
          code: "custom",
          path: ["baseUrl"],
          message:
            "Use an http(s) Base URL without credentials, query or fragment",
        });
      }
    }
  });
export const assertionSchema = z
  .object({
    type: z.enum(["contains", "equals", "json", "json_keys"]),
    value: z.string().max(2000).optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (a.type === "json_keys" && !a.value?.split(",").some((k) => k.trim()))
      ctx.addIssue({
        code: "custom",
        message: "Specify at least one JSON key",
      });
    if (a.type !== "json" && !a.value?.trim())
      ctx.addIssue({
        code: "custom",
        message: "This rule requires a non-empty value",
      });
  });
export const suiteSchema = z
  .object({
    name: text,
    description: z.string().max(2000).default(""),
    systemPrompt: z.string().max(20000).default(""),
    cases: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
            name: text,
            prompt: z.string().min(1).max(20000),
            assertions: z.array(assertionSchema).min(1).max(20),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (new Set(s.cases.map((c) => c.id)).size !== s.cases.length)
      ctx.addIssue({ code: "custom", message: "Case IDs must be unique" });
  });
export const runSchema = z
  .object({
    suiteId: z.string().max(100),
    modelIds: z.array(z.string().max(100)).min(1).max(8),
    budgetUsd: z.number().positive().max(10000).nullable().default(null),
  })
  .strict();
