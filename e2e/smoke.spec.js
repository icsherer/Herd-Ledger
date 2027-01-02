import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

const MAIN_TABS = [
  "Dashboard",
  "Animals",
  "Gestation",
  "Pastures",
  "Journal",
  "Expenses",
  "Ledger",
  "Tasks",
  "Weaning",
  "Hay & Forage",
  "Hay Production",
  "Settings",
];

function watchConsoleErrors(page) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("response", response => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  return errors;
}

function field(page, label) {
  return page.locator("label", { hasText: label }).locator("xpath=..").locator("input, select, textarea").first();
}

async function enterGuest(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue as Guest" }).click();
  await expect(page.getByText("You're using guest mode")).toBeVisible();
}

async function openTab(page, name) {
  await page.locator(".hl-nav-tab", { hasText: name }).click();
}

async function registerAnimal(page, name) {
  await openTab(page, "Animals");
  await page.getByRole("button", { name: "+ Register Animals" }).click();
  await field(page, "Name *").fill(name);
  await field(page, "Sex").selectOption("Cow");
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
}

test("guest smoke: herd, hay, money, and tasks", async ({ page }) => {
  const errors = watchConsoleErrors(page);
  await enterGuest(page);
  await expect(page.getByText("Total Animals")).toBeVisible();

  await registerAnimal(page, "Bessie");
  await page.getByText("Bessie", { exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await field(page, "Name *").fill("Bessie Mae");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("Bessie Mae").first()).toBeVisible();

  await openTab(page, "Gestation");
  await page.getByRole("button", { name: "+ Log Breeding" }).click();
  await field(page, "Animal (Dam) *").selectOption({ label: "Bessie Mae (Cattle)" });
  await field(page, "Breeding Date *").fill("2026-04-01");
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(page.getByRole("button", { name: "Active (1)" })).toBeVisible();

  await openTab(page, "Dashboard");
  await expect(page.getByText("Expecting")).toBeVisible();
  await expect(page.locator(".hl-dash-stat-value").nth(2)).toHaveText("1");

  await openTab(page, "Pastures");
  await page.getByRole("button", { name: "+ New Pasture" }).click();
  await field(page, "Pasture name").fill("North Field");
  await page.getByRole("button", { name: "Add Pasture" }).click();
  await expect(page.getByText("North Field")).toBeVisible();

  await openTab(page, "Hay & Forage");
  await page.getByRole("button", { name: "+ Log Delivery" }).click();
  await field(page, "Quantity (bales)").fill("20");
  await field(page, "Delivery Date").fill("2026-06-15");
  await expect(field(page, "Delivery Date")).toHaveValue("2026-06-15");
  await page.getByRole("button", { name: "Save Delivery" }).click();
  await expect(page.getByText("20", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: /Transaction History/ }).click();
  await expect(page.getByText("2026-06-15")).toBeVisible();

  await openTab(page, "Pastures");
  await page.getByRole("button", { name: /North Field/ }).click();
  await page.getByRole("button", { name: "Log Feed" }).click();
  await field(page, "Feed type").selectOption("Square Bale");
  await field(page, "Quantity").fill("3");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await openTab(page, "Hay & Forage");
  await expect(page.locator(".hl-hay-stat-value").first()).toHaveText("17");

  await openTab(page, "Hay Production");
  await page.getByRole("button", { name: "+ Record Harvest" }).click();
  await field(page, "Field name").fill("River Bottom");
  await field(page, "Harvest date").fill("2026-06-20");
  await field(page, "Bales produced").fill("12");
  await page.getByRole("button", { name: "Save Harvest" }).click();
  await page.locator(".hl-hay-year-select select").selectOption("2026");
  await expect(page.getByText("River Bottom")).toBeVisible();
  await expect(page.getByText("2026-06-20")).toBeVisible();
  await page.getByRole("button", { name: "Sell" }).click();
  await field(page, "Bales sold").fill("2");
  await field(page, "Buyer name").fill("County Sale Barn");
  await field(page, "Sale date").fill("2026-07-01");
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page.getByText("2 sold")).toBeVisible();

  await openTab(page, "Expenses");
  await page.getByRole("button", { name: "+ Add Expense" }).click();
  await field(page, "Amount ($) *").fill("42.50");
  await field(page, "Description").fill("Mineral tubs");
  await field(page, "Vendor / Payee").fill("Smith Feed Co.");
  await page.getByRole("button", { name: "Save Expense" }).click();
  await expect(page.getByText("Smith Feed Co.")).toBeVisible();

  await openTab(page, "Ledger");
  await page.getByLabel("Schedule F tax year").selectOption("2027");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export Schedule F CSV" }).click();
  const download = await downloadPromise;
  const csv = readFileSync(await download.path(), "utf8");
  expect(csv.split(/\r?\n/)[0]).toContain("Vendor");
  expect(csv).toContain("Smith Feed Co.");

  await openTab(page, "Tasks");
  await page.getByRole("button", { name: "+ Add Task" }).click();
  await field(page, "Task name *").fill("Check mineral");
  await field(page, "Recurring").selectOption("Weekly");
  await page.getByRole("button", { name: "Save Task" }).click();
  const taskRow = page.locator("div").filter({ hasText: /^Check mineral/ }).first();
  await expect(page.getByText("Check mineral").first()).toBeVisible();
  await taskRow.locator("input[type=checkbox]").click();
  await expect(page.getByText("Done")).toBeVisible();
  await expect(page.getByText("Check mineral")).toHaveCount(2);

  await openTab(page, "Animals");
  await page.getByText("Bessie Mae", { exact: true }).first().click();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Remove Animal" }).click();
  await expect(page.getByText("Bessie Mae")).toHaveCount(0);

  for (const tab of MAIN_TABS) {
    await openTab(page, tab);
    await expect(page.locator(".hl-page, .hl-dash-stats").first()).toBeVisible();
  }

  expect(errors, errors.join("\n")).toEqual([]);
});
