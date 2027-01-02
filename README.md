# 116 學年度大學申請入學｜一階落點預測與志願排序 Web App

採用「**程式碼與資料分離**」架構：
- **前端**：純靜態 HTML/CSS/JS（零 `npm`、零建置、零外部字型／CDN 依賴，支援本機雙擊開啟 `index.html` 與 GitHub Pages 託管）。
- **資料庫**：Google 雲端硬碟上的 Google Sheets（家裡／公司皆可直接開瀏覽器維護）。
- **同步介面**：Google Apps Script（GAS）輕量只讀 JSON API，附分片快取與資料檢核。
- **隱私安全**：學生個人級分與志願清單僅儲存於本機瀏覽器 `localStorage`，不傳送至任何外部伺服器。

---

## 專案檔案結構

```text
升學/
├── index.html                           # 主頁面（支援直接雙擊開啟）
├── css/styles.css                       # 雙端響應式樣式與 A4 列印排版
├── js/
│   ├── engine.js                        # 核心落點預測引擎（純函式、無 DOM 依賴）
│   ├── history-compare.js               # 近三年（115／114／113）篩選標準純參照比對模組
│   ├── special-tracks.js                # 特殊招生管道（扶弱／身分／公費／APCS）規則模組
│   ├── exploration.js                   # 生涯探索導航（興趣代碼／性向／學系探索）模組
│   ├── encyclopedia.js                  # 科系百科懶載入索引與分塊讀取模組
│   ├── wishlist.js                      # 6 志願排序、健康度評估、二階撞期檢查
│   ├── storage.js                       # localStorage 暫存、GAS API 同步、JSON 備份
│   └── app.js                           # 前端互動與畫面渲染
├── assets/                              # 網站圖標與使用說明圖解 WebP
├── data/
│   ├── sample-data.js                   # 內建 116 官方公開資料包（全台 64 校、2,008 校系）
│   ├── history-114-113.js               # 獨立 114／113 官方篩選標準與 CEEC 五標參照檔（納入發布包）
│   └── encyclopedia/                    # 科系百科前端索引與分塊檔
├── gas/Code.gs                          # Google Apps Script 只讀 JSON API
├── templates/
│   ├── 116_大學申請入學資料庫_正式版.xlsx  # 真實官方 6 分頁資料庫（直接上傳 Google Sheets）
│   └── 116_大學申請入學資料庫_範本.xlsx    # 精簡 40 校系測試範本（結構參考）
├── tools/
│   ├── fetch_real_116_data.py           # 抓取／重建真實 116 資料庫腳本
│   ├── fetch_history_114_113.py         # 抓取／重建 CAC 114／113 官方篩選標準參照檔
│   ├── build_template_and_sample.py     # 重建精簡 40 校系範本
│   ├── convert_official_csv.py          # 官方 CSV/Excel 資料清洗轉檔工具
│   └── pack_sync_zip.ps1                # 跨機同步一鍵打包腳本
├── tests/
│   ├── test-fixture.js                  # 演算法單元測試用合成資料
│   └── engine-test.html                 # 瀏覽器自動化單元測試（55 項）
└── README.md                            # 部署與跨地維運說明
```

> **版本控制提醒**：請勿將 `.git` 資料夾放進 Google Drive／OneDrive 雲端同步目錄，以免多機同步造成索引損毀。原始資料放 Google Sheets，程式碼透過本機獨立目錄或 GitHub 管理。

---

## 一、建立 Google Sheets 資料庫

> **資料來源說明**：`templates/116_大學申請入學資料庫_正式版.xlsx` 與前端內建 `data/sample-data.js` 已預先建置：
> - **大考中心（CEEC）** 113～115 學年度正式五標、單科與全部 2～4 科官方組合累計百分比表（116 學測放榜前暫沿用 115 正式統計模擬）。
> - **大學甄選入學委員會（CAC）** 116 學年度 64 所學校、官方 19 學群分類與 APCS／術科／願景計畫標記。
> - **University TW 公開彙整資料**（`robots.txt` 允許 `/caac/`）：116 學年度全台校系分則（名額、檢定、倍率、相加項、二階日期）與 115 學年度實際一階篩選標準及超額篩選有無。

1. 打開 Google 雲端硬碟，上傳 [116_大學申請入學資料庫_正式版.xlsx](templates/116_大學申請入學資料庫_正式版.xlsx)。
2. 開啟後點選「**檔案 → 另存為 Google 試算表**」，建議命名為 `116_大學申請入學資料庫`。
3. 試算表包含 6 個標準工作表（請勿更改工作表名稱與第一列英文欄名）：
   - `00_系統設定`：年度、權重、落點門檻、版本號
   - `01_學測五標`：113～116 六科五標
   - `02_級分累計人數表`：113～116 單科與選填官方多科組合累計百分比
   - `03_116校系分則`：招生名額、檢定標準、篩選倍率（1～5 關）、超額比序、二階日期、異動註記
   - `04_歷年篩選標準`：113～115 各關門檻與超額篩選紀錄
   - `05_校系變更對照表`：處理更碼、改名、拆併組的跨年歷史銜接

---

## 二、部署 Google Apps Script（GAS）只讀 JSON API

1. 在上述 Google 試算表點選上方選單「**擴充功能 → Apps Script**」。
2. 將 [gas/Code.gs](gas/Code.gs) 完整內容複製貼上並儲存。
3. 重新整理 Google 試算表，上方會出現「**116 申請入學工具**」選單（可隨時「檢核資料格式」與「清除 API 快取」）。
4. 回到 Apps Script，點選右上角「**部署 → 新增部署作業**」：
   - 類型：**網頁應用程式**
   - 執行身分：**我**
   - 誰可以存取：**知道連結的任何人**（僅提供公開簡章／歷年資料，不含任何學生個資）
5. 複製產生的 `https://script.google.com/macros/s/.../exec` 網址。
6. 打開 Web App → 點擊頁尾低調連結「**資料來源設定（進階／管理者）**」→ 貼上該網址 → 點擊「**儲存並同步**」。

> 每次在 Google Sheets 更新完資料後，於 Web App 點擊「**強制重新抓取**」（會加上 `?refresh=1` 參數跳過 10 分鐘快取），即可立即看到最新資料。

---

## 三、部署前端（本機／手機使用）

- **電腦本機使用**：直接雙擊 `index.html` 即可開啟（全腳本採經典 `<script defer>`，不會觸發 `file://` CORS 錯誤）。
- **手機與跨裝置使用（推薦）**：將整個專案資料夾（排除 `tools/` 與暫存檔）推上 GitHub 並開啟 **GitHub Pages**，即可用手機瀏覽器開啟並「加入主畫面」。

---

## 四、116 學測放榜後資料更新 5 步驟

1. **更新 `01_學測五標`**：填入大考中心公告之 116 學年度六科頂／前／均／後／底標。
2. **更新 `02_級分累計人數表`**：填入 116 各單科累計百分比（若大考中心公布多科組合累計表，也可直接新增，前端會自動優先查表）。
3. **檢視 `03_116校系分則` 異動欄位**：確認有修改參採科目、倍率或名額的校系已填寫正確（預設 `AUTO` 會由程式自動比對 115 結構；如需強制人工提示可設 `Y` 並填寫 `change_note`）。
4. **更新 `00_系統設定` 的 `data_version`**：例如改為 `2027-02-25-official-v1`，方便確認前端是否已同步最新版。
5. **清除快取並同步**：在試算表點選「116 申請入學工具 → 檢核資料格式」確認無異常後，執行「清除 API 快取」，再於前端按「強制重新抓取」。

---

## 五、官方 CSV／Excel 轉檔工具使用範例

若要批次匯入官方下載的原始 CSV／Excel 檔案，可使用 [tools/convert_official_csv.py](tools/convert_official_csv.py) 自動偵測編碼並正規化科目名稱（如 `國文→國`、`數學A→數A`）：

```powershell
# 轉換 116 校系分則
python tools/convert_official_csv.py --mode depts --input raw_depts.csv --output clean_depts.xlsx

# 轉換歷年篩選標準
python tools/convert_official_csv.py --mode history --year 115 --input raw_115.csv --output clean_115.xlsx

# 轉換級分累計人數表
python tools/convert_official_csv.py --mode percentile --year 116 --input raw_pct_116.csv --output clean_pct_116.xlsx
```

如需重新產生內建範本 Excel 與 `data/sample-data.js`：

```powershell
python tools/build_template_and_sample.py
```

---

## 六、單元測試

用瀏覽器開啟 `tests/engine-test.html`，即可自動執行 58 項核心演算法、官方規則、真實資料完整性、近三年歷年參照與回歸測試（難度平移、官方組合表優先、檢定過濾、數A/數B 擇一達標、木桶效應、超額篩選、制度異動偵測與方向加總一致、更碼對照、二階撞期、推薦排序、備份 `sortBy` 保留、GAS 舊快取回退、116 真實 2,008 校系資料庫檢核與 114/113 歷年參照比對）。
