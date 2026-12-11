import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const paths = ["/privacy", "/terms", "/support"] as const;

// Fresh anonymous local contexts only. Abort external requests and unrelated
// Next Link prefetches before they can render data-backed routes or use quotas.
async function isolateInformationPage(page: Page) {
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    const local = ["127.0.0.1", "localhost"].includes(url.hostname);
    const allowedPath = (paths as readonly string[]).includes(url.pathname) ||
      url.pathname.startsWith("/_next/") || /\.(?:svg|png|jpg|webp|ico|woff2)$/.test(url.pathname);
    return local && allowedPath && ["GET", "HEAD"].includes(request.method())
      ? route.continue() : route.abort();
  });
}

for (const path of paths) {
  test(`public information ${path} is readable without login`, async ({ page }, testInfo) => {
    await isolateInformationPage(page);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator("main h1")).toHaveCount(1);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page).toHaveTitle(/MyRealHub/);
    await expect(page.locator("main time")).toHaveAttribute("datetime", "2026-12-11");
    await expect(page.locator("main")).toContainText("Ontario, Canada");
    await expect(page.locator("main").getByRole("link", { name: "myrealhub2026@gmail.com", exact: true })).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(results.violations.filter(v => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    if (path !== "/support") {
      await expect(page.locator("main")).toContainText("age of majority where");
      await expect(page.locator("main")).toContainText("Draft for review.");
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    }
    if (path === "/privacy") {
      const retention = page.locator("#retention");
      await expect(retention).toContainText("eligible after 24 hours");
      await expect(retention).toContainText("eligible 90 days after");
      await expect(retention).toContainText("seven days after delivery");
      await expect(retention).toContainText("remain subject to final review");
      await expect(retention).toContainText("preserving the other participant's conversation history");
    }
    expect(errors).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("page.png"), fullPage: true });
    await page.screenshot({ path: testInfo.outputPath("viewport.png") });
  });
}

test("public support and policy navigation work without an account or a simulated email submission", async ({ page }) => {
  await isolateInformationPage(page);
  await page.goto("/support");
  const main = page.locator("main");
  await expect(main.getByRole("heading", { name: "Support", exact: true })).toBeVisible();
  await expect(main).toContainText("Your request is sent only when you send that email");
  await expect(main.locator("form")).toHaveCount(0);

  const mailLinks = await main.locator('a[href^="mailto:"]').evaluateAll(links =>
    links.map(link => (link as HTMLAnchorElement).getAttribute("href")!));
  expect(mailLinks.length).toBeGreaterThan(5);
  const recipients = new Set<string>();
  const subjects = new Set<string>();
  for (const href of mailLinks) {
    const url = new URL(href);
    expect(url.protocol).toBe("mailto:");
    expect(url.pathname).toBe("myrealhub2026@gmail.com");
    recipients.add(url.pathname);
    subjects.add(url.searchParams.get("subject") || "");
    expect(url.searchParams.has("cc") || url.searchParams.has("bcc")).toBe(false);
    expect(url.searchParams.get("body")).toBeTruthy();
    expect(href).not.toContain("+");
  }
  expect(recipients.size).toBe(1);
  expect([...subjects].some(subject => /export/.test(subject))).toBe(true);
  expect([...subjects].some(subject => /deletion/.test(subject))).toBe(true);
  expect([...subjects].some(subject => /content report/.test(subject))).toBe(true);

  for (const [name, path] of [["Privacy Policy", "/privacy"], ["Terms of Service", "/terms"], ["Support", "/support"]] as const) {
    await page.getByRole("navigation", { name: "Footer navigation" }).getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(path + "$"));
    await expect(page.locator("main h1")).toHaveText(name);
    const anchors = await page.getByRole("navigation", { name: "On this page" })
      .locator('a[href^="#"]').evaluateAll(links => links.map(link => link.getAttribute("href")!.slice(1)));
    expect(anchors.length).toBeGreaterThan(3);
    for (const id of anchors) await expect(page.locator("main").locator(`[id="${id}"]`)).toHaveCount(1);
  }
});

