import { expect, test } from "@playwright/test";
import { FIXTURE_PAYMENT_ID, FIXTURE_PAYOUT_TOKEN, FIXTURE_REVOKED_TOKEN, FIXTURE_VALID_TOKEN } from "../src/lib/portal/fixture";

test.use({ viewport: { width: 390, height: 844 } });

test("parent portal opens on a phone, shows a receipt, and offers the MoMo fallback", async ({ page }) => {
  await page.goto(`/p/${FIXTURE_VALID_TOKEN}`);
  await expect(page.getByRole("heading", { name: "Bright Future Academy" })).toBeVisible();
  await expect(page.getByText("SchoolLedger GH").first()).toBeVisible();
  await expect(page.locator('img[src="/brand/logo-192.png"]').first()).toBeVisible();
  await expect(page.getByText("Ama Owusu", { exact: true })).toBeVisible();
  await expect(page.getByText("Basic 2 · Term 1 · 2026/2027")).toBeVisible();
  await expect(page.getByText("Part paid")).toBeVisible();
  await expect(page.getByText("Yaa Owusu")).toHaveCount(0);
  await expect(page.getByText("0202002200")).toHaveCount(0);

  await page.getByRole("link", { name: "Receipt" }).first().click();
  await expect(page.getByRole("heading", { name: "Bright Future Academy" })).toBeVisible();
  await expect(page.getByText(`SLR-${FIXTURE_PAYMENT_ID}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Print or save PDF" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Share on WhatsApp" })).toBeVisible();

  await page.getByRole("link", { name: "Back to fee page" }).click();
  await page.getByRole("button", { name: "Show payment instructions" }).click();
  const fallback = page.getByTestId("momo-fallback");
  await expect(fallback).toBeVisible();
  await expect(fallback.getByText("0244123456")).toBeVisible();
  await expect(fallback.getByText("SLP-E2EAMA01")).toBeVisible();
  await expect(fallback.getByText("Or pay cash at Bright Future Academy and ask for a receipt.")).toBeVisible();
});

test("parent portal with a verified subaccount offers online Paystack checkout", async ({ page }) => {
  await page.goto(`/p/${FIXTURE_PAYOUT_TOKEN}`);
  await expect(page.getByRole("heading", { name: "Bright Future Academy" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pay online" })).toBeVisible();
  await expect(page.getByText("The money goes to the school's Paystack account, not to SchoolLedger.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay online" })).toBeVisible();
});

test("a revoked parent link shows the generic invalid page", async ({ page, request }) => {
  await page.goto(`/p/${FIXTURE_REVOKED_TOKEN}`);
  await expect(page.getByRole("heading", { name: "This link is not valid." })).toBeVisible();
  await expect(page.getByText("Ama Owusu")).toHaveCount(0);

  const view = await request.post("/api/portal/view", { data: { token: FIXTURE_REVOKED_TOKEN } });
  expect(view.status()).toBe(404);
  expect(await view.json()).toEqual({ error: "This link is not valid." });
  expect(view.headers()["cache-control"] ?? "").toContain("no-store");
  expect(view.headers()["x-robots-tag"]).toBe("noindex, nofollow");

  const missing = await request.post("/api/portal/view", { data: { token: "not-a-real-token" } });
  expect(missing.status()).toBe(404);
  expect(await missing.json()).toEqual({ error: "This link is not valid." });
});
