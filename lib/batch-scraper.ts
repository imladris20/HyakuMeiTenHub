import * as fs from "fs";
import * as path from "path";
import { type Browser, type Page, chromium } from "playwright";

import { CATEGORY_TRANSLATION_MAP } from "@/lib/constants";

import type { ICategory, IShop } from "./types";

export const BASE_URL = "https://award.tabelog.com";
export const SHOP_IMAGE_PLACEHOLDER =
  "https://play-lh.googleusercontent.com/j7DSy_97R-L-uOlNnRbkioAMzLCEE9BIFsG_25-t97Kxifk3B1K9uo6fpbT9VVnQ5w=w240-h480-rw";
const CONCURRENCY_LIMIT = 3;
const PAUSE_MS = 700;
// Tabelog answers 403 when it refuses a connection, e.g. one from outside Japan
const MAX_FAILURES_IN_A_ROW = 3;
const DATA_DIR = path.join(process.cwd(), "data");
const OUTPUT_FILE = path.join(DATA_DIR, "shops.json");
// Every shop page read so far, so an interrupted run can continue
const PROGRESS_FILE = path.join(DATA_DIR, ".scrape-progress.jsonl");

interface IShopDetails {
  url: string;
  address: string;
  rating: number;
  price: string;
  closedDay: string;
  businessHour: string;
  lat?: number;
  lng?: number;
  tabelogStatus?: string;
}

/** A page that no longer exists is recorded too, so it is not read again. */
type ProgressEntry = IShopDetails | { url: string; isGone: true };

function parseAddress(fullAddress: string): { pref: string; city: string } {
  // e.g. 東京都新宿区... -> pref: 東京都, city: 新宿区
  // e.g. 北海道札幌市... -> pref: 北海道, city: 札幌市
  // Note: Japanese address parsing is complex, this is a best-effort heuristic for splitting
  const prefMatch = fullAddress.match(/^(.{2,3}?[都道府県])(.+)/);
  if (!prefMatch || !prefMatch[1] || !prefMatch[2]) {
    return { pref: "", city: "" };
  }
  const pref = prefMatch[1];
  const rest = prefMatch[2];

  // Try to grab the next chunk as city (City, Ward, District)
  // Usually ends with 市, 区, 町, 村
  // Heuristic: Take characters until the first occurrence of these
  const cityMatch = rest.match(/^(.+?[市区町村])/);
  const city = cityMatch && cityMatch[1] ? cityMatch[1] : rest;

  return { pref, city };
}

const WEEKDAY = "(?:月|火|水|木|金|土|日|祝日|祝前日|祝後日)";
const CLOSED_WEEKDAYS = new RegExp(
  `(?:^|\\s)(${WEEKDAY}(?:・${WEEKDAY})*) 定休日`
);
const BOILERPLATE =
  /(?:営業時間・定休日)?は、?変更となる場合.*|お店が更新（[^）]*）|\d+\s*(?:分|時間|日|週間|[ヶか]月|年)前\s*更新|\d{4}\/\d{2}\s*更新|ご来店前に店舗にご確認ください。?/g;

function parseClosedNote(rawNote: string): string {
  return rawNote
    .replace(/\s+/g, " ")
    .replace(BOILERPLATE, "")
    .split("■")
    .map((part) => part.replace(/^[\s】・]+|[\s】・]+$/g, ""))
    .filter((part) => !part.startsWith("営業時間"))
    .map((part) =>
      part
        .replace(/^定休日\s*[:：]?\s*/, "")
        .replace(/営業時間.*/, "")
        .replace(/^[\s】・、+]+|[\s】・、+]+$/g, "")
    )
    .filter(Boolean)
    .join(" ");
}

/**
 * The hours table lists closed weekdays as "水 定休日". The free text next to
 * it is mostly boilerplate, so it is kept only when it adds something.
 */
export function parseClosedDay(businessHour: string, rawNote: string): string {
  const note = parseClosedNote(rawNote);
  const weekdays = businessHour.match(CLOSED_WEEKDAYS)?.[1];
  if (!weekdays) {
    const fallback = businessHour
      .replace(BOILERPLATE, "")
      .match(/不定休|年中無休|無休/);
    return note || fallback?.[0] || "";
  }

  const addsDetail = /第|不定|隔週|隔月|年末|年始|臨時|祝|休/.test(note);
  const repeatsWeekdays = [...note.replace(/曜日?|祝日|定休日?/g, "")].every(
    (char) => `${weekdays}、,/ `.includes(char)
  );
  return addsDetail && !repeatsWeekdays ? `${weekdays}（${note}）` : weekdays;
}

/** Seven decimals is about a centimetre; more only makes the file bigger. */
function roundCoordinate(value: number): number {
  return Number(value.toFixed(7));
}

function normalizeUrl(url: string): string {
  return url.replace(/\/$/, "");
}

function readShops(): IShop[] {
  if (!fs.existsSync(OUTPUT_FILE)) return [];
  return JSON.parse(fs.readFileSync(OUTPUT_FILE, "utf-8"));
}

function saveShops(shops: IShop[]) {
  // Write to a side file first, so a crash cannot leave half a file behind
  const tempFile = `${OUTPUT_FILE}.tmp`;
  fs.writeFileSync(tempFile, `${JSON.stringify(shops, null, 2)}\n`);
  fs.renameSync(tempFile, OUTPUT_FILE);
}

function readProgress(): Map<string, ProgressEntry> {
  if (!fs.existsSync(PROGRESS_FILE)) return new Map();
  const entries = fs
    .readFileSync(PROGRESS_FILE, "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ProgressEntry);
  return new Map(entries.map((entry) => [entry.url, entry]));
}

/**
 * Everything we read is in the HTML itself. Skipping scripts, images and
 * styles takes about an eighth of the processor time.
 */
async function newLightPage(browser: Browser): Promise<Page> {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await page.route("**/*", (route) =>
    route.request().resourceType() === "document"
      ? route.continue()
      : route.abort()
  );
  return page;
}

async function openPage(page: Page, url: string): Promise<number> {
  const response = await page.goto(url, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  return response?.status() ?? 0;
}

async function scrapeCategories(page: Page): Promise<ICategory[]> {
  const status = await openPage(page, `${BASE_URL}/hyakumeiten`);
  if (status !== 200) throw new Error(`Category page answered ${status}`);

  const rawSlugs = await page.evaluate(() => {
    const anchors = Array.from(
      document.querySelectorAll('a[href*="/hyakumeiten/"]')
    );
    return anchors
      .map((a) => {
        const href = a.getAttribute("href") || "";
        const match = href.match(/\/hyakumeiten\/([a-z0-9_]+)/);
        if (!match) return null;
        return match[1];
      })
      .filter((v): v is string => v !== null)
      .filter((v, i, a) => a.indexOf(v) === i);
  });

  return rawSlugs
    .filter(
      (slug) => !["top", "history", "msg", "categories", "dummy"].includes(slug)
    )
    .map((fullSlug) => {
      const baseSlug = fullSlug.replace(/_east$|_west$|_tokyo$/, "");
      const data =
        CATEGORY_TRANSLATION_MAP[fullSlug] ??
        CATEGORY_TRANSLATION_MAP[baseSlug];

      if (!data) {
        return {
          name: fullSlug,
          traditionalChineseName: baseSlug.toUpperCase(),
          japaneseName: baseSlug,
        };
      }
      return {
        name: fullSlug,
        traditionalChineseName: data.zh
          .replace(/\s*[\(（].*?[\)）]/g, "")
          .trim(),
        japaneseName: data.jp,
      };
    });
}

async function scrapeCategoryShops(
  page: Page,
  category: ICategory
): Promise<IShop[]> {
  // NOTE: Removed `?pref=xxx`. We want the whole list.
  const status = await openPage(
    page,
    `${BASE_URL}/hyakumeiten/${category.name}`
  );
  if (status !== 200) throw new Error(`List page answered ${status}`);

  const items = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".hyakumeiten-shop__item")).map(
      (item) => ({
        name: item
          .querySelector(".hyakumeiten-shop__name")
          ?.textContent?.trim(),
        url: item.querySelector<HTMLAnchorElement>("a.hyakumeiten-shop__target")
          ?.href,
        address:
          item.querySelector(".hyakumeiten-shop__area")?.textContent?.trim() ??
          "",
        thumbnailUrl: item
          .querySelector(".hyakumeiten-shop__img img")
          ?.getAttribute("data-src"),
      })
    )
  );

  return items.flatMap(({ name, url, address, thumbnailUrl }) => {
    if (!name || !url) return [];
    const thumbnail =
      !thumbnailUrl || thumbnailUrl.endsWith(".gif")
        ? SHOP_IMAGE_PLACEHOLDER
        : thumbnailUrl.replace(/^\/\//, "https://");
    return [
      {
        name,
        category: category.traditionalChineseName,
        url,
        rating: 0,
        address, // Only a station or a municipality until the details are read
        thumbnailUrl: thumbnail,
        price: "",
        closedDay: "",
        businessHour: "",
        prefecture: "",
        city: "",
        googleMapUrl: "",
        googleMapRating: 0,
        // The award year only appears in the thumbnail path
        awardYear:
          Number(thumbnail.match(/hyakumeiten(\d{4})\//)?.[1]) ||
          new Date().getFullYear(),
        isCurrent: true,
      },
    ];
  });
}

/** Read every award list. A shop in several lists keeps its first category. */
async function scrapeLists(browser: Browser) {
  const page = await newLightPage(browser);
  const listed = new Map<string, IShop>();
  let hasFailure = false;

  console.log("1. Fetching Categories...");
  const categories = await scrapeCategories(page);
  console.log(`✅ Found ${categories.length} Categories.`);

  for (const category of categories) {
    try {
      const shops = await scrapeCategoryShops(page, category);
      for (const shop of shops) {
        const url = normalizeUrl(shop.url);
        if (!listed.has(url)) listed.set(url, shop);
      }
      console.log(
        `   ${category.name}: ${shops.length} shops. Total unique: ${listed.size}`
      );
    } catch (e) {
      hasFailure = true;
      console.error(`   Error processing category ${category.name}:`, e);
    }
  }

  await page.close();
  return { listed, hasFailure };
}

/** Shops missing from the lists are never removed; they stop being current. */
function mergeLists(
  existing: IShop[],
  { listed, hasFailure }: Awaited<ReturnType<typeof scrapeLists>>
): IShop[] {
  const currentCount = existing.filter((shop) => shop.isCurrent).length;
  // A failed or half-empty read must not turn current shops into past ones
  const isComplete = !hasFailure && listed.size > currentCount * 0.8;
  if (!isComplete) {
    console.warn("⚠️ Lists look incomplete, so no shop is marked as past.");
  }

  const merged = existing.map((shop) => {
    const latest = listed.get(normalizeUrl(shop.url));
    if (!latest) return isComplete ? { ...shop, isCurrent: false } : shop;
    return {
      ...shop,
      thumbnailUrl: latest.thumbnailUrl,
      awardYear: latest.awardYear,
      isCurrent: true,
    };
  });
  const known = new Set(existing.map((shop) => normalizeUrl(shop.url)));
  const added = [...listed].flatMap(([url, shop]) =>
    known.has(url) ? [] : [shop]
  );
  console.log(
    `🔀 ${added.length} new shops, ${merged.filter((shop) => !shop.isCurrent).length} past shops kept.`
  );
  return [...merged, ...added];
}

async function readShopPage(page: Page, url: string): Promise<IShopDetails> {
  const raw = await page.evaluate(() => {
    const address =
      document
        .querySelector(".rstinfo-table__address")
        ?.textContent?.trim()
        .replace(/\s+/g, " ") ?? "";

    let price = "";
    let closedNote = "";
    let businessHour = "";

    document.querySelectorAll(".rstinfo-table tr").forEach((row) => {
      const header = row.querySelector("th")?.textContent?.trim() || "";
      const cell = row.querySelector("td");
      const txt = cell?.textContent?.trim() || "";

      if (header.includes("予算")) {
        const priceEl = cell?.querySelector(".rstinfo-table__budget-item em");
        price = priceEl
          ? priceEl.textContent?.trim() || ""
          : txt.split("\n")[0]?.trim() || "";
      }
      if (header.includes("営業時間")) businessHour = txt;
      if (header.includes("定休日")) closedNote = txt;
    });

    if (!closedNote) {
      closedNote = businessHour.match(/定休日[:：]?\s*([^\n]+)/)?.[1] ?? "";
    }

    // Structured data meant for search engines; the only place with coordinates
    const geo = Array.from(
      document.querySelectorAll('script[type="application/ld+json"]')
    )
      .map((script) => {
        try {
          return JSON.parse(script.textContent ?? "")?.geo;
        } catch {
          return undefined;
        }
      })
      .find(Boolean);

    return {
      address,
      price,
      closedNote,
      businessHour: businessHour.replace(/\s+/g, " ").trim(),
      rating:
        document
          .querySelector(".rdheader-rating__score-val-dtl")
          ?.textContent?.trim() ?? "",
      // Scoped to the shop's own table; other shops on the page have badges too
      tabelogStatus:
        document
          .querySelector(".rstinfo-table__name-wrap .c-badge-rst-status")
          ?.textContent?.trim() || undefined,
      lat: Number(geo?.latitude) || undefined,
      lng: Number(geo?.longitude) || undefined,
    };
  });

  return {
    url,
    address: raw.address,
    rating: parseFloat(raw.rating) || 0,
    price: raw.price.replace(/～/g, "-").replace(/￥/g, "¥"),
    closedDay: parseClosedDay(raw.businessHour, raw.closedNote),
    businessHour: raw.businessHour,
    lat: raw.lat && roundCoordinate(raw.lat),
    lng: raw.lng && roundCoordinate(raw.lng),
    tabelogStatus: raw.tabelogStatus,
  };
}

/** Returns false when the run stopped early. */
async function scrapeDetails(
  browser: Browser,
  shops: IShop[]
): Promise<boolean> {
  const done = readProgress();
  const queue = shops.filter((shop) => !done.has(shop.url));
  const total = queue.length;
  console.log(
    `\n📋 Reading ${total} shop pages (${done.size} already done)...`
  );

  let completedCount = 0;
  let failedCount = 0;
  let failuresInARow = 0;
  const shouldStop = () => failuresInARow >= MAX_FAILURES_IN_A_ROW;
  const record = (entry: ProgressEntry) =>
    fs.appendFileSync(PROGRESS_FILE, `${JSON.stringify(entry)}\n`);

  async function worker() {
    const page = await newLightPage(browser);
    while (!shouldStop()) {
      const shop = queue.shift();
      if (!shop) break;
      try {
        const status = await openPage(page, shop.url);
        if (status === 404 || status === 410) {
          console.warn(`   👻 Page is gone: ${shop.name} ${shop.url}`);
          record({ url: shop.url, isGone: true });
        } else if (status !== 200) {
          throw new Error(`answered ${status}`);
        } else {
          const details = await readShopPage(page, shop.url);
          if (!details.address) throw new Error("has no address");
          record(details);
        }
        failuresInARow = 0;
      } catch (e) {
        failedCount++;
        failuresInARow++;
        console.error(`   ❌ ${shop.name} ${shop.url}: ${e}`);
      }
      completedCount++;
      if (completedCount % 100 === 0)
        console.log(`   Progress: ${completedCount}/${total}`);
      await page.waitForTimeout(PAUSE_MS);
    }
    await page.close();
  }

  await Promise.all(Array.from({ length: CONCURRENCY_LIMIT }, () => worker()));

  if (shouldStop()) {
    console.error(
      `\n🛑 Stopped after ${MAX_FAILURES_IN_A_ROW} failures in a row. Tabelog may be refusing this connection; run again later to continue.`
    );
  }
  return !shouldStop() && failedCount === 0;
}

/** Values that could not be read keep what the shop already had. */
function mergeDetails(shop: IShop, entry?: ProgressEntry): IShop {
  if (!entry || "isGone" in entry) return shop;
  const { pref, city } = parseAddress(entry.address);
  const position =
    entry.lat && entry.lng ? { lat: entry.lat, lng: entry.lng } : {};
  return {
    ...shop,
    address: entry.address,
    prefecture: pref || shop.prefecture,
    city: city || shop.city,
    rating: entry.rating || shop.rating,
    price: entry.price || shop.price,
    closedDay: entry.businessHour ? entry.closedDay : shop.closedDay,
    businessHour: entry.businessHour || shop.businessHour,
    tabelogStatus: entry.tabelogStatus,
    ...position,
  };
}

export async function scrapeAllShops({ detailsOnly = false } = {}) {
  console.log("🚀 Starting Global Hyakumeiten Batch Scrape...");
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const existing = readShops();
    const shops = detailsOnly
      ? existing
      : mergeLists(existing, await scrapeLists(browser));

    const isFinished = await scrapeDetails(browser, shops);

    const details = readProgress();
    saveShops(shops.map((shop) => mergeDetails(shop, details.get(shop.url))));
    console.log(`\n💾 Saved ${shops.length} shops to ${OUTPUT_FILE}`);

    // Kept after an incomplete run, so the next one only reads what is missing
    if (isFinished) fs.rmSync(PROGRESS_FILE, { force: true });
  } finally {
    await browser.close();
  }
}

// Allow direct execution
if (require.main === module) {
  scrapeAllShops({
    detailsOnly: process.argv.includes("--details-only"),
  }).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
