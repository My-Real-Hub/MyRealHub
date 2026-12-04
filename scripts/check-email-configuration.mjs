import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import nodemailer from 'nodemailer';

// Prints configuration booleans, never credentials, addresses, tokens or raw
// transport errors. No network call unless explicitly passed --verify-smtp.
const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
try {
  require('@next/env').loadEnvConfig(root, false, { info() {}, error() {} });
} catch {
  console.error('Could not load the server environment.');
  process.exit(1);
}
const production = process.argv.includes('--production');
if (production) process.env.NODE_ENV = 'production';
const built = await build({ entryPoints: [root + 'lib/email/config.ts'], bundle: true, write: false, platform: 'node', format: 'cjs',
  plugins: [{ name: 'server-only-cli', setup(builder) {
    builder.onResolve({ filter: /^server-only$/ }, () => ({ path: 'server-only', namespace: 'server-cli' }));
    builder.onLoad({ filter: /.*/, namespace: 'server-cli' }, () => ({ contents: '', loader: 'js' }));
  } }],
});
const compiled = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(compiled, compiled.exports, require);
let baseUrl = '';
try { baseUrl = compiled.exports.getEmailAppBaseUrl(); } catch { /* Only report validity. */ }
const smtp = compiled.exports.getSmtpConfig();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';
const keyPresent = value => Boolean(value && !/^(your-|placeholder)/i.test(value));
const summary = {
  websiteUrlValid: Boolean(baseUrl),
  productionWebsiteMatchesMyRealHub: production ? baseUrl === 'https://myrealhub.ca' : null,
  smtpConfigurationValid: Boolean(smtp),
  serverServiceKeyPresent: keyPresent(serviceKey) && serviceKey !== publicKey,
  publicSupabaseConfigurationPresent: keyPresent(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? '') && keyPresent(publicKey),
  smtpConnectionAuthenticated: null,
};
let ready = summary.websiteUrlValid && (!production || summary.productionWebsiteMatchesMyRealHub)
  && summary.smtpConfigurationValid && summary.serverServiceKeyPresent && summary.publicSupabaseConfigurationPresent;
if (process.argv.includes('--verify-smtp')) {
  if (ready) {
    const transport = nodemailer.createTransport({ ...smtp, tls: { minVersion: 'TLSv1.2' }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
    try { summary.smtpConnectionAuthenticated = await transport.verify(); }
    catch { summary.smtpConnectionAuthenticated = false; }
    finally { transport.close(); }
    ready = ready && summary.smtpConnectionAuthenticated === true;
  } else {
    summary.smtpConnectionAuthenticated = false;
  }
}
console.log(JSON.stringify({ ...summary, ready }, null, 2));
if (!ready) process.exitCode = 1;
