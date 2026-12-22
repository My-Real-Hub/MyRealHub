import { expect, test } from "./fixtures";

const tile = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");

// This probe can target the released public site using E2E_BASE_URL. It never
// sends tile or geocoder traffic, logs in, submits a form or changes hosted data.
// Real imagery and real address matching remain a separate owner browser check.
test("map deployment serves origin-only tiles and recovers from a controlled outage", async ({ page, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "One deployment probe; mobile outage layout is covered separately.");
  expect(baseURL).toBeTruthy();
  const target = new URL(baseURL!);
  expect(target.username + target.password + target.search + target.hash).toBe("");
  expect(target.pathname).toBe("/");
  expect(target.protocol === "https:" || (target.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname))).toBe(true);

  let blocked = false;
  let geocoderRequests = 0;
  const requests: { url: string; referer: string; policy: string }[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Intercept every foreign resource, including a mistaken provider override.
  // Same-origin app assets/read requests continue normally; no key is needed.
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === target.origin) {
      if (url.pathname === "/api/location/resolve") {
        geocoderRequests++;
        await route.abort();
      } else await route.continue();
      return;
    }
    if (url.origin === "https://tile.openstreetmap.org") {
      const headers = await request.allHeaders();
      requests.push({ url: url.href, referer: headers.referer ?? "", policy: blocked ? "outage" : "healthy" });
      await route.fulfill(blocked
        ? { status: 403, contentType: "text/plain", body: "Controlled deployment test outage" }
        : { contentType: "image/png", body: tile });
      return;
    }
    await route.abort();
  });

  const response = await page.goto("/search?q=r12-map-deployment-check");
  expect(response?.status()).toBe(200);
  expect(response?.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(new URL(page.url()).origin).toBe(target.origin);
  const loaded = page.getByRole("status").filter({ hasText: "Map loaded." });
  await expect(loaded).toHaveText("Map loaded.");
  expect(requests.some((request) => request.policy === "healthy")).toBe(true);
  const credits = page.locator(".leaflet-control-attribution");
  await expect(credits.getByRole("link", { name: "OpenStreetMap", exact: true })).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
  await expect(credits.getByRole("link", { name: "Geoapify", exact: true })).toHaveAttribute("href", "https://www.geoapify.com/");
  await expect(page.locator(".leaflet-tile").first()).toHaveAttribute("referrerpolicy", "strict-origin");
  expect(geocoderRequests).toBe(0);

  blocked = true;
  await page.reload();
  const unavailable = page.getByRole("status").filter({ hasText: "The map is temporarily unavailable." });
  await expect(unavailable).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom map in" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "OpenStreetMap", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Geoapify", exact: true })).toBeVisible();
  const address = page.getByRole("combobox", { name: "Address or postal code" });
  await page.getByRole("button", { name: "Use address search", exact: true }).click();
  await expect(address).toBeFocused();
  // Below the autocomplete threshold: preserve an edit without invoking a real
  // geocoder, quota admission or region-filtered server request on the target.
  await address.fill("R");
  await expect(page.getByRole("button", { name: "Search providers", exact: true }).first()).toBeEnabled();
  await page.locator('section[aria-labelledby="search-area-heading"]').screenshot({ path: testInfo.outputPath("deployment-map-outage.png") });
  blocked = false;
  await page.getByRole("button", { name: "Retry map", exact: true }).click();
  await expect(loaded).toHaveText("Map loaded.");
  await expect(address).toHaveValue("R");
  await expect(page.getByRole("searchbox", { name: "Keyword", exact: true })).toHaveValue("r12-map-deployment-check");
  await expect(page.locator(".leaflet-container")).toHaveCount(1);

  for (const request of requests) {
    const url = new URL(request.url);
    expect(url.origin).toBe("https://tile.openstreetmap.org");
    expect(url.pathname).toMatch(/^\/\d+\/\d+\/\d+\.png$/);
    expect(url.search).toBe("");
    expect(request.referer).toBe(target.origin + "/");
  }
  expect(requests.some((request) => request.policy === "outage")).toBe(true);
  expect(geocoderRequests).toBe(0);
  expect(errors).toEqual([]);
  await testInfo.attach("map-deployment-probe", { contentType: "application/json", body: Buffer.from(JSON.stringify({
    origin: target.origin, searchStatus: response?.status(), tileRequestsIntercepted: requests.length,
    publicReferrerPolicy: response?.headers()["referrer-policy"], originOnlyTileReferrers: true,
    creditsVisible: true, controlledOutageAndRetryPassed: true, addressEditRetained: true,
    liveTileRequests: 0, geocoderRequests, formsSubmitted: 0, realImageryVerified: false,
  }, null, 2)) });
});
