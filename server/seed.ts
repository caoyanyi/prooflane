import type { Model, Suite } from "../shared/types.js";
export const starterSuite: Suite = {
  id: "suite-starter",
  name: "Everyday reliability",
  description:
    "Six small checks for instruction following, extraction and structured output. Demo results are simulated.",
  systemPrompt:
    "Follow the user instructions precisely. Return only the requested answer.",
  cases: [
    {
      id: "capital",
      name: "Short factual answer",
      prompt: "What is the capital of France? Answer with one word.",
      assertions: [{ type: "equals", value: "Paris" }],
    },
    {
      id: "json",
      name: "Structured extraction",
      prompt:
        "Return JSON for a person named Ada, age 36. Use keys name and age.",
      assertions: [{ type: "json" }, { type: "json_keys", value: "name,age" }],
    },
    {
      id: "translate",
      name: "Chinese translation",
      prompt: "Translate hello into Chinese. Return only the translation.",
      assertions: [{ type: "contains", value: "你好" }],
    },
    {
      id: "math",
      name: "Exact calculation",
      prompt: "Compute 17 * 23. Return only the integer.",
      assertions: [{ type: "equals", value: "391" }],
    },
    {
      id: "sentiment",
      name: "Label classification",
      prompt:
        "Classify: I loved this product. Return exactly POSITIVE or NEGATIVE.",
      assertions: [{ type: "equals", value: "POSITIVE" }],
    },
    {
      id: "list",
      name: "JSON array",
      prompt:
        "Return a valid JSON array with the colors red and blue, without markdown.",
      assertions: [{ type: "json" }, { type: "contains", value: "red" }],
    },
  ],
};
export const demoModels: Model[] = [
  {
    id: "demo-precise",
    name: "Precise · Demo",
    provider: "demo",
    model: "precise",
    baseUrl: "",
    apiKeyEnv: "",
    temperature: 0,
    maxTokens: 512,
    timeoutMs: 30000,
    inputPrice: 0,
    outputPrice: 0,
  },
  {
    id: "demo-quick",
    name: "Quick · Demo",
    provider: "demo",
    model: "quick",
    baseUrl: "",
    apiKeyEnv: "",
    temperature: 0,
    maxTokens: 512,
    timeoutMs: 30000,
    inputPrice: 0,
    outputPrice: 0,
  },
];
