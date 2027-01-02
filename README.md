# Tabelog 百名店查詢器 (HyakuMeiTenHub)

一個基於 **Next.js 16 + React 19 + Tailwind CSS v4 + daisyUI** 建置的現代化 Web 應用程式，旨在幫助使用者探索、搜尋與篩選日本 Tabelog（食べログ）「百名店」的精選餐廳資料。

本專案包含一個強大的 Playwright 爬蟲引擎，可自動抓取全日本約 7,000 間名店資訊，並提供直覺的介面進行多維度過濾。

---

## 🌟 核心功能

- **自動化爬蟲**：利用 Playwright 模擬真實瀏覽行為，抓取店名、評分、地址、價格區間、公休日與營業時間。
- **地點搜尋**：輸入地點或使用目前位置，列出指定範圍（1–20 公里）內的店家，最多 50 間。
- **全文搜尋與篩選**：
  - **店名關鍵字**搜尋。
  - **都道府縣**與**詳細市區**級別篩選（支援連動功能）。
  - **店家類別**（拉麵、壽司、燒肉等）過濾。
  - **價格預算**、**Tabelog 最低評分**與 **Google 最低評分**篩選。
- **現代化介面**：使用 Tailwind CSS v4 與 daisyUI 打造，支援快速分頁、各欄位排序與圖片預覽；768px 以下改用卡片版面，320px 以上都不需左右拖曳。
- **資料持久化**：抓取的資料儲存在本機 `data/shops.json`，確保離線也能快速檢索。

---

## 🛠️ 技術棧

- **Frontend**: Next.js 16 (App Router), React 19, Tailwind CSS v4, daisyUI v5
- **Backend/Scraper**: Playwright (Headless Chromium), tsx, csv-writer
- **Runtime**: Bun (建議) / Node.js 24+
- **Data**: JSON-based flat file database

---

## 🚀 快速開始

### 1. 安裝環境

推薦使用 **Bun** 以獲得最佳效能。

#### 安裝 Bun

如果您尚未安裝 Bun，請根據您的作業系統執行以下指令：

- **macOS / Linux**:

  ```bash
  curl -fsSL https://bun.sh/install | bash
  ```

- **Windows (PowerShell)**:

  ```powershell
  powershell -c "irm bun.sh/install.ps1 | iEx"
  ```

#### 安裝專案所需套件

在專案根目錄執行：

```bash
# 安裝套件
bun install

# 安裝 Playwright 瀏覽器執行檔
bunx playwright install chromium
```

### 2. 資料抓取 (Scraping)

店家資料已經存放在 `data/shops.json`，要更新時再執行爬蟲（全部更新約需 1 小時）：

```bash
# 讀取最新榜單，再更新每間店的詳細資料
bun run scrape:all

# 只更新現有店家的詳細資料，不讀榜單
bun run scrape:details
```

- **需要日本的網路連線**：從其他國家連線時，Tabelog 會拒絕爬蟲（403）。
- **不會刪除店家**：不在最新榜單的店會保留，並標示為「曾入選」；讀取失敗的店會保留原本的資料。
- **營業狀態**：Tabelog 標示「閉店」「移転」「掲載保留」的店，會記錄在 `tabelogStatus`。
- **可以中斷續跑**：連續失敗 3 次會自動停止，再次執行同一個指令就會從中斷處繼續。
- **座標**：直接取自 Tabelog 店家頁，不會用到 Google Maps API。

### 3. 更新 Google 評分與地圖連結

```bash
# 只讀還沒有 Google 連結的店，適合加入新店之後執行
bun run scrape:google --missing

# 重新讀取全部店家（約需 5 小時）
bun run scrape:google
```

- **不使用 Google Maps API**：直接讀取公開的 Google 地圖頁面，不會用到額度。
- **會核對是不是同一間店**：位置要在 300 公尺內，店名也要對得上；對不上的會列在最後，並保留原本的資料。
- **可以中斷續跑**：Google 要求驗證時會自動停止，之後再次執行同一個指令即可繼續。

### 4. 啟動開發伺服器

```bash
bun run dev
```

開啟瀏覽器前往 [http://localhost:2950](http://localhost:2950) 即可開始使用。

---

## 📂 專案結構

- `app/`：Next.js 頁面與 API 路由。
  - `page.tsx`：主搜尋介面。
  - `shop-results.tsx`：搜尋結果的表格與手機版卡片。
  - `api/shops/`：回傳 JSON 資料的 API。
- `lib/`：核心邏輯與爬蟲。
  - `batch-scraper.ts`：Playwright 全域抓取腳本。
  - `google-rating-scraper.ts`：讀取 Google 評分與地圖連結。
  - `shop-name-match.ts`：比對 Tabelog 與 Google 的店名。
  - `constants.ts`：分類翻譯與定義檔。
- `data/`：存放產生的資料檔。

---

## 💡 使用提示

- **同時執行控制**：在 `lib/batch-scraper.ts` 中可調整 `CONCURRENCY_LIMIT`（預設為 3），雖可加速抓取但請注意避免觸發 Tabelog 的頻率限制。
- **地址解析**：系統會自動嘗試將日本地址拆分為「都道府縣」與「市區町村」，方便前端篩選。

---

## ⚖️ 免責聲明

本專案僅供學術研究與個人資料存檔用途。請在遵守 [Tabelog 使用條款](https://tabelog.com/help/rules/) 的前提下使用，避免對目標網站造成過重負荷。