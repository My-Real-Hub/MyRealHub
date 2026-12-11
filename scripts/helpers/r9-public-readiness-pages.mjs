import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Same explicit framework-boundary approach as the completed R8 UI harness.
// Actual page components and local anonymous Supabase reads are used; unchanged
// authentication, client forms, map and Next transport are outside this story.
export async function startReadinessPages(root, anonymousClient) {
  globalThis.__r9PublicReadiness = { client: anonymousClient };
  const mocks = {
    'server-only': '',
    'next/link': "import React from 'react';export default ({href,children,prefetch,...props})=>React.createElement('a',{...props,href},children);",
    'next/image': "import React from 'react';export default ({src,alt,className,width,height,fill})=>React.createElement('img',{src:typeof src==='string'?src:src?.src,alt,className,width,height,style:fill?{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'cover'}:undefined});",
    'next/form': "import React from 'react';export default ({children,prefetch,...props})=>React.createElement('form',props,children);",
    'next/navigation': "export const notFound=()=>{const e=new Error('Not found');e.status=404;throw e;};export const redirect=()=>{throw Error('Unexpected redirect in anonymous readiness page');};",
    '@/lib/auth/session': 'export const getCurrentProfile=async()=>null;',
    '@/lib/supabase/server': 'export const getServerSupabaseClient=async()=>globalThis.__r9PublicReadiness.client;',
    '@/lib/supabase/client': 'export const getSupabaseConfig=()=>({supabaseUrl:"http://127.0.0.1:55821",supabaseAnonKey:"local"});export const getMissingSupabaseEnvVars=()=>[];',
    '@/lib/abuse/location': "export class LocationAdmissionError extends Error{};export const admitLocationSearch=async()=>{throw Error('Unexpected location admission in report/claims verification');};",
    '@/components/home/audience-tabs': 'export const AudienceTabs=()=>null;',
    '@/components/providers/provider-region-filter-fields': 'export const ProviderRegionFilterFields=()=>null;',
    '@/components/providers/provider-location-search-fields': 'export const ProviderLocationSearchFields=()=>null;',
    '@/components/providers/save-provider-button': 'export const SaveProviderButton=()=>null;',
    '@/components/providers/contact-provider-form': 'export const ContactProviderForm=()=>null;',
    '@/components/providers/provider-rating-form': 'export const ProviderRatingForm=()=>null;',
  };
  const result = await build({
    stdin: { contents: `export {default as home} from '@/app/page';
      export {default as search} from '@/app/search/page';
      export {default as provider} from '@/app/providers/[providerSlug]/page';
      export {default as support} from '@/app/support/page';
      export {default as terms} from '@/app/terms/page';`, loader: 'ts', resolveDir: root },
    bundle: true, write: false, platform: 'node', format: 'cjs', tsconfig: join(root, 'tsconfig.json'),
    external: ['react', 'react/*', 'react-dom', 'react-dom/*', '@supabase/supabase-js'],
    plugins: [{ name: 'explicit-local-readiness-boundaries', setup(builder) {
      builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: 'fixture' } : undefined);
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'js', contents: mocks[args.path], resolveDir: root }));
    } }],
  });
  const compiled = { exports: {} };
  new Function('require', 'module', 'exports', result.outputFiles[0].text)(createRequire(import.meta.url), compiled, compiled.exports);
  const pages = compiled.exports;
  const chunks = join(root, '.next/static/chunks');
  const css = (await Promise.all((await readdir(chunks)).filter(name => name.endsWith('.css')).map(name => readFile(join(chunks, name), 'utf8')))).join('\n')
    + '\n*{font-family:Arial,sans-serif!important}';
  const publicRoot = join(root, 'public');
  async function settle(node) {
    if (Array.isArray(node)) {
      // Normalizing JSX's static child arrays loses its internal validation
      // marker. Supply fixture keys rather than generating false source warnings.
      const children = await Promise.all(node.map(settle));
      return children.map((child, index) => React.isValidElement(child) && child.key === null
        ? React.cloneElement(child, { key: 'fixture-' + index }) : child);
    }
    if (!React.isValidElement(node)) return node;
    if (node.type === React.Suspense) return settle(node.props.children);
    if (typeof node.type === 'function' && node.type.constructor.name === 'AsyncFunction') return settle(await node.type(node.props));
    if (node.props.children !== undefined) return React.cloneElement(node, { children: await settle(node.props.children) });
    return node;
  }
  const errors = [];
  const server = createServer(async (request, response) => {
    try {
      if (request.method !== 'GET') { response.writeHead(405); response.end(); return; }
      const url = new URL(request.url, 'http://127.0.0.1');
      if (url.pathname === '/fixture.css') { response.setHeader('Content-Type', 'text/css'); response.end(css); return; }
      let element;
      if (url.pathname === '/') element = await pages.home();
      else if (url.pathname === '/search') element = await pages.search({ searchParams: Promise.resolve(Object.fromEntries(url.searchParams)) });
      else if (url.pathname === '/support') element = pages.support();
      else if (url.pathname === '/terms') element = pages.terms();
      else if (/^\/providers\/[a-z0-9-]+$/.test(url.pathname)) element = await pages.provider({ params: Promise.resolve({ providerSlug: url.pathname.split('/').at(-1) }) });
      else {
        const file = resolve(publicRoot, '.' + decodeURIComponent(url.pathname));
        const rel = relative(publicRoot, file);
        if (rel.startsWith('..') || isAbsolute(rel) || !(await stat(file)).isFile()) throw Object.assign(new Error('Not found'), { status: 404 });
        response.setHeader('Content-Type', /\.svg$/.test(file) ? 'image/svg+xml' : /\.png$/.test(file) ? 'image/png' : 'image/jpeg');
        response.end(await readFile(file)); return;
      }
      let markup = renderToStaticMarkup(await settle(element));
      if (!markup.includes('<main')) markup = '<main id="main-content">' + markup + '</main>';
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      response.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>MyRealHub local readiness verification</title><link rel="stylesheet" href="/fixture.css"></head><body>' + markup + '</body></html>');
    } catch (error) {
      const notFound = error.status === 404 || error.code === 'ENOENT';
      if (!notFound) errors.push(error.message);
      response.writeHead(notFound ? 404 : 500, { 'Content-Type': 'text/html' });
      response.end('<!doctype html><html lang="en"><head><title>MyRealHub</title></head><body><main><h1>Page not found</h1></main></body></html>');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`, errors,
    close: async () => { await new Promise(resolve => server.close(resolve)); delete globalThis.__r9PublicReadiness; },
  };
}
