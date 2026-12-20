import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type * as Search from "../app/search/page";
import { loadServerModule } from "./helpers/server-module";

async function render(query: Record<string, string>, failure: "lookup" | "search" | null = null) {
  const state = {
    failure,
    page: 0,
    saved: [] as string[],
    rated: [] as string[],
    saveProps: null as null | { isSaved: boolean; returnPath: string },
  };
  const page = await loadServerModule<typeof Search>("app/search/page.tsx", {
    "next/link": "export default function Link({children}) {return children}",
    "next/form": "export default function Form() {return null}",
    "@/components/providers/provider-location-search-fields": "export const ProviderLocationSearchFields=()=>null",
    "@/components/providers/save-provider-button": "export function SaveProviderButton(props){state.saveProps=props;return null}",
    "@/lib/abuse/location": "export class LocationAdmissionError extends Error{} export async function admitLocationSearch(){}",
    "@/lib/auth/session": "export const getCurrentProfile=async()=>({id:'customer',role:'user'})",
    "@/lib/saved-providers": "export async function getSavedProviderIds(user,ids){if(user!=='customer') throw Error();state.saved=ids;return new Set(ids)}",
    "@/lib/supabase/server": `
      export function getServerSupabaseClient() {
        return {
          from() {
            return { select(){ return this }, eq(){ return this },
              order(){ return {data:[],error:state.failure==='lookup'} } };
          },
          async rpc(name,args) {
            if (name==='get_provider_rating_summaries') {
              state.rated=args.target_provider_profile_ids;
              return {data:[{provider_profile_id:'listing',average_rating:4.5,rating_count:2}]};
            }
            if (name!=='search_provider_directory') throw Error('unexpected call');
            state.page=args.page_number;
            if (state.failure==='search') return {error:{message:'private database failure'}};
            return {data:[{id:'listing',slug:'business',business_name:'Business',total_count:21,
              language_ids:[],specialty_ids:[],service_region_ids:[],accept_new_inquiries:true}]};
          }
        };
      }`,
  }, { state, process: { env: { NODE_ENV: "production" } } });
  const output = renderToStaticMarkup(await page.default({ searchParams: Promise.resolve(query) }));
  return { output, state };
}

test("a signed-in directory page keeps the query and requests saved and rating state only for its cards", async () => {
  const { output, state } = await render({ q: "buyer & seller", page: "2", ignored: "discard" });
  assert.equal(state.page, 2);
  assert.equal(state.saveProps?.returnPath, "/search?q=buyer+%26+seller&page=2");
  assert.equal(state.saveProps?.isSaved, true);
  assert.deepEqual([...state.saved], ["listing"]);
  assert.deepEqual([...state.rated], ["listing"]);
  assert.match(output, /4\.5 \(2 reviews\)/);
  assert.match(output, /21 providers available/);
  assert.match(output, /Page 2 of 2/);
});

test("invalid page numbers never reach the RPC as offsets", async () => {
  for (const page of ["0", "-2", "1.5", "1e2", "2147483648"]) {
    const { state } = await render({ page });
    assert.equal(state.page, 1);
    assert.equal(state.saveProps?.returnPath, "/search");
  }
});

test("failed lookups do not broaden results and RPC errors are distinct from no matches", async () => {
  for (const failure of ["lookup", "search"] as const) {
    const { output, state } = await render({ category: "agent" }, failure);
    assert.equal(state.page, failure === "lookup" ? 0 : 1);
    assert.match(output, /Search unavailable/);
    assert.doesNotMatch(output, /No providers found|0 providers available|private database failure/);
    assert.equal(state.saveProps, null);
  }
});
