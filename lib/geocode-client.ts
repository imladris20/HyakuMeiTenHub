const GEOCODE_TIMEOUT_MS = 8000;

export type GeocodeResult =
  | { status: "ok"; lat: number; lng: number; address: string }
  | { status: "not_found" }
  | { status: "unavailable" };

/**
 * Resolve an address or landmark to coordinates with the Google Maps JS API.
 *
 * With an invalid key Google never invokes the callback, so the timeout is what
 * keeps the caller from waiting forever.
 */
export function geocodeAddress(query: string): Promise<GeocodeResult> {
  return new Promise((resolve) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Geocoder = (window as any).google?.maps?.Geocoder;
    if (!Geocoder) {
      resolve({ status: "unavailable" });
      return;
    }

    const timer = setTimeout(
      () => resolve({ status: "unavailable" }),
      GEOCODE_TIMEOUT_MS
    );

    new Geocoder().geocode(
      { address: query },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (results: any[] | null, status: string) => {
        clearTimeout(timer);
        const first = results?.[0];
        if (status === "OK" && first) {
          resolve({
            status: "ok",
            lat: first.geometry.location.lat(),
            lng: first.geometry.location.lng(),
            address: first.formatted_address,
          });
        } else if (status === "ZERO_RESULTS") {
          resolve({ status: "not_found" });
        } else {
          console.error("Geocoding unavailable:", status);
          resolve({ status: "unavailable" });
        }
      }
    );
  });
}
