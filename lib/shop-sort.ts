import type { IShop } from "./types";

export type ListedShop = IShop & { distance?: number };

export type SortKey =
  | "distance"
  | "rating"
  | "googleMapRating"
  | "price"
  | "category"
  | "name"
  | "prefecture"
  | "city";

export type SortOrder = "asc" | "desc";

/** Ratings are read best first; everything else starts from the low end. */
export function getInitialOrder(key: SortKey): SortOrder {
  return key === "rating" || key === "googleMapRating" ? "desc" : "asc";
}

/** First amount in a range such as "¥1,000-¥1,999" or "-¥999". */
export function parsePrice(price: string): number | undefined {
  const digits = price.replace(/,/g, "").match(/\d+/);
  return digits ? Number(digits[0]) : undefined;
}

function getSortValue(shop: ListedShop, key: SortKey) {
  if (key === "price") return parsePrice(shop.price);
  // A distance of 0 is real, while 0 or "" elsewhere means no data
  return key === "distance" ? shop.distance : shop[key] || undefined;
}

/**
 * Ties keep their incoming order, and shops without a value stay last in
 * either direction.
 */
export function sortShops(
  shops: ListedShop[],
  key: SortKey,
  order: SortOrder
): ListedShop[] {
  const direction = order === "asc" ? 1 : -1;

  return [...shops].sort((a, b) => {
    const valueA = getSortValue(a, key);
    const valueB = getSortValue(b, key);

    if (valueA === undefined || valueB === undefined) {
      return Number(valueA === undefined) - Number(valueB === undefined);
    }
    if (valueA === valueB) return 0;
    return valueA < valueB ? -direction : direction;
  });
}
