const STORAGE_KEY = "remembered-places";
const MAX_PLACES = 50;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface Place {
  lat: number;
  lng: number;
  address: string;
}

type RememberedPlace = Place & { key: string; savedAt: number };

function readPlaces(): RememberedPlace[] {
  try {
    const places = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(places) ? places : [];
  } catch {
    // Storage can be blocked or hold something unreadable; start over then
    return [];
  }
}

/** A place looked up earlier in this browser, under a place ID or typed text. */
export function recallPlace(key: string): Place | undefined {
  const place = readPlaces().find((p) => p.key === key);
  if (!place || Date.now() - place.savedAt > MAX_AGE_MS) return undefined;
  return { lat: place.lat, lng: place.lng, address: place.address };
}

/** Keep the newest places in this browser, so repeat searches need no lookup. */
export function rememberPlace(key: string, { lat, lng, address }: Place) {
  const others = readPlaces().filter((p) => p.key !== key);
  const places = [{ key, lat, lng, address, savedAt: Date.now() }, ...others];
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(places.slice(0, MAX_PLACES))
    );
  } catch {
    // Remembering is optional; the search itself already succeeded
  }
}
