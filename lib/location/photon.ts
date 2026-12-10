import "server-only";

// Compatibility names for internal callers; all upstream work uses the same
// quota-controlled Geoapify transport. There is no public-demo fallback.
export { autocompleteAddress as autocompletePhotonAddress, reverseLocation as reversePhotonLocation } from "./geocoder";
export { getPhotonAddressLabel, getPhotonCoordinates, getPhotonProperty, type PhotonFeature } from "./photon-data";
