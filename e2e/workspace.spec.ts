import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
test("a developer can edit a model and suite, evaluate, inspect, export and reload evidence", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Choose with evidence." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Models", exact: true }).click();
  await page.getByRole("button", { name: "Add model", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Display name").fill("Browser fixture");
  await dialog.getByLabel("Protocol").selectOption("demo");
  await dialog.getByLabel("Model identifier").fill("precise");
  await dialog.getByRole("button", { name: "Save connection" }).click();
  await expect(
    page.getByRole("heading", { name: "Browser fixture" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Test suites", exact: true }).click();
  await page.getByRole("button", { name: "New test suite" }).click();
  const suite = {
    name: "Browser smoke suite",
    description: "Original minimal fixture",
    systemPrompt: "Answer precisely.",
    cases: [
      {
        id: "capital",
        name: "Capital check",
        prompt: "What is the capital of France? Answer with one word.",
        assertions: [{ type: "equals", value: "Paris" }],
      },
    ],
  };
  await dialog
    .getByLabel("SUITE JSON")
    .fill(JSON.stringify({ ...suite, cases: [] }));
  await dialog.getByRole("button", { name: "Save test suite" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("SUITE JSON").fill(JSON.stringify(suite));
  await dialog.getByRole("button", { name: "Save test suite" }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page
    .getByLabel("TEST SUITE", { exact: true })
    .selectOption({ label: "Browser smoke suite" });
  await page.getByRole("button", { name: "Run evaluation" }).click();
  await expect(page.locator(".results .status")).toHaveText("completed", {
    timeout: 15000,
  });
  await expect(page.locator(".matrix .cell-status").first()).toHaveText(
    "passed",
  );
  await page.locator(".matrix summary").first().click();
  await expect(page.locator(".cell-detail").first()).toContainText("Paris");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Metrics report" }).click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(readFileSync(path!, "utf8")).toContain("Metrics-only export");
  await page.reload();
  await page.getByRole("button", { name: "Run history" }).click();
  await page.locator(".history-row").first().click();
  await expect(page.locator(".results .status")).toHaveText("completed");
  expect(errors).toEqual([]);
  await page.getByRole("button", { name: "Models", exact: true }).click();
  await page
    .getByRole("button", { name: "Delete Browser fixture", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Browser fixture" }),
  ).not.toBeVisible();
});
test("starter demo renders on desktop and mobile with no external network dependencies", async ({
  page,
}) => {
  const external: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("http://127.0.0.1:4142")) external.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Use demo", exact: true }).click();
  await page.getByRole("button", { name: "Run evaluation" }).click();
  await expect(page.locator(".results .status")).toHaveText("completed", {
    timeout: 15000,
  });
  await expect(page.locator(".matrix tbody tr")).toHaveCount(6);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.screenshot({
    path: process.env.PROOFLANE_PREVIEW_PATH ?? "docs/preview.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/mobile.png", fullPage: true });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(external).toEqual([]);
});
