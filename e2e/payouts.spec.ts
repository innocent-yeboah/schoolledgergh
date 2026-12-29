import { expect, test } from "@playwright/test";

const DEMO = "http://localhost:3001";

test("owner can set up a demo payout account on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${DEMO}/login`);
  await page.getByRole("button", { name: "Try the school demo" }).click();
  await expect(page.getByText("6 on the roll")).toBeVisible();
  await page.goto(`${DEMO}/app/settings`);
  await expect(page.getByText("Online fee payouts")).toBeVisible();
  await expect(page.getByText("Status: Not set")).toBeVisible();
  await page.getByLabel("Settlement bank").selectOption("040100");
  await page.getByLabel("Account number").fill("0123456047");
  await page.getByRole("button", { name: "Check account name" }).click();
  await expect(page.getByText("BRIGHT FUTURE ACADEMY", { exact: true })).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Save payout account" }).click();
  await expect(page.getByText("Status: Verified")).toBeVisible();
  await expect(page.getByText("******6047")).toBeVisible();
});

test("a viewer can see payout status but cannot change it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${DEMO}/login`);
  await page.getByRole("button", { name: "Try the school demo" }).click();
  await expect(page.getByText("6 on the roll")).toBeVisible();
  await page.goto(`${DEMO}/app/staff`);
  await page.getByRole("button", { name: "Viewer / Accountant" }).click();
  await page.goto(`${DEMO}/app/settings`);
  await expect(page.getByText("Only the owner can change the payout account. You can see the current status.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save payout account" })).toHaveCount(0);
});
