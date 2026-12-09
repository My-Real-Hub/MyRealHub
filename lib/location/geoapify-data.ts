import { getPhotonCoordinates, type PhotonFeature } from "./photon-data";

export function parseGeoapifyFeatures(payload: unknown): PhotonFeature[] {
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as {features?:unknown}).features)) {
    throw new Error("Address results could not be read.");
  }
  return (payload as {features:unknown[]}).features.slice(0,8).flatMap(value=>{
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const row = value as {geometry?: PhotonFeature["geometry"]; properties?:unknown};
    if (!getPhotonCoordinates({ geometry: row.geometry }) || !row.properties || typeof row.properties !== "object" || Array.isArray(row.properties)) return [];
    const raw = row.properties as Record<string,unknown>;
    function text(key: string) {
      const value = raw[key];
      return typeof value === "string" && value.trim().length <= 500 ? value.trim() : undefined;
    }
    return [{geometry:row.geometry,properties:{
      name:text("name"),street:text("street"),housenumber:text("housenumber"),
      city:text("city") || text("town") || text("village"),district:text("district") || text("suburb"),
      county:text("county"),state:text("state"),statecode:text("state_code"),
      postcode:text("postcode"),countrycode:text("country_code"),
    }}];
  });
}

