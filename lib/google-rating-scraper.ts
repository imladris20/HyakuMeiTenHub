import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { type Browser, type Page, chromium } from "playwright";

import {
  getNameSimilarity,
  isPronouncedAlike,
  isSpelledAlike,
} from "./shop-name-match";
import {
  DATA_DIR,
  SHOPS_FILE,
  appendProgress,
  readProgress,
  readShops,
  saveShops,
} from "./shops-file";
import type { IShop } from "./types";

// Reads public Google Maps pages, so no Maps API quota is used
const CONCURRENCY_LIMIT = 2;
const PAUSE_MS = 500;
const MAX_FAILURES_IN_A_ROW = 5;
const PROGRESS_FILE = path.join(DATA_DIR, ".google-progress.jsonl");
// Far enough for a big building, near enough to rule out another branch
const MAX_DISTANCE_M = 300;
const SAME_SPOT_M = 60;
// Away from the exact spot, sharing only a brand name is not enough
const MIN_SIMILARITY_AWAY = 0.5;

export interface IGooglePlace {
  /** Google's own number for the place; it never changes between visits */
  cid: string;
  name: string;
  /** 0 when the place has no rating yet */
  rating: number;
  lat: number;
  lng: number;
}

interface IMatch {
  place?: IGooglePlace;
  /** The nearest place that was refused, to show for a manual check */
  rejected?: IGooglePlace;
}

type ProgressEntry = { url: string } & IMatch;

class VerificationError extends Error {}

export function getMapUrl(cid: string): string {
  return `https://maps.google.com/?cid=${cid}`;
}

function getDistance(shop: IShop, place: IGooglePlace): number {
  if (!shop.lat || !shop.lng || !place.lat || !place.lng) return Infinity;
  const toRadians = Math.PI / 180;
  const a =
    Math.sin(((place.lat - shop.lat) * toRadians) / 2) ** 2 +
    Math.cos(shop.lat * toRadians) *
      Math.cos(place.lat * toRadians) *
      Math.sin(((place.lng - shop.lng) * toRadians) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(a));
}

// Google answers with the address, a street or a building when it has no shop
function isShopName(name: string): boolean {
  return (
    !!name &&
    !/^〒|^日本、|^.{2,3}[都道府県].*\d|(?:駐車場|通り|タワー|ビル)$/.test(name)
  );
}

/** A place at the right spot can still be another business, so check names. */
export function matchPlace(shop: IShop, places: IGooglePlace[]): IMatch {
  const known = places.find(({ cid }) => getMapUrl(cid) === shop.googleMapUrl);
  if (known) return { place: known };

  const nearby = places
    .filter(({ name }) => isShopName(name))
    .map((place) => ({ place, distance: getDistance(shop, place) }))
    .sort(
      (a, b) =>
        Number(!a.place.rating) - Number(!b.place.rating) ||
        a.distance - b.distance
    );
  const match =
    nearby.find(
      ({ place, distance }) =>
        distance <= MAX_DISTANCE_M &&
        isSpelledAlike(shop.name, place.name) &&
        (distance <= SAME_SPOT_M ||
          getNameSimilarity(shop.name, place.name) >= MIN_SIMILARITY_AWAY)
    ) ??
    nearby.find(
      ({ place, distance }) =>
        distance <= SAME_SPOT_M && isPronouncedAlike(shop.name, place.name)
    );
  return match ? { place: match.place } : { rejected: nearby[0]?.place };
}

async function newMapsPage(browser: Browser): Promise<Page> {
  const page = await browser.newPage({
    locale: "ja-JP",
    viewport: { width: 800, height: 600 },
  });
  // Only text is needed; skipping the map itself keeps the computer usable
  await page.route("**/*", (route) => {
    const request = route.request();
    return ["image", "font", "media"].includes(request.resourceType()) ||
      /\/maps\/vt|\/gen_204|\/log\?/.test(request.url())
      ? route.abort()
      : route.continue();
  });
  return page;
}

function parsePlaceUrl(rawUrl: string) {
  const url = decodeURIComponent(rawUrl);
  const hex = url.match(/0x[0-9a-f]+:(0x[0-9a-f]+)/)?.[1];
  return {
    cid: hex ? BigInt(hex).toString() : "",
    lat: Number(url.match(/!3d(-?[\d.]+)/)?.[1]) || 0,
    lng: Number(url.match(/!4d(-?[\d.]+)/)?.[1]) || 0,
  };
}

function parseRating(label: string): number {
  return Number(label.match(/[1-5]\.\d/)?.[0]) || 0;
}

/** Google opens the place itself, or a list when several could be meant. */
async function searchPlaces(
  page: Page,
  query: string
): Promise<IGooglePlace[]> {
  await page.goto(
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`,
    { waitUntil: "domcontentloaded", timeout: 25000 }
  );
  if (/\/sorry\/|consent\.google/.test(page.url())) {
    throw new VerificationError("Google asks for verification");
  }

  const isPlace = await page
    .waitForURL(/\/maps\/place\/.*0x[0-9a-f]+(?::|%3A)0x[0-9a-f]+/, {
      timeout: 12000,
    })
    .then(() => true)
    .catch(() => false);

  if (isPlace) {
    await page
      .waitForSelector('[role="img"][aria-label*="つ星"]', { timeout: 5000 })
      .catch(() => {});
    const { name, label } = await page.evaluate(() => ({
      name: document.querySelector("h1")?.textContent?.trim() ?? "",
      label:
        document
          .querySelector('[role="img"][aria-label*="つ星"]')
          ?.getAttribute("aria-label") ?? "",
    }));
    return [{ ...parsePlaceUrl(page.url()), name, rating: parseRating(label) }];
  }

  const results = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLAnchorElement>('a[href*="/maps/place/"]')
    )
      .slice(0, 6)
      .map((link) => ({
        href: link.href,
        name: link.getAttribute("aria-label") ?? "",
        label:
          link.parentElement
            ?.querySelector('[role="img"][aria-label*="つ星"]')
            ?.getAttribute("aria-label") ?? "",
      }))
  );
  return results
    .map(({ href, name, label }) => ({
      ...parsePlaceUrl(href),
      name,
      rating: parseRating(label),
    }))
    .filter(({ cid }) => cid);
}

async function findPlace(page: Page, shop: IShop): Promise<IMatch> {
  const byAddress = matchPlace(
    shop,
    await searchPlaces(page, `${shop.name} ${shop.address}`)
  );
  if (byAddress.place) return byAddress;

  // With a full address Google sometimes returns the building, not the shop
  const byCity = matchPlace(
    shop,
    await searchPlaces(page, `${shop.name} ${shop.prefecture}${shop.city}`)
  );
  return byCity.place || byCity.rejected ? byCity : byAddress;
}

/** Returns false when the run stopped early. */
async function readPlaces(browser: Browser, shops: IShop[]): Promise<boolean> {
  const done = readProgress<ProgressEntry>(PROGRESS_FILE);
  const queue = shops.filter((shop) => !done.has(shop.url));
  const total = queue.length;
  console.log(`📍 Reading ${total} shops (${done.size} already done)...`);

  let completedCount = 0;
  let failedCount = 0;
  let failuresInARow = 0;
  let stopReason = "";

  async function worker() {
    const page = await newMapsPage(browser);
    while (!stopReason) {
      const shop = queue.shift();
      if (!shop) break;
      try {
        const match = await findPlace(page, shop);
        appendProgress(PROGRESS_FILE, { url: shop.url, ...match });
        failuresInARow = 0;
      } catch (e) {
        failedCount++;
        failuresInARow++;
        console.error(`   ❌ ${shop.name}: ${e}`);
        if (e instanceof VerificationError) stopReason = e.message;
        else if (failuresInARow >= MAX_FAILURES_IN_A_ROW)
          stopReason = `${failuresInARow} failures in a row`;
      }
      completedCount++;
      if (completedCount % 100 === 0)
        console.log(`   Progress: ${completedCount}/${total}`);
      await page.waitForTimeout(PAUSE_MS);
    }
    await page.close();
  }

  await Promise.all(Array.from({ length: CONCURRENCY_LIMIT }, () => worker()));

  if (stopReason) {
    console.error(`\n🛑 Stopped: ${stopReason}. Run again later to continue.`);
  }
  return !stopReason && failedCount === 0;
}

/**
 * Two shops in one building can both match the better known one. Keep the shop
 * already linked to it, or else the one whose name fits best.
 */
function rejectSharedPlaces(
  shops: IShop[],
  matches: Map<string, ProgressEntry>
) {
  const linkedUrls = new Map<string, Set<string>>();
  const claims = new Map<string, IShop[]>();
  for (const shop of shops) {
    if (shop.googleMapUrl) {
      const owners = linkedUrls.get(shop.googleMapUrl) ?? new Set();
      linkedUrls.set(shop.googleMapUrl, owners.add(shop.url));
    }
    const cid = matches.get(shop.url)?.place?.cid;
    if (cid) claims.set(cid, [...(claims.get(cid) ?? []), shop]);
  }

  for (const [cid, claimants] of claims) {
    const owners = linkedUrls.get(getMapUrl(cid));
    const place = matches.get(claimants[0]!.url)!.place!;
    const fit = (shop: IShop) => getNameSimilarity(shop.name, place.name);
    const bestFit = Math.max(...claimants.map(fit));
    for (const shop of claimants) {
      if (owners ? owners.has(shop.url) : fit(shop) === bestFit) continue;
      matches.set(shop.url, { url: shop.url, rejected: place });
    }
  }
}

function mergePlace(shop: IShop, entry?: ProgressEntry): IShop {
  const place = entry?.place;
  if (!place) return shop;
  const isSamePlace = shop.googleMapUrl === getMapUrl(place.cid);
  return {
    ...shop,
    googleMapUrl: getMapUrl(place.cid),
    googleMapRating:
      place.rating || (isSamePlace ? shop.googleMapRating : 0) || 0,
  };
}

function printUnmatched(shops: IShop[], matches: Map<string, ProgressEntry>) {
  const unmatched = shops.filter((shop) => {
    const entry = matches.get(shop.url);
    return entry && !entry.place;
  });
  if (!unmatched.length) return;
  console.log(
    `\n👀 ${unmatched.length} shops were not matched and keep what they had:`
  );
  for (const shop of unmatched) {
    const rejected = matches.get(shop.url)?.rejected;
    const distance = rejected ? getDistance(shop, rejected) : 0;
    const where = Number.isFinite(distance)
      ? `${Math.round(distance)}m away`
      : "distance unknown";
    console.log(
      `   ${shop.name} (${shop.tabelogStatus ?? shop.city}): ${
        rejected
          ? `found "${rejected.name}", ${where}, ${getMapUrl(rejected.cid)}`
          : "nothing found"
      }`
    );
  }
}

async function scrapeGoogleRatings({ missingOnly = false } = {}) {
  // Child processes inherit this, so the browser also yields to other programs
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);

  const shops = readShops();
  const targets = missingOnly
    ? shops.filter((shop) => !shop.googleMapUrl)
    : shops;

  const browser = await chromium.launch({ headless: true });
  try {
    const isFinished = await readPlaces(browser, targets);

    const matches = readProgress<ProgressEntry>(PROGRESS_FILE);
    rejectSharedPlaces(shops, matches);
    saveShops(shops.map((shop) => mergePlace(shop, matches.get(shop.url))));
    printUnmatched(targets, matches);
    console.log(`\n💾 Saved ${shops.length} shops to ${SHOPS_FILE}`);

    // Kept after an incomplete run, so the next one only reads what is missing
    if (isFinished) fs.rmSync(PROGRESS_FILE, { force: true });
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  scrapeGoogleRatings({
    missingOnly: process.argv.includes("--missing"),
  }).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
