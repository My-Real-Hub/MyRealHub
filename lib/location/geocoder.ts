import "server-only";

import { admitGeocoderCall, LocationAdmissionError } from "@/lib/abuse/location";
import { readLimitedJson } from "@/lib/http/json";
import { parseGeoapifyFeatures } from "./geoapify-data";

function geocoderKey() {
  const key = process.env.GEOAPIFY_API_KEY?.trim() ?? "";
  if (key.length < 16 || key.length > 256 || /^(your-|placeholder)/i.test(key)) {
    throw new LocationAdmissionError();
  }
  return key;
}
async function fetchGeocoder(path: string, parameters: Record<string,string>) {
  // Fixed origin and no redirects keep credentials off arbitrary destinations.
  const url = new URL(path,"https://api.geoapify.com");
  url.search = new URLSearchParams({...parameters,lang:"en",format:"geojson",apiKey:geocoderKey()}).toString();
  await admitGeocoderCall();
  const response = await fetch(url,{
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000),
    headers:{Accept:"application/geo+json, application/json"},
  });
  if (response.status === 429) {
    const seconds = Number(response.headers.get("retry-after"));
    throw new LocationAdmissionError(Number.isInteger(seconds) && seconds >= 1 && seconds <= 86400 ? seconds : 60);
  }
  if (!response.ok) throw new LocationAdmissionError();
  return parseGeoapifyFeatures(await readLimitedJson(response,262144));
}
export function autocompleteAddress(query: string) {
  return fetchGeocoder("/v1/geocode/autocomplete",{text:query,filter:"countrycode:ca",limit:"8"});
}
export function reverseLocation(latitude: number,longitude: number) {
  return fetchGeocoder("/v1/geocode/reverse",{lat:String(latitude),lon:String(longitude),limit:"1"});
}

