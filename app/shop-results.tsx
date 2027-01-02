"use client";

import { type ReactNode, useState } from "react";

import Image from "next/image";

import { IoLocationSharp, IoSwapVertical } from "react-icons/io5";

import type { ListedShop, SortKey, SortOrder } from "../lib/shop-sort";
import type { IShop } from "../lib/types";

// Keys are Tabelog's own wording; anything else is shown as is
const STATUS_LABELS: Record<string, string> = {
  閉店: "閉店",
  移転: "已搬遷",
  掲載保留: "暫停刊登",
  休業: "休業中",
};

const SORT_OPTIONS: {
  key: SortKey;
  label: string;
  asc: string;
  desc: string;
}[] = [
  { key: "distance", label: "距離", asc: "近到遠", desc: "遠到近" },
  { key: "rating", label: "Tabelog 評分", asc: "低到高", desc: "高到低" },
  {
    key: "googleMapRating",
    label: "Google 評分",
    asc: "低到高",
    desc: "高到低",
  },
  { key: "price", label: "價格", asc: "低到高", desc: "高到低" },
  { key: "category", label: "類別", asc: "正序", desc: "倒序" },
  { key: "name", label: "店名", asc: "正序", desc: "倒序" },
  { key: "prefecture", label: "都道府県", asc: "正序", desc: "倒序" },
  { key: "city", label: "市町村区", asc: "正序", desc: "倒序" },
];

interface SortState {
  sortKey: SortKey;
  sortOrder: SortOrder;
  /** Sorts by the key, or reverses the order when it is already in use */
  onSort: (key: SortKey) => void;
}

interface ShopListProps {
  shops: ListedShop[];
  hasDistance: boolean;
}

function ShopThumbnail({
  src,
  alt,
  size = "h-12 w-12",
}: {
  src: string;
  alt: string;
  size?: string;
}) {
  const [hasFailed, setHasFailed] = useState(false);

  if (!src || hasFailed) {
    return (
      <div
        className={`bg-base-200 text-base-content/30 flex ${size} shrink-0 items-center justify-center rounded text-xs`}
      >
        無圖片
      </div>
    );
  }

  return (
    <div className="avatar shrink-0 self-start">
      <div
        className={`ring-base-300 relative ${size} rounded ring-1 ring-offset-1`}
      >
        <Image
          src={src}
          alt={alt}
          fill
          className="rounded object-cover"
          unoptimized
          onError={() => setHasFailed(true)}
        />
      </div>
    </div>
  );
}

function NotProvided() {
  return (
    <span className="text-base-content/40 font-sans text-xs whitespace-nowrap">
      未提供
    </span>
  );
}

function StarRating({
  value,
  className = "",
}: {
  value?: number | string;
  className?: string;
}) {
  if (!value) return <NotProvided />;

  return (
    <div className="flex items-baseline gap-1">
      <span className="text-amber-500">★</span>
      <span className={`font-mono ${className}`}>{value}</span>
    </div>
  );
}

function CategoryBadge({ category }: { category: string }) {
  return (
    <span className="badge badge-ghost badge-sm whitespace-nowrap">
      {category}
    </span>
  );
}

function NoticeBadges({ shop }: { shop: IShop }) {
  const { isCurrent, awardYear, tabelogStatus } = shop;
  const statusColor =
    tabelogStatus === "閉店" ? "badge-error" : "badge-warning";

  return (
    <>
      {!isCurrent && (
        <span className="badge badge-neutral badge-soft badge-sm whitespace-nowrap">
          曾入選 {awardYear}
        </span>
      )}
      {/* Solid on purpose: soft warning and error text is unreadable in this theme */}
      {tabelogStatus && (
        <span className={`badge ${statusColor} badge-sm whitespace-nowrap`}>
          {STATUS_LABELS[tabelogStatus] ?? tabelogStatus}
        </span>
      )}
    </>
  );
}

function getGoogleMapsLink({ googleMapUrl, name, address }: IShop) {
  const query = encodeURIComponent(`${name} ${address}`);
  return (
    googleMapUrl || `https://www.google.com/maps/search/?api=1&query=${query}`
  );
}

export function formatDistance(distance?: number) {
  if (distance === undefined) return "-";
  return distance < 1
    ? `${(distance * 1000).toFixed(0)}m`
    : `${distance.toFixed(1)}km`;
}

function SortableHeader({
  column,
  children,
  className = "",
  colSpan,
  sortKey,
  sortOrder,
  onSort,
}: SortState & {
  column: SortKey;
  children: ReactNode;
  className?: string;
  colSpan?: number;
}) {
  const isActive = sortKey === column;
  const isAscending = isActive ? sortOrder === "asc" : undefined;

  return (
    <th
      className={`hover:bg-base-300 p-0 whitespace-normal ${className}`}
      colSpan={colSpan}
      aria-sort={
        isAscending === undefined
          ? undefined
          : isAscending
            ? "ascending"
            : "descending"
      }
    >
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-1 px-1.5 py-3 text-left lg:px-2"
        onClick={() => onSort(column)}
      >
        <span className="text-balance">{children}</span>
        {/* Always takes up space, so columns do not shift when it appears */}
        <span aria-hidden className={`text-xs ${isActive ? "" : "invisible"}`}>
          {isAscending ? "▲" : "▼"}
        </span>
      </button>
    </th>
  );
}

function CardField({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex max-w-full items-baseline gap-1.5 ${className}`}>
      <dt className="text-base-content/70 shrink-0">{label}</dt>
      {/* Some closed-day notes are one long run without a place to break */}
      <dd className="min-w-0 wrap-anywhere">{children}</dd>
    </div>
  );
}

/** Stands in for the table headers where the cards are shown. */
export function SortControl({
  hasDistance,
  sortKey,
  sortOrder,
  onSort,
}: SortState & { hasDistance: boolean }) {
  const options = SORT_OPTIONS.filter(
    ({ key }) => key !== "distance" || hasDistance
  );
  const active = SORT_OPTIONS.find(({ key }) => key === sortKey);

  return (
    <div className="flex items-center gap-2">
      <label
        htmlFor="sort-key"
        className="text-sm font-medium whitespace-nowrap"
      >
        排序:
      </label>
      <select
        id="sort-key"
        className="select select-bordered xs:w-40 w-36 min-w-0 sm:w-48"
        value={sortKey}
        onChange={(e) => onSort(e.target.value as SortKey)}
      >
        {options.map(({ key, label }) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn bg-base-100 shrink-0 font-normal"
        onClick={() => onSort(sortKey)}
        title="反轉排序"
      >
        <IoSwapVertical aria-hidden />
        {active?.[sortOrder]}
      </button>
    </div>
  );
}

/** Sized in three steps below the table's 768px; see globals.css. */
export function ShopCards({ shops, hasDistance }: ShopListProps) {
  return (
    <ul className="xs:gap-3 grid gap-2.5 sm:gap-4">
      {shops.map((shop, idx) => (
        <li
          key={shop.url + idx}
          className="bg-base-100 border-base-300 overflow-hidden rounded-lg border"
        >
          <div className="active:bg-base-200 xs:gap-3 xs:p-3 relative flex gap-2.5 p-2.5 sm:gap-4 sm:p-4">
            <ShopThumbnail
              src={shop.thumbnailUrl}
              alt={shop.name}
              size="size-16 xs:size-20 sm:size-28"
            />
            <div className="xs:space-y-1.5 min-w-0 flex-1 space-y-1 sm:space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="xs:text-base text-[15px] leading-snug font-bold wrap-anywhere break-keep sm:text-lg">
                  {/* Stretched over the whole block to be easy to tap */}
                  <a
                    href={shop.url}
                    target="_blank"
                    rel="noreferrer"
                    className="after:absolute after:inset-0"
                  >
                    {shop.name}
                  </a>
                </h3>
                {hasDistance && (
                  <span className="text-primary xs:text-sm shrink-0 text-[13px] font-bold sm:text-base">
                    {formatDistance(shop.distance)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1 sm:gap-1.5">
                <CategoryBadge category={shop.category} />
                <NoticeBadges shop={shop} />
              </div>
              {/* Ratings share a line; the price joins them where it fits */}
              <dl className="xs:text-[13px] flex flex-wrap gap-x-3 gap-y-1 text-xs sm:gap-x-5 sm:gap-y-1.5 sm:text-sm">
                <CardField label="Tabelog">
                  {/* Room for "3.65", so Google lines up after "3.7" too */}
                  <StarRating value={shop.rating} className="min-w-[4ch]" />
                </CardField>
                <CardField label="Google">
                  <StarRating value={shop.googleMapRating?.toFixed(1)} />
                </CardField>
                <CardField label="價格" className="basis-full sm:basis-auto">
                  {shop.price || <NotProvided />}
                </CardField>
                <CardField label="公休" className="basis-full">
                  <span className="line-clamp-2">
                    {shop.closedDay || <NotProvided />}
                  </span>
                </CardField>
              </dl>
            </div>
          </div>
          <a
            href={getGoogleMapsLink(shop)}
            target="_blank"
            rel="noreferrer"
            aria-label={`在 Google 地圖開啟 ${shop.name}`}
            className="border-base-200 active:bg-base-200 xs:px-3 xs:text-[13px] flex min-h-11 items-center gap-1.5 border-t px-2.5 py-2 text-xs sm:px-4 sm:text-sm"
          >
            <IoLocationSharp
              aria-hidden
              className="text-primary shrink-0 text-base"
            />
            <span>{shop.address}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Prefecture and city wait for more room, as the address has both. */
export function ShopTable({
  shops,
  hasDistance,
  ...sort
}: ShopListProps & SortState) {
  return (
    <div className="bg-base-100 border-base-200 overflow-x-auto rounded-lg border shadow">
      <table className="table-zebra table w-full [&_td]:px-1.5 lg:[&_td]:px-2">
        <thead className="bg-base-200/50">
          <tr>
            <SortableHeader {...sort} column="name" colSpan={2}>
              店名
            </SortableHeader>
            <SortableHeader {...sort} column="category">
              類別
            </SortableHeader>
            {hasDistance && (
              <SortableHeader {...sort} column="distance">
                距離設定位置
              </SortableHeader>
            )}
            <SortableHeader
              {...sort}
              column="prefecture"
              className="hidden lg:table-cell"
            >
              都道府県
            </SortableHeader>
            <SortableHeader
              {...sort}
              column="city"
              className="hidden lg:table-cell"
            >
              市町村区
            </SortableHeader>
            <SortableHeader {...sort} column="rating">
              Tabelog 評分
            </SortableHeader>
            <SortableHeader {...sort} column="googleMapRating">
              Google 評分
            </SortableHeader>
            <SortableHeader {...sort} column="price">
              價格區間
            </SortableHeader>
            <th className="px-1.5 whitespace-normal lg:px-2">公休日</th>
          </tr>
        </thead>
        <tbody>
          {shops.map((shop, idx) => (
            <tr key={shop.url + idx} className="hover">
              <td>
                <ShopThumbnail src={shop.thumbnailUrl} alt={shop.name} />
              </td>
              <td>
                <div className="line-clamp-2 max-w-48 min-w-36 text-base leading-snug font-bold wrap-anywhere break-keep">
                  <a
                    href={shop.url}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-primary hover:underline"
                  >
                    {shop.name}
                  </a>
                </div>
                <div className="flex max-w-48 flex-wrap gap-1">
                  <NoticeBadges shop={shop} />
                </div>
                <a
                  href={getGoogleMapsLink(shop)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`在 Google 地圖開啟 ${shop.name}`}
                  className="text-base-content/60 hover:text-primary mt-0.5 flex w-fit max-w-48 gap-1 text-xs hover:underline"
                >
                  <IoLocationSharp aria-hidden className="mt-0.5 shrink-0" />
                  <span>{shop.address}</span>
                </a>
              </td>
              <td>
                <CategoryBadge category={shop.category} />
              </td>
              {hasDistance && (
                <td className="font-mono text-sm whitespace-nowrap">
                  {formatDistance(shop.distance)}
                </td>
              )}
              <td className="hidden whitespace-nowrap lg:table-cell">
                {shop.prefecture}
              </td>
              <td className="hidden min-w-20 lg:table-cell">
                {shop.city || <NotProvided />}
              </td>
              <td>
                <StarRating value={shop.rating} />
              </td>
              <td>
                <StarRating value={shop.googleMapRating?.toFixed(1)} />
              </td>
              <td className="font-mono text-xs">
                {shop.price || <NotProvided />}
              </td>
              <td className="text-xs">
                <div className="line-clamp-2 max-w-28" title={shop.closedDay}>
                  {shop.closedDay || <NotProvided />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
