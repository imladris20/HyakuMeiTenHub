export interface ICategory {
  name: string;
  traditionalChineseName: string;
  japaneseName: string;
}

export interface IShop {
  category: string;
  name: string;
  url: string;
  address: string;
  rating: number;
  price: string;
  closedDay: string;
  businessHour: string;
  prefecture: string;
  city: string;
  thumbnailUrl: string;
  /** Tabelog's own notice, e.g. 閉店, 移転, 掲載保留; absent for open shops */
  tabelogStatus?: string;
  googleMapUrl?: string;
  googleMapRating?: number;
  lat?: number;
  lng?: number;
  /** Most recent year the shop was selected, as far as we know */
  awardYear: number;
  /** Whether the shop is in the latest list of its category */
  isCurrent: boolean;
}
