import { build } from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

// Exercise actual server modules with explicit infrastructure substitutes.
// Each VM has its own process/console and never loads owner environment secrets.
export async function loadServerModule<T>(entry: string, mocks: Record<string, string>, context: Record<string, unknown>): Promise<T> {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const result = await build({
    entryPoints: [root + entry], bundle: true, write: false,
    platform: "node", format: "cjs", tsconfig: root + "tsconfig.json",
    plugins: [{ name: "explicit-test-infrastructure", setup(builder) {
      builder.onResolve({ filter: /.*/ }, args => {
        if (args.path === "server-only" || Object.hasOwn(mocks, args.path)) return { path: args.path, namespace: "fixture" };
      });
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", contents: mocks[args.path] ?? "" }));
    } }],
  });
  const compiled = { exports: {} };
  runInNewContext(result.outputFiles[0].text, { URL, URLSearchParams, ...context, module: compiled, exports: compiled.exports, require: createRequire(import.meta.url) });
  return compiled.exports as T;
}
