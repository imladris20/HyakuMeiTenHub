"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Image from "next/image";

import { IoLocationSharp } from "react-icons/io5";

import { geocode } from "../lib/google-maps";
import {
  type ListedShop,
  type SortKey,
  type SortOrder,
  getInitialOrder,
  parsePrice,
  sortShops,
} from "../lib/shop-sort";
import type { IShop } from "../lib/types";
import icon from "./assets/icon.png";
import { LocationInput } from "./location-input";
import {
  ShopCards,
  ShopTable,
  SortControl,
  formatDistance,
} from "./shop-results";

// Most shops listed for a location search and on the landing view
const TOP_COUNT = 50;

const RADIUS_OPTIONS_KM = [1, 3, 5, 10, 20];
const DEFAULT_RADIUS_KM = 1;

/** Straight-line distance in km (haversine). */
function calculateDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
) {
  const R = 6371; // km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function HomePage() {
  const [allShops, setAllShops] = useState<IShop[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // -- UI Input States --
  const [inputPref, setInputPref] = useState("");
  const [inputCity, setInputCity] = useState("");
  const [inputCategory, setInputCategory] = useState("");
  const [inputPrice, setInputPrice] = useState("");
  const [inputSearchTerm, setInputSearchTerm] = useState("");
  const [inputMinRating, setInputMinRating] = useState("");
  const [inputMinGoogleRating, setInputMinGoogleRating] = useState("");
  const [inputStatus, setInputStatus] = useState("");

  // Location Input State
  const [inputLocation, setInputLocation] = useState("");
  const [inputRadius, setInputRadius] = useState(DEFAULT_RADIUS_KM);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const resultsHeaderRef = useRef<HTMLHeadingElement>(null);

  const [activeSearch, setActiveSearch] = useState({
    pref: "",
    city: "",
    category: "",
    price: "",
    term: "",
    minRating: "",
    minGoogleRating: "",
    status: "",
    // Location Search State
    location: null as { lat: number; lng: number; address: string } | null,
    radiusKm: DEFAULT_RADIUS_KM,
  });

  // Pending Location for Autocomplete/My Location before search execution
  const [pendingLocation, setPendingLocation] = useState<{
    lat: number;
    lng: number;
    address: string;
  } | null>(null);

  const [isDefaultView, setIsDefaultView] = useState(true);

  // Pagination & Sort
  const [pageSize, setPageSize] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortKey, setSortKey] = useState<SortKey>("rating");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");

  // Load Data
  useEffect(() => {
    async function loadData() {
      try {
        const res = await fetch("/api/shops");
        if (!res.ok) {
          if (res.status === 404)
            throw new Error("尚未產生資料，請執行 npm run scrape:all");
          throw new Error("無法讀取資料");
        }
        const data = await res.json();
        setAllShops(data);
      } catch (e) {
        setError(e instanceof Error ? e.message : "載入失敗");
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  // Auto-scroll to results
  useEffect(() => {
    // Only scroll if we are not in default view (meaning a search happened) and loading is done
    if (!isDefaultView && !isLoading) {
      resultsHeaderRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [isDefaultView, isLoading, activeSearch]);

  // -- Options (Derived from all data) --
  const { uniquePrefs, uniqueCities, uniqueCategories, uniquePrices } =
    useMemo(() => {
      const prefs = new Set<string>();
      const cities = new Set<string>();
      const cats = new Set<string>();
      const prices = new Set<string>();

      allShops.forEach((s) => {
        if (s.prefecture) prefs.add(s.prefecture);
        if (s.city) cities.add(s.city);
        if (s.category) cats.add(s.category);
        if (s.price) prices.add(s.price);
      });

      return {
        uniquePrefs: Array.from(prefs).sort(),
        uniqueCities: Array.from(cities).sort(),
        uniqueCategories: Array.from(cats).sort(),
        uniquePrices: Array.from(prices).sort(
          (a, b) => (parsePrice(a) ?? 0) - (parsePrice(b) ?? 0)
        ),
      };
    }, [allShops]);

  // -- Filtering Logic (Using activeSearch) --
  const filteredShops = useMemo(() => {
    const minRating = Number(activeSearch.minRating);
    const minGoogleRating = Number(activeSearch.minGoogleRating);

    return allShops.filter((shop) => {
      if (activeSearch.status === "current" && !shop.isCurrent) return false;
      if (activeSearch.status === "past" && shop.isCurrent) return false;
      if (activeSearch.category && shop.category !== activeSearch.category)
        return false;
      if (activeSearch.price && !shop.price?.includes(activeSearch.price))
        return false;
      if (shop.rating < minRating) return false;
      // Shops Google has no rating for cannot meet a minimum
      if ((shop.googleMapRating ?? 0) < minGoogleRating) return false;

      // The inputs below are disabled during a location search, which instead
      // needs coordinates to rank by
      if (activeSearch.location) return Boolean(shop.lat && shop.lng);

      if (activeSearch.pref && shop.prefecture !== activeSearch.pref)
        return false;
      if (activeSearch.city && shop.city !== activeSearch.city) return false;
      if (activeSearch.term && !shop.name.includes(activeSearch.term))
        return false;
      return true;
    });
  }, [allShops, activeSearch]);

  // -- Sorting & Slicing Logic --
  // Every match from near to far, before the search radius is applied
  const shopsByDistance = useMemo<ListedShop[]>(() => {
    const { location } = activeSearch;
    if (!location) return [];
    const withDistance = filteredShops.map((shop) => ({
      ...shop,
      distance: calculateDistance(
        location.lat,
        location.lng,
        shop.lat!,
        shop.lng!
      ),
    }));
    return sortShops(withDistance, "distance", "asc");
  }, [filteredShops, activeSearch]);

  // What the sort applies to: everything within the radius, or the top rated
  // shops on the landing view, which stay the same ones whatever the sort key
  const sortableShops = useMemo<ListedShop[]>(() => {
    if (activeSearch.location) {
      return shopsByDistance.filter(
        ({ distance }) => distance! <= activeSearch.radiusKm
      );
    }
    const byRating = sortShops(filteredShops, "rating", "desc");
    return isDefaultView ? byRating.slice(0, TOP_COUNT) : byRating;
  }, [shopsByDistance, filteredShops, isDefaultView, activeSearch]);

  const displayShops = useMemo(() => {
    const sorted = sortShops(sortableShops, sortKey, sortOrder);
    return activeSearch.location ? sorted.slice(0, TOP_COUNT) : sorted;
  }, [sortableShops, sortKey, sortOrder, activeSearch.location]);

  // Pagination
  const totalPages = Math.ceil(displayShops.length / pageSize);
  const currentShops = displayShops.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // -- Handlers --
  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortOrder(getInitialOrder(key));
    }
    setCurrentPage(1);
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      alert("瀏覽器不支援地理位置功能");
      return;
    }
    setIsLoading(true); // temporary visual cue?
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;

        // Check if inside Japan (Rough binding box)
        // Lat: 20 ~ 46, Lng: 122 ~ 154
        const isInJapan =
          latitude >= 20 &&
          latitude <= 46 &&
          longitude >= 122 &&
          longitude <= 154;

        if (!isInJapan) {
          const proceed = confirm(
            "您的位置似乎不在日本，搜尋結果可能不準確。\n是否仍要繼續？"
          );
          if (!proceed) {
            setIsLoading(false);
            return;
          }
        }

        // Coordinates are all the distance search needs, so this works without Google
        const address = `目前位置 (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`;
        const location = { lat: latitude, lng: longitude, address };
        setInputLocation(address);
        setSelectedPlaceId(null);
        setPendingLocation(location);
        setActiveSearch({
          pref: inputPref,
          city: inputCity,
          category: inputCategory,
          price: inputPrice,
          term: inputSearchTerm,
          minRating: inputMinRating,
          minGoogleRating: inputMinGoogleRating,
          status: inputStatus,
          location,
          radiusKm: inputRadius,
        });
        setIsDefaultView(false);
        setCurrentPage(1);
        setSortKey("distance");
        setSortOrder("asc");
        setIsLoading(false);
      },
      (err) => {
        setIsLoading(false);
        alert("無法取得位置: " + err.message);
      }
    );
  };

  const handleExecuteSearch = async () => {
    setIsLoading(true);
    // 1. Commit inputs to active state

    // If inputLocation is cleared, we assume no location search
    let loc = null;

    if (inputLocation.trim()) {
      if (pendingLocation && pendingLocation.address === inputLocation) {
        // User selected from list or didn't change text after selection
        loc = pendingLocation;
      } else {
        const result = await geocode(
          selectedPlaceId
            ? { placeId: selectedPlaceId }
            : { address: inputLocation }
        );
        if (result.status !== "ok") {
          alert(
            result.status === "not_found"
              ? "找不到該地點，請嘗試更明確的地址"
              : "地點搜尋服務目前無法使用，請改用目前位置或都道府県篩選"
          );
          setIsLoading(false);
          return;
        }
        // Keep the wording the user picked; only normalize free text
        const address = selectedPlaceId ? inputLocation : result.address;
        loc = { lat: result.lat, lng: result.lng, address };
        setInputLocation(address);
        setPendingLocation(loc);
      }
    }

    setActiveSearch({
      pref: inputPref,
      city: inputCity,
      category: inputCategory,
      price: inputPrice,
      term: inputSearchTerm,
      minRating: inputMinRating,
      minGoogleRating: inputMinGoogleRating,
      status: inputStatus,
      location: loc, // Commit location
      radiusKm: inputRadius,
    });

    // 2. Disable default view
    setIsDefaultView(false);
    // 3. Reset pagination
    setCurrentPage(1);
    setIsLoading(false);

    // 4. Sort rule
    // If loc is present, default sort is distance equivalent (handled in useMemo), but let's set key to 'distance' for UI feedback
    if (loc) {
      setSortKey("distance"); // custom key for UI
      setSortOrder("asc");
    } else {
      setSortKey("rating");
      setSortOrder("desc");
    }
  };

  const handleClear = () => {
    setInputPref("");
    setInputCity("");
    setInputCategory("");
    setInputPrice("");
    setInputSearchTerm("");
    setInputMinRating("");
    setInputMinGoogleRating("");
    setInputStatus("");
    setInputLocation("");
    setInputRadius(DEFAULT_RADIUS_KM);
    setSelectedPlaceId(null);
    setPendingLocation(null);

    setActiveSearch({
      pref: "",
      city: "",
      category: "",
      price: "",
      term: "",
      minRating: "",
      minGoogleRating: "",
      status: "",
      location: null,
      radiusKm: DEFAULT_RADIUS_KM,
    });

    setIsDefaultView(true);
    setSortKey("rating");
    setSortOrder("desc");
    setCurrentPage(1);
  };

  const hasDistance = activeSearch.location !== null;
  const nearest = shopsByDistance.at(0);

  const getHeading = () => {
    if (!hasDistance) return `搜尋結果: ${displayShops.length} 筆`;
    const total = `📍 ${activeSearch.radiusKm} 公里內共 ${sortableShops.length} 間`;
    return sortableShops.length > TOP_COUNT
      ? `${total}，列出前 ${TOP_COUNT} 間`
      : total;
  };

  const getEmptyMessage = () => {
    if (!hasDistance || !nearest) return "沒有符合條件的店家";
    const canWiden = RADIUS_OPTIONS_KM.some((km) => km >= nearest.distance!);
    return `${activeSearch.radiusKm} 公里內沒有符合條件的店家，最近的一間在 ${formatDistance(nearest.distance)} 外${canWiden ? "，可以把搜尋範圍調大" : ""}`;
  };

  // Disable logic
  const isLocationActive = !!inputLocation; // UI state controls disabled inputs

  return (
    <main className="xs:px-4 xs:py-6 mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-8 md:px-4">
      <div className="xs:mb-6 xs:gap-4 mb-4 flex flex-col items-center gap-3 sm:flex-row">
        <Image
          src={icon}
          alt="Tabelog 百名店"
          width={128}
          height={80}
          className="xs:w-32 w-24 rounded-lg shadow-sm"
        />
        <div className="xs:gap-2 flex flex-col gap-1">
          <div className="flex flex-col gap-1 md:flex-row">
            <h1 className="xs:text-3xl text-2xl font-bold">HyakuMeiTenHub</h1>
            <h1 className="xs:text-3xl text-2xl font-bold">
              食べログ 百名店查詢器
            </h1>
          </div>
          <p className="text-base-content/70 xs:text-base text-sm">
            搜尋餐廳從未如此輕鬆！
          </p>
        </div>
      </div>

      {/* Control Panel */}
      <div className="card bg-base-100 xs:mb-8 mb-6 shadow-md">
        <div className="card-body xs:p-5 p-4 sm:p-6">
          {/* Location Search Row */}
          <div className="xs:mb-4 mb-2 grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="form-control sm:col-span-9">
              <div className="label">
                <p className="label-text xs:text-[clamp(13px,3.6vw,14px)] text-[13px] font-semibold text-wrap sm:text-base">
                  輸入地點以查看附近或按按鈕帶入目前位置
                </p>
                <button
                  className="btn btn-square btn-outline btn-sm btn-primary shrink-0 items-center justify-center"
                  onClick={handleUseMyLocation}
                  title="使用目前位置"
                >
                  <IoLocationSharp />
                </button>
              </div>
              <div className="mt-1 flex gap-2">
                <LocationInput
                  value={inputLocation}
                  onChange={(value) => {
                    setInputLocation(value);
                    // Any manual edit invalidates the previously resolved place
                    setSelectedPlaceId(null);
                    setPendingLocation(null);
                  }}
                  onSelect={({ placeId, text }) => {
                    setInputLocation(text);
                    setSelectedPlaceId(placeId);
                    setPendingLocation(null);
                  }}
                />
              </div>
            </div>

            <div className="form-control flex flex-col justify-end sm:col-span-3">
              <label className="label" htmlFor="search-radius">
                <span className="label-text xs:text-sm text-[13px] font-semibold sm:text-base">
                  搜尋範圍
                </span>
              </label>
              <select
                id="search-radius"
                className="select select-bordered select-primary xs:mt-2 mt-1 w-full sm:mt-1"
                value={inputRadius}
                onChange={(e) => setInputRadius(Number(e.target.value))}
              >
                {RADIUS_OPTIONS_KM.map((km) => (
                  <option key={km} value={km}>
                    {km} 公里內
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="xs:gap-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="form-control col-span-1 sm:col-span-2 lg:col-span-4">
              <label className="label">
                <span className="label-text xs:text-sm text-[13px] font-semibold sm:text-base">
                  店名
                </span>
              </label>
              <input
                type="text"
                className="input input-bordered input-primary xs:mt-2 mt-1 w-full focus:outline-offset-2"
                value={inputSearchTerm}
                onChange={(e) => setInputSearchTerm(e.target.value)}
                disabled={isLocationActive} // Disabled when location is active
                placeholder={
                  isLocationActive ? "地點搜尋模式下無法搜尋店名" : ""
                }
              />
            </div>

            <div className="form-control">
              <label className="label">
                <span className="label-text xs:text-sm text-[13px] font-semibold sm:text-base">
                  都道府県
                </span>
              </label>
              <select
                className="select select-bordered select-primary xs:mt-2 mt-1 w-full"
                value={inputPref}
                onChange={(e) => setInputPref(e.target.value)}
                disabled={isLocationActive} // Disabled
              >
                <option value="">全部</option>
                {uniquePrefs.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-control">
              <label className="label">
                <span className="label-text xs:text-sm text-[13px] font-semibold sm:text-base">
                  市町村区
                </span>
              </label>
              <select
                className="select select-bordered select-primary xs:mt-2 mt-1 w-full"
                value={inputCity}
                onChange={(e) => setInputCity(e.target.value)}
                disabled={!inputPref || isLocationActive} // Disabled
              >
                <option value="">全部</option>
                {uniqueCities
                  .filter(
                    (c) =>
                      !inputPref ||
                      allShops.some(
                        (s) => s.prefecture === inputPref && s.city === c
                      )
                  )
                  .map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
              </select>
            </div>

            <div className="form-control">
              <label className="label">
                <span className="label-text xs:text-sm text-[13px] font-semibold sm:text-base">
                  類別
                </span>
              </label>
              <select
                className="select select-bordered select-primary xs:mt-2 mt-1 w-full"
                value={inputCategory}
                onChange={(e) => setInputCategory(e.target.value)}
              >
                <option value="">全部</option>
                {uniqueCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-control">
              <label className="label">
                <span className="label-text xs:text-sm text-[13px] font-semibold sm:text-base">
                  價格區間
                </span>
              </label>
              <select
                className="select select-bordered select-primary xs:mt-2 mt-1 w-full"
                value={inputPrice}
                onChange={(e) => setInputPrice(e.target.value)}
              >
                <option value="">全部</option>
                {uniquePrices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Side by side on phones to keep the form short */}
            <div className="xs:gap-4 grid grid-cols-2 gap-3 sm:contents">
              <div className="form-control">
                <label className="label">
                  <span className="label-text xs:text-sm text-[13px] font-semibold sm:text-base">
                    Tabelog 最低評分
                  </span>
                </label>
                <select
                  className="select select-bordered select-primary xs:mt-2 mt-1 w-full"
                  value={inputMinRating}
                  onChange={(e) => setInputMinRating(e.target.value)}
                >
                  <option value="">不限</option>
                  <option value="3.0">3.0+</option>
                  <option value="3.5">3.5+</option>
                  <option value="3.8">3.8+</option>
                  <option value="4.0">4.0+</option>
                </select>
              </div>

              <div className="form-control">
                <label className="label">
                  <span className="label-text xs:text-sm text-[13px] font-semibold sm:text-base">
                    Google 最低評分
                  </span>
                </label>
                <select
                  className="select select-bordered select-primary xs:mt-2 mt-1 w-full"
                  value={inputMinGoogleRating}
                  onChange={(e) => setInputMinGoogleRating(e.target.value)}
                >
                  <option value="">不限</option>
                  <option value="3.5">3.5+</option>
                  <option value="4.0">4.0+</option>
                  <option value="4.3">4.3+</option>
                  <option value="4.5">4.5+</option>
                </select>
              </div>
            </div>

            <div className="form-control">
              <label className="label">
                <span className="label-text xs:text-sm text-[13px] font-semibold sm:text-base">
                  入選狀態
                </span>
              </label>
              <select
                className="select select-bordered select-primary xs:mt-2 mt-1 w-full"
                value={inputStatus}
                onChange={(e) => setInputStatus(e.target.value)}
              >
                <option value="">全部</option>
                <option value="current">最新榜單</option>
                <option value="past">曾入選</option>
              </select>
            </div>

            <div className="col-span-1 mt-2 sm:col-span-2 lg:col-span-4">
              <p className="text-base-content/70 text-sm">
                以日本知名食記網站
                <a
                  href="https://award.tabelog.com/hyakumeiten"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  「食べログ 百名店」
                </a>
                為資料基礎，提供位置搜尋與完整篩選功能。
              </p>
            </div>

            <div className="border-base-200 col-span-1 flex justify-end gap-3 border-t pt-4 sm:col-span-2 lg:col-span-4">
              {!isDefaultView && (
                <button
                  className="btn btn-ghost text-error"
                  onClick={handleClear}
                >
                  清除搜尋結果
                </button>
              )}
              <button
                className="btn btn-info px-8"
                onClick={handleExecuteSearch}
              >
                搜尋
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Results */}
      {isLoading ? (
        <div className="py-20 text-center">
          <span className="loading loading-spinner loading-lg text-primary"></span>
          <p className="text-base-content/70 mt-4">讀取資料中...</p>
        </div>
      ) : error ? (
        <div className="alert alert-error">
          <span>{error}</span>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="xs:gap-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <h2
              ref={resultsHeaderRef}
              className="xs:text-xl flex items-center gap-2 text-lg font-bold"
            >
              {isDefaultView ? (
                <span className="badge badge-lg badge-outline border-amber-400 font-normal text-amber-400">
                  精選 Top 50
                </span>
              ) : (
                getHeading()
              )}
            </h2>

            <div className="flex items-center gap-4">
              {/* Pagination */}
              {totalPages > 1 && (
                <div className="join join-horizontal">
                  <button
                    className="join-item btn btn-xs btn-outline"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                  >
                    «
                  </button>
                  <button className="join-item btn btn-xs btn-disabled border-base-300 text-base-content bg-transparent">
                    {currentPage} / {totalPages}
                  </button>
                  <button
                    className="join-item btn btn-xs btn-outline"
                    onClick={() =>
                      setCurrentPage((p) => Math.min(totalPages, p + 1))
                    }
                    disabled={currentPage === totalPages}
                  >
                    »
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <span className="text-sm font-medium whitespace-nowrap">
                  每頁顯示:
                </span>
                <select
                  className="select select-sm select-bordered"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>
          </div>

          {displayShops.length === 0 ? (
            <div className="bg-base-100 border-base-200 text-base-content/70 rounded-lg border p-8 text-center shadow">
              {getEmptyMessage()}
            </div>
          ) : (
            <>
              <div className="xs:space-y-4 space-y-3 md:hidden">
                <SortControl
                  hasDistance={hasDistance}
                  sortKey={sortKey}
                  sortOrder={sortOrder}
                  onSort={handleSort}
                />
                <ShopCards shops={currentShops} hasDistance={hasDistance} />
              </div>
              <div className="hidden md:block">
                <ShopTable
                  shops={currentShops}
                  hasDistance={hasDistance}
                  sortKey={sortKey}
                  sortOrder={sortOrder}
                  onSort={handleSort}
                />
              </div>
            </>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-8 mb-8 flex justify-center">
              <div className="join shadow-sm">
                <button
                  className="join-item btn btn-sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                >
                  «
                </button>
                <div className="join-item btn btn-sm no-animation bg-base-100 cursor-default">
                  第 {currentPage} / {totalPages} 頁
                </div>
                <button
                  className="join-item btn btn-sm"
                  onClick={() =>
                    setCurrentPage((p) => Math.min(totalPages, p + 1))
                  }
                  disabled={currentPage === totalPages}
                >
                  »
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
