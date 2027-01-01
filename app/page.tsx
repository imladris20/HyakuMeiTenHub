"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Image from "next/image";

import { IoLocationSharp } from "react-icons/io5";

import { geocode } from "../lib/google-maps";
import type { IShop } from "../lib/types";
import icon from "./assets/icon.png";
import { LocationInput } from "./location-input";

function ShopThumbnail({ src, alt }: { src: string; alt: string }) {
  const [hasFailed, setHasFailed] = useState(false);

  if (!src || hasFailed) {
    return (
      <div className="bg-base-200 text-base-content/30 flex h-12 w-12 items-center justify-center rounded text-xs">
        無圖片
      </div>
    );
  }

  return (
    <div className="avatar">
      <div className="ring-base-300 relative h-12 w-12 rounded ring-1 ring-offset-1">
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

function StarRating({ value }: { value: number | string }) {
  return (
    <div className="flex items-baseline gap-1">
      <span className="text-amber-500">★</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

// Keys are Tabelog's own wording; anything else is shown as is
const STATUS_LABELS: Record<string, string> = {
  閉店: "閉店",
  移転: "已搬遷",
  掲載保留: "暫停刊登",
  休業: "休業中",
};

function StatusBadge({ status }: { status: string }) {
  const color = status === "閉店" ? "badge-error" : "badge-warning";

  // Solid on purpose: soft warning and error text is unreadable in this theme
  return (
    <span className={`badge ${color} badge-sm whitespace-nowrap`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

function getGoogleMapsLink({ googleMapUrl, name, address }: IShop) {
  const query = encodeURIComponent(`${name} ${address}`);
  return (
    googleMapUrl || `https://www.google.com/maps/search/?api=1&query=${query}`
  );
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
  const [inputStatus, setInputStatus] = useState("");

  // Location Input State
  const [inputLocation, setInputLocation] = useState("");
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const resultsHeaderRef = useRef<HTMLHeadingElement>(null);

  const [activeSearch, setActiveSearch] = useState({
    pref: "",
    city: "",
    category: "",
    price: "",
    term: "",
    minRating: "",
    status: "",
    // Location Search State
    location: null as { lat: number; lng: number; address: string } | null,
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
  const [sortKey, setSortKey] = useState<keyof IShop | "distance">("rating");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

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

      const parsePrice = (p: string) => {
        if (!p) return -1;
        if (p.startsWith("～")) return 0;
        const clean = p.replace(/[￥,]/g, "");
        const match = clean.match(/(\d+)/);
        return match ? parseInt(match[0], 10) : -1;
      };

      return {
        uniquePrefs: Array.from(prefs).sort(),
        uniqueCities: Array.from(cities).sort(),
        uniqueCategories: Array.from(cats).sort(),
        uniquePrices: Array.from(prices).sort(
          (a, b) => parsePrice(a) - parsePrice(b)
        ),
      };
    }, [allShops]);

  // -- Distance Calculation Support --
  const calculateDistance = (
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number
  ) => {
    const R = 6371; // km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  // -- Filtering Logic (Using activeSearch) --
  const filteredShops = useMemo(() => {
    return allShops.filter((shop) => {
      if (activeSearch.status === "current" && !shop.isCurrent) return false;
      if (activeSearch.status === "past" && shop.isCurrent) return false;

      // 1. Location Logic: If location is active, strictly filter by distance availability?
      // Actually, we just need to ensure we can calc distance.
      // But the requirement says "Disable Pref/City/Name" if location is active.
      // So we IGNORE Pref/City/Name filters if activeSearch.location is present.

      if (activeSearch.location) {
        // Without coordinates there is no distance to rank by
        if (!shop.lat || !shop.lng) return false;

        // Only apply Category (if set), Price (if set), Term is disabled logic-wise per requirement,
        // but technically "Name" input is disabled in UI.
        // Also Rating.

        if (activeSearch.category && shop.category !== activeSearch.category)
          return false;
        if (activeSearch.price && !shop.price?.includes(activeSearch.price))
          return false;
        if (activeSearch.minRating) {
          const r = shop.rating;
          if (r < parseFloat(activeSearch.minRating)) return false;
        }

        // We do NOT filter by Pref/City/Term when Location is active.
        return true;
      }

      // Normal Logic
      if (activeSearch.pref && shop.prefecture !== activeSearch.pref)
        return false;
      if (activeSearch.city && shop.city !== activeSearch.city) return false;
      if (activeSearch.category && shop.category !== activeSearch.category)
        return false;
      if (activeSearch.price && !shop.price?.includes(activeSearch.price))
        return false;
      if (activeSearch.term && !shop.name.includes(activeSearch.term))
        return false;

      if (activeSearch.minRating) {
        const r = shop.rating;
        if (r < parseFloat(activeSearch.minRating)) return false;
      }
      return true;
    });
  }, [allShops, activeSearch]);

  // -- Sorting & Slicing Logic --
  const displayShops = useMemo(() => {
    // If Location is active, calculate distances and attach to objects for sorting
    // We create a shallow copy with distance if needed
    let final: (IShop & { distance?: number })[] = [...filteredShops];

    const parsePrice = (p: string | undefined) => {
      if (!p || p === "-") return -1;
      if (p.startsWith("～")) return 0;
      const clean = p.replace(/[￥,]/g, "");
      const match = clean.match(/(\d+)/);
      return match ? parseInt(match[0], 10) : -1;
    };

    if (activeSearch.location) {
      // Calculate all distances
      final = final.map((shop) => {
        let dist = 99999;
        if (shop.lat && shop.lng && activeSearch.location) {
          dist = calculateDistance(
            activeSearch.location.lat,
            activeSearch.location.lng,
            shop.lat,
            shop.lng
          );
        }
        return { ...shop, distance: dist };
      });

      // Always sort by distance ASC if Location is active
      // Requirement: "Give closest 50"
      final.sort((a, b) => (a.distance || 99999) - (b.distance || 99999));

      // Only top 50
      return final.slice(0, 50);
    }

    // Normal Sort
    final.sort((a, b) => {
      const key = sortKey;

      if (key === "distance") {
        // Should not happen in normal mode, but fallback
        return 0;
      }

      // Price Sort
      if (sortKey === "price") {
        const valA = parsePrice(a.price);
        const valB = parsePrice(b.price);
        if (valA < 0 || valB < 0) return valB < 0 ? (valA < 0 ? 0 : -1) : 1;
        if (valA < valB) return sortOrder === "asc" ? -1 : 1;
        if (valA > valB) return sortOrder === "asc" ? 1 : -1;
        return 0;
      }

      // Normal Sort
      let valA: string | number | undefined =
        a[key as Exclude<keyof IShop, "isCurrent">];
      let valB: string | number | undefined =
        b[key as Exclude<keyof IShop, "isCurrent">];

      if (sortKey === "rating") {
        valA = a.rating;
        valB = b.rating;
      }
      if (valA === undefined) valA = "";
      if (valB === undefined) valB = "";
      if (!valA || !valB) return !valB ? (!valA ? 0 : -1) : 1;

      if (valA < valB) return sortOrder === "asc" ? -1 : 1;
      if (valA > valB) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });

    // Special Rule: Default View -> Top 50 Only
    if (isDefaultView) {
      return final.slice(0, 50);
    }

    return final;
  }, [filteredShops, sortKey, sortOrder, isDefaultView, activeSearch.location]);

  // Pagination
  const totalPages = Math.ceil(displayShops.length / pageSize);
  const currentShops = displayShops.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // -- Handlers --
  const handleSort = (key: keyof IShop | "distance") => {
    if (sortKey === key) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortOrder(key === "distance" ? "asc" : "desc");
    }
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
          status: inputStatus,
          location,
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
      status: inputStatus,
      location: loc, // Commit location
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
    setInputStatus("");
    setInputLocation("");
    setSelectedPlaceId(null);
    setPendingLocation(null);

    setActiveSearch({
      pref: "",
      city: "",
      category: "",
      price: "",
      term: "",
      minRating: "",
      status: "",
      location: null,
    });

    setIsDefaultView(true);
    setSortKey("rating");
    setSortOrder("desc");
    setCurrentPage(1);
  };

  // Disable logic
  const isLocationActive = !!inputLocation; // UI state controls disabled inputs

  return (
    <main className="container mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6 flex flex-col items-center gap-4 md:flex-row">
        <Image
          src={icon}
          alt="Tabelog 百名店"
          width={128}
          height={80}
          className="rounded-lg shadow-sm"
        />
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1 md:flex-row">
            <h1 className="text-2xl font-bold min-[360px]:text-3xl">
              HyakuMeiTenHub
            </h1>
            <h1 className="text-2xl font-bold min-[360px]:text-3xl">
              食べログ 百名店查詢器
            </h1>
          </div>
          <p className="text-base-content/70 text-base">
            搜尋餐廳從未如此輕鬆！
          </p>
        </div>
      </div>

      {/* Control Panel */}
      <div className="card bg-base-100 mb-8 shadow-md">
        <div className="card-body">
          {/* Location Search Row */}
          <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="form-control md:col-span-9">
              <div className="label">
                <p className="label-text text-sm font-semibold text-wrap md:text-base">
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
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="form-control col-span-1 md:col-span-2 lg:col-span-4">
              <label className="label">
                <span className="label-text text-sm font-semibold md:text-base">
                  店名
                </span>
              </label>
              <input
                type="text"
                className="input input-bordered input-primary mt-2 w-full focus:outline-offset-2"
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
                <span className="label-text text-sm font-semibold md:text-base">
                  都道府県
                </span>
              </label>
              <select
                className="select select-bordered select-primary mt-2 w-full"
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
                <span className="label-text text-sm font-semibold md:text-base">
                  市町村区
                </span>
              </label>
              <select
                className="select select-bordered select-primary mt-2 w-full"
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
                <span className="label-text text-sm font-semibold md:text-base">
                  類別
                </span>
              </label>
              <select
                className="select select-bordered select-primary mt-2 w-full"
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
                <span className="label-text text-sm font-semibold md:text-base">
                  價格區間
                </span>
              </label>
              <select
                className="select select-bordered select-primary mt-2 w-full"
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

            <div className="form-control">
              <label className="label">
                <span className="label-text text-sm font-semibold md:text-base">
                  Tabelog 最低評分
                </span>
              </label>
              <select
                className="select select-bordered select-primary mt-2 w-full"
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
                <span className="label-text text-sm font-semibold md:text-base">
                  入選狀態
                </span>
              </label>
              <select
                className="select select-bordered select-primary mt-2 w-full"
                value={inputStatus}
                onChange={(e) => setInputStatus(e.target.value)}
              >
                <option value="">全部</option>
                <option value="current">最新榜單</option>
                <option value="past">曾入選</option>
              </select>
            </div>

            <div className="col-span-1 mt-2 md:col-span-2 lg:col-span-4">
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

            <div className="border-base-200 col-span-1 flex justify-end gap-3 border-t pt-4 md:col-span-2 lg:col-span-4">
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
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <h2
              ref={resultsHeaderRef}
              className="flex items-center gap-2 text-xl font-bold"
            >
              {isDefaultView ? (
                <span className="badge badge-lg badge-outline border-amber-400 font-normal text-amber-400">
                  精選 Top 50
                </span>
              ) : (
                <>
                  {activeSearch.location
                    ? "📍 附近搜尋結果 (依距離排序)"
                    : `搜尋結果: ${displayShops.length} 筆`}
                </>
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

          <div className="bg-base-100 border-base-200 overflow-x-auto rounded-lg border shadow">
            <table className="table-zebra table w-full">
              <thead className="bg-base-200/50">
                <tr>
                  <th
                    className="hover:bg-base-300 min-w-50 cursor-pointer"
                    onClick={() => handleSort("name")}
                    colSpan={2}
                  >
                    <div className="flex items-center gap-1">
                      店名
                      {sortKey === "name" && (
                        <span className="text-xs">
                          {sortOrder === "asc" ? "▲" : "▼"}
                        </span>
                      )}
                    </div>
                  </th>
                  <th
                    className="hover:bg-base-300 cursor-pointer whitespace-nowrap"
                    onClick={() => handleSort("category")}
                  >
                    <div className="flex items-center gap-1">
                      類別
                      {sortKey === "category" && (
                        <span className="text-xs">
                          {sortOrder === "asc" ? "▲" : "▼"}
                        </span>
                      )}
                    </div>
                  </th>
                  {activeSearch.location && (
                    <th className="whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        距離設定位置
                      </div>
                    </th>
                  )}
                  <th
                    className="hover:bg-base-300 cursor-pointer whitespace-nowrap"
                    onClick={() => handleSort("prefecture")}
                  >
                    <div className="flex items-center gap-1">
                      都道府県
                      {sortKey === "prefecture" && (
                        <span className="text-xs">
                          {sortOrder === "asc" ? "▲" : "▼"}
                        </span>
                      )}
                    </div>
                  </th>
                  <th
                    className="hover:bg-base-300 cursor-pointer whitespace-nowrap"
                    onClick={() => handleSort("city")}
                  >
                    <div className="flex items-center gap-1">
                      市町村区
                      {sortKey === "city" && (
                        <span className="text-xs">
                          {sortOrder === "asc" ? "▲" : "▼"}
                        </span>
                      )}
                    </div>
                  </th>
                  <th
                    className="hover:bg-base-300 cursor-pointer whitespace-nowrap"
                    onClick={() => handleSort("rating")}
                  >
                    <div className="flex items-center gap-1">
                      Tabelog 評分
                      {sortKey === "rating" && (
                        <span className="text-xs">
                          {sortOrder === "asc" ? "▲" : "▼"}
                        </span>
                      )}
                    </div>
                  </th>
                  <th
                    className="hover:bg-base-300 cursor-pointer whitespace-nowrap"
                    onClick={() => handleSort("googleMapRating")}
                  >
                    <div className="flex items-center gap-1">
                      Google 評分
                      {sortKey === "googleMapRating" && (
                        <span className="text-xs">
                          {sortOrder === "asc" ? "▲" : "▼"}
                        </span>
                      )}
                    </div>
                  </th>
                  <th
                    className="hover:bg-base-300 cursor-pointer whitespace-nowrap"
                    onClick={() => handleSort("price")}
                  >
                    <div className="flex items-center gap-1">
                      價格區間
                      {sortKey === "price" && (
                        <span className="text-xs">
                          {sortOrder === "asc" ? "▲" : "▼"}
                        </span>
                      )}
                    </div>
                  </th>
                  <th className="whitespace-nowrap">公休日</th>
                </tr>
              </thead>
              <tbody>
                {currentShops.map(
                  (shop: IShop & { distance?: number }, idx) => (
                    <tr key={shop.url + idx} className="hover">
                      <td>
                        <ShopThumbnail
                          src={shop.thumbnailUrl}
                          alt={shop.name}
                        />
                      </td>
                      <td>
                        <div className="max-w-48 truncate text-base font-bold">
                          <a
                            href={shop.url}
                            target="_blank"
                            rel="noreferrer"
                            className="hover:text-primary hover:underline"
                          >
                            {shop.name}
                          </a>
                        </div>
                        {(!shop.isCurrent || shop.tabelogStatus) && (
                          <div className="flex max-w-48 flex-wrap gap-1">
                            {!shop.isCurrent && (
                              <span className="badge badge-neutral badge-soft badge-sm whitespace-nowrap">
                                曾入選 {shop.awardYear}
                              </span>
                            )}
                            {shop.tabelogStatus && (
                              <StatusBadge status={shop.tabelogStatus} />
                            )}
                          </div>
                        )}
                        <a
                          href={getGoogleMapsLink(shop)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`在 Google 地圖開啟 ${shop.name}`}
                          className="text-base-content/60 hover:text-primary mt-0.5 flex w-fit max-w-48 gap-1 text-xs hover:underline"
                        >
                          <IoLocationSharp
                            aria-hidden
                            className="mt-0.5 shrink-0"
                          />
                          <span>{shop.address}</span>
                        </a>
                      </td>
                      <td>
                        <span className="badge badge-ghost badge-sm whitespace-nowrap">
                          {shop.category}
                        </span>
                      </td>

                      {/* Distance Column */}
                      {activeSearch.location && (
                        <td className="font-mono text-sm whitespace-nowrap">
                          {shop.distance !== undefined
                            ? shop.distance < 1
                              ? `${(shop.distance * 1000).toFixed(0)}m`
                              : `${shop.distance.toFixed(1)}km`
                            : "-"}
                        </td>
                      )}

                      <td className="whitespace-nowrap">{shop.prefecture}</td>
                      <td className="whitespace-nowrap">
                        {shop.city || <NotProvided />}
                      </td>
                      <td>
                        {shop.rating ? (
                          <StarRating value={shop.rating} />
                        ) : (
                          <NotProvided />
                        )}
                      </td>
                      <td>
                        {shop.googleMapRating ? (
                          <StarRating value={shop.googleMapRating.toFixed(1)} />
                        ) : (
                          <NotProvided />
                        )}
                      </td>
                      <td className="font-mono text-xs whitespace-nowrap">
                        {shop.price || <NotProvided />}
                      </td>
                      <td
                        className="max-w-28 truncate text-xs"
                        title={shop.closedDay}
                      >
                        {shop.closedDay || <NotProvided />}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>

            {displayShops.length === 0 && (
              <div className="text-base-content/50 p-8 text-center">
                沒有符合條件的店家
              </div>
            )}
          </div>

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
