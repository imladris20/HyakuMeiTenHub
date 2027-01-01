import * as fs from "fs";
import * as path from "path";

import type { IShop } from "./types";

export const DATA_DIR = path.join(process.cwd(), "data");
export const SHOPS_FILE = path.join(DATA_DIR, "shops.json");

export function readShops(): IShop[] {
  if (!fs.existsSync(SHOPS_FILE)) return [];
  return JSON.parse(fs.readFileSync(SHOPS_FILE, "utf-8"));
}

export function saveShops(shops: IShop[]) {
  // Write to a side file first, so a crash cannot leave half a file behind
  const tempFile = `${SHOPS_FILE}.tmp`;
  fs.writeFileSync(tempFile, `${JSON.stringify(shops, null, 2)}\n`);
  fs.renameSync(tempFile, SHOPS_FILE);
}

/** One JSON entry per line and per shop, so an interrupted run can continue. */
export function readProgress<T extends { url: string }>(
  file: string
): Map<string, T> {
  if (!fs.existsSync(file)) return new Map();
  const entries = fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
  return new Map(entries.map((entry) => [entry.url, entry]));
}

export function appendProgress(file: string, entry: { url: string }) {
  fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
}
