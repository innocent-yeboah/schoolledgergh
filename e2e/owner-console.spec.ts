import { expect, test } from "@playwright/test";

const pages = ["/admin", "/admin/schools", "/admin/schools/demo-bright", "/admin/activity", "/admin/health"];
const apis = ["/api/admin/overview", "/api/admin/console/schools", "/api/admin/activity", "/api/admin/health", "/api/admin/schools/demo-bright"];

test("unsigned visitors cannot open the owner console", async ({ page, request }) => {
  for (const path of pages) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login\/?$/);
  }
  for (const path of apis) {
    const response = await request.get(path);
    expect(response.status()).toBe(401);
  }
});

test("a school demo session cannot open the owner console", async ({ page }) => {
  await page.context().addCookies([{ name: "slgh_mode", value: "school", url: "http://127.0.0.1:3000" }]);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login\/?$/);
  await page.goto("/admin/activity");
  await expect(page).toHaveURL(/\/login\/?$/);
});

test.describe("demo owner console", () => {
  test.use({ baseURL: "http://localhost:3001" });

  test("an admin demo session can open every console screen", async ({ page }) => {
    await page.context().addCookies([{ name: "slgh_mode", value: "admin", url: "http://localhost:3001" }]);
    await page.goto("/admin");
    await expect(page.getByText("Owner console")).toBeVisible();
    await expect(page.getByText("Collections", { exact: true })).toBeVisible();
    await page.goto("/admin/schools");
    await expect(page.getByRole("link", { name: "Bright Future Academy" }).first()).toBeVisible();
    await page.goto("/admin/schools/demo-bright");
    await expect(page.getByRole("heading", { name: "Bright Future Academy" })).toBeVisible();
    await expect(page.getByText("Read-only")).toBeVisible();
    await page.goto("/admin/activity");
    await expect(page.getByLabel("Search activity")).toBeVisible();
    await page.goto("/admin/health");
    await expect(page.getByText("Paystack keys present")).toBeVisible();
    await expect(page.getByText("Yes or no only. Secret values are never shown.")).toBeVisible();
  });

  test("a school demo session is sent back to the school app", async ({ page }) => {
    await page.context().addCookies([{ name: "slgh_mode", value: "school", url: "http://localhost:3001" }]);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/app\/?$/);
    await page.goto("/admin/health");
    await expect(page).toHaveURL(/\/app\/?$/);
  });
});
