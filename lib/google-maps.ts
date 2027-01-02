import { type Place, recallPlace, rememberPlace } from "./place-memory";

const REQUEST_TIMEOUT_MS = 8000;

interface LatLng {
  lat(): number;
  lng(): number;
}

interface GeocoderResult {
  geometry: { location: LatLng };
  formatted_address: string;
}

interface GeocodingLibrary {
  Geocoder: new () => {
    geocode(
      request: { address: string; region: string } | { placeId: string },
      callback: (results: GeocoderResult[] | null, status: string) => void
    ): void;
  };
}

interface PlacesLibrary {
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions(request: {
      input: string;
      includedRegionCodes: string[];
      region: string;
    }): Promise<{
      suggestions: {
        placePrediction: { placeId: string; text: { text: string } } | null;
      }[];
    }>;
  };
}

interface GoogleMaps {
  importLibrary(name: "geocoding"): Promise<GeocodingLibrary>;
  importLibrary(name: "places"): Promise<PlacesLibrary>;
}

declare global {
  interface Window {
    google?: { maps: GoogleMaps };
    onGoogleMapsReady?: () => void;
  }
}

export interface PlaceSuggestion {
  placeId: string;
  text: string;
}

export type GeocodeResult =
  | ({ status: "ok" } & Place)
  | { status: "not_found" }
  | { status: "unavailable" };

// With an invalid key Google never answers, so every wait needs an upper bound
function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error("Google Maps timed out")),
        REQUEST_TIMEOUT_MS
      )
    ),
  ]);
}

let mapsPromise: Promise<GoogleMaps> | null = null;

/** Load the Maps JS API on first use; a failed load is retried next time. */
function loadGoogleMaps(): Promise<GoogleMaps> {
  mapsPromise ??= withTimeout(
    new Promise<GoogleMaps>((resolve, reject) => {
      const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_PUBLIC_KEY;
      if (!key) {
        reject(new Error("NEXT_PUBLIC_GOOGLE_MAPS_API_PUBLIC_KEY is not set"));
        return;
      }

      window.onGoogleMapsReady = () => resolve(window.google!.maps);
      const script = document.createElement("script");
      script.src = `https://maps.googleapis.com/maps/api/js?key=${key}&v=weekly&loading=async&language=zh-TW&callback=onGoogleMapsReady`;
      script.async = true;
      script.onerror = () => reject(new Error("Google Maps failed to load"));
      document.head.append(script);
    })
  ).catch((error) => {
    mapsPromise = null;
    throw error;
  });
  return mapsPromise;
}

type GeocodeQuery = { address: string } | { placeId: string };

/**
 * Resolve a typed address or a chosen suggestion to coordinates. Lookups have a
 * daily quota, so places found before are answered from this browser.
 */
export async function geocode(query: GeocodeQuery): Promise<GeocodeResult> {
  const key = "placeId" in query ? query.placeId : query.address.trim();
  const remembered = recallPlace(key);
  if (remembered) return { status: "ok", ...remembered };

  const result = await requestGeocode(query);
  if (result.status === "ok") rememberPlace(key, result);
  return result;
}

async function requestGeocode(query: GeocodeQuery): Promise<GeocodeResult> {
  try {
    const maps = await loadGoogleMaps();
    const { Geocoder } = await withTimeout(maps.importLibrary("geocoding"));
    return await withTimeout(
      new Promise<GeocodeResult>((resolve) => {
        new Geocoder().geocode(
          "placeId" in query ? query : { ...query, region: "jp" },
          (results, status) => {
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
      })
    );
  } catch (error) {
    console.error("Geocoding unavailable:", error);
    return { status: "unavailable" };
  }
}

/** Suggestions are optional, so any failure just means an empty list. */
export async function fetchPlaceSuggestions(
  input: string
): Promise<PlaceSuggestion[]> {
  try {
    const maps = await loadGoogleMaps();
    const { AutocompleteSuggestion } = await withTimeout(
      maps.importLibrary("places")
    );
    const { suggestions } = await withTimeout(
      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input,
        includedRegionCodes: ["jp"],
        region: "jp",
      })
    );
    return suggestions.flatMap(({ placePrediction }) =>
      placePrediction
        ? [
            {
              placeId: placePrediction.placeId,
              text: placePrediction.text.text,
            },
          ]
        : []
    );
  } catch (error) {
    console.warn("Place suggestions unavailable:", error);
    return [];
  }
}
