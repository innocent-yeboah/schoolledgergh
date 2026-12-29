import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

const DEMO = "http://localhost:3001";

test("bursar can preview and commit a student CSV on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${DEMO}/login`);
  await page.getByRole("button", { name: "Try the school demo" }).click();
  await expect(page.getByText("6 on the roll")).toBeVisible();
  await page.goto(`${DEMO}/app/students`);
  await page.getByRole("link", { name: "Import CSV or Excel" }).click();
  await expect(page.getByRole("heading", { name: "Import students" })).toBeVisible();
  await page.getByRole("button", { name: "Load sample roll" }).click();
  await expect(page.getByText("Ready to import").first()).toBeVisible();
  await page.getByRole("button", { name: "Import ready rows" }).click();
  await expect(page.getByText(/Imported \d+ student/)).toBeVisible();
  await page.goto(`${DEMO}/app/students`);
  await expect(page.getByText("Ama Serwaa Owusu")).toBeVisible();
});

test("viewer cannot record a payment", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${DEMO}/login`);
  await page.getByRole("button", { name: "Try the school demo" }).click();
  await expect(page.getByText("6 on the roll")).toBeVisible();
  await page.goto(`${DEMO}/app/staff`);
  await page.getByRole("button", { name: "Viewer / Accountant" }).click();
  await page.goto(`${DEMO}/app/fees`);
  await expect(page.getByText("Viewer login: you can review and export payments, but you cannot record or void them.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0);
});

test("ghana fixture is present for import mapping", async () => {
  const csv = readFileSync(path.join(process.cwd(), "tests/fixtures/students/ghana-roll.csv"), "utf8");
  expect(csv).toContain("JHS 1");
  expect(csv).toContain("+233244001122");
});
