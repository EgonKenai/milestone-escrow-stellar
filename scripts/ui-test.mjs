// Full UI flow test with headless Chromium against the local server:
// generate accounts -> lock escrow (12s approval) -> wait -> claim -> screenshot.
import { chromium } from "playwright-core";
import { homedir } from "node:os";

const exe = `${homedir()}/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell`;
const base = process.env.BASE_URL || "http://localhost:18080";
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1100, height: 1400 } });
// This sandbox's egress proxy is not usable from Chromium, so forward the
// page's external (Horizon/Friendbot) requests through Node's fetch.
await page.route(/horizon-testnet\.stellar\.org|friendbot\.stellar\.org/, async (route) => {
  const req = route.request();
  try {
    const res = await fetch(req.url(), {
      method: req.method(),
      headers: req.headers(),
      body: req.method() === "GET" ? undefined : req.postData(),
    });
    await route.fulfill({
      status: res.status,
      contentType: res.headers.get("content-type") || "application/json",
      body: Buffer.from(await res.arrayBuffer()),
    });
  } catch (e) {
    await route.abort("failed");
  }
});
page.on("console", (m) => console.log("[browser]", m.type(), m.text()));
page.on("pageerror", (e) => console.log("[pageerror]", e.message));

await page.goto(base, { waitUntil: "networkidle" });
await page.click("#btnAccounts");
await page.waitForFunction(
  () => document.getElementById("acctStatus").textContent.includes("Funded"),
  { timeout: 90000 },
);
console.log("accounts funded:", await page.textContent("#clientAddr"));

await page.selectOption("#fPreset", "custom");
await page.fill("#fDelay", "0.2"); // 12 seconds
await page.fill("#fReclaim", "30");
await page.fill("#fAmount", "100");
await page.click("#btnCreate");
await page.waitForFunction(
  () => document.getElementById("createStatus").textContent.includes("Locked"),
  { timeout: 90000 },
);
console.log("escrow locked");
await page.screenshot({ path: "docs/screenshot-locked.png", fullPage: true });

await page.waitForFunction(
  () => {
    const b = document.querySelector('button[data-act="freelancer"]');
    return b && !b.disabled;
  },
  { timeout: 120000 },
);
console.log("claim window open");
await page.click('button[data-act="freelancer"]');
await page.waitForFunction(
  () => document.getElementById("log").textContent.includes("Claimed by freelancer"),
  { timeout: 90000 },
);
console.log("claimed via UI");
await page.waitForTimeout(1500);
await page.screenshot({ path: "docs/screenshot-claimed.png", fullPage: true });
console.log("--- activity log ---");
console.log(await page.textContent("#log"));
console.log("freelancer balance:", await page.textContent("#freelancerBal"));
await browser.close();
console.log("UI TEST PASS");
