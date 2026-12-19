import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";

test("administrator enrollment and returning challenges keep codes local and confirm account identity", async () => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
      import {createRoot} from 'react-dom/client';
      import {AdminVerification} from '@/components/auth/admin-verification';
      createRoot(document.querySelector("main")).render(<AdminVerification accountId="fixture"
        factorIds={location.search ? ["existing"] : []} />);` },
    bundle: true, write: false, jsx: "automatic", platform: "browser",
    plugins: [{ name: "local-mfa", setup(builder) {
      builder.onResolve({ filter: /^@\/lib\/supabase\/client$/ }, () => ({ path: "client", namespace: "mock" }));
      builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: `
        export const getSupabaseClient=()=>({auth:{
          getUser:async()=>({data:{user:{id:location.search==='?changed'?'other':'fixture'}}}),
          mfa:{
            enroll:async()=>({data:{id:'new',totp:{qr_code:'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"></svg>'}}}),
            challengeAndVerify:async({factorId,code})=>code==='012345'&&factorId===(location.search?'existing':'new')
              ?{data:{user:{id:'fixture'}}}:{error:{message:'private diagnostic'}}
          }
        }});` }));
    } }],
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const requests: string[] = [];
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      requests.push(url.pathname + url.search);
      await route.fulfill({ contentType: "text/html", body: "<main></main>" });
    });
    for (const query of ["", "?returning", "?changed"]) {
      await page.goto("https://fixture.invalid/admin/verify" + query);
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      if (!query) {
        await page.getByRole("button", { name: "Set up authenticator" }).click();
        await expect(page.getByRole("img")).toBeVisible();
      } else {
        await expect(page.getByRole("img")).toHaveCount(0);
      }
      const code = page.getByLabel("Six-digit code from your authenticator app");
      const verify = page.getByRole("button", { name: "Verify and continue" });
      await code.fill("123");
      await expect(verify).toBeDisabled();
      await code.fill("111111");
      await verify.click();
      await expect(page.getByRole("alert")).toContainText(query === "?changed" ? "session changed" : "fresh code");
      await expect(code).toHaveValue("");
      assert.doesNotMatch(await page.locator("main").innerText(), /private diagnostic/);
      if (query === "?changed") continue;
      await code.fill("012345");
      await verify.click();
      await page.waitForURL("https://fixture.invalid/admin/dashboard");
    }
    assert.deepEqual(requests, ["/admin/verify", "/admin/dashboard", "/admin/verify?returning",
      "/admin/dashboard", "/admin/verify?changed"]);
  } finally {
    await browser.close();
  }
});
