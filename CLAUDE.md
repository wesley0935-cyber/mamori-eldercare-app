# CLAUDE.md — MAMORI 默伴守護（前端 ElderCareApp）

家用長照 App：**長輩端**監測步數／SOS／跌倒並上傳，**家屬端**監看並接收警示推播。
同一份 React Native（TypeScript）程式碼同時服務兩端，以 `appRole`（elder／family）與 `familyRole`（admin／viewer）分岔。

- 後端：`../MamoriServer`（Express 5 + Prisma 6 + PostgreSQL，部署於 Railway）
- **開始任何工作前先讀 `HANDOFF.md`**：已知問題、驗證記錄、技術教訓的正本。

## 工作規則

- 回應一律使用**繁體中文**。
- 流程：先改 → 跑檢查（前端 `npx tsc --noEmit`、後端 `node --check <file>`）→ 貼出改動。
- **不要自行 commit／push**，等使用者明確下指令。
- 改動時同時考慮長輩端與家屬端的資料同步路徑。

## 🚨 編碼：不要用 PowerShell 讀寫含中文的檔案

PowerShell 5.1 會把 UTF-8 當 ANSI 讀，`Get-Content | Set-Content` 會讓整檔中文變亂碼（曾發生過）。
**改檔案一律用 Edit／Write 工具**。commit 訊息含非 ASCII 字元時用 `git commit -F <utf8檔>`。
（`.claude/hooks/guard-ts-encoding.js` 會擋下這類指令。）

## 程式碼規則（違反會讓已修好的 bug 復活）

### 權限判斷不可 fail-open
`familyRole` 初始值是 `null`（載入中），讀不到時 `getFamilyRole()` 回 `'viewer'`。判斷式分三類：

| 用途 | 寫法 | 載入中（null）時 |
|---|---|---|
| 開放管理功能 | `familyRole === 'admin'` | 隱藏 |
| 施加限制（disable／隱藏編輯鈕） | `familyRole !== 'admin'` | 鎖住 |
| 純資訊提示（viewer 橫幅） | `familyRole === 'viewer'` | 不顯示 |

不要寫 `useState<FamilyRole>('admin')`，也不要用 `!== 'viewer'` 來開放功能。

### 多長輩：明確傳入 `backendElderId`
家屬端可能同時配對多位長輩。藥物、緊急聯絡人、邀請碼等**家屬端**操作必須明確傳入目標長輩的 `backendElderId`（例如 `elders.find(e => e.pairCode === selectedElderId)?.elderId`），**不要讀全域 `backendElderId` 鍵**——那只代表「最後配對的那位」。全域鍵只有長輩端可用，且要透過 `ProfileService.getElderSelfBackendId()` 讀取。

### 不要用本機產碼假裝後端功能
配對碼、邀請碼必須由後端產生並登記。後端失敗時回 `null` 並顯示錯誤，**不要 fallback 成本機假碼**（這曾讓配對與邀請碼功能壞了很久卻看不出來）。`FamilyDashboard` 的「重新綁定裝置」目前仍是這個毛病，見 HANDOFF。

### 不要吞掉錯誤
catch 區塊至少要 `console.error('[標籤] ...', e)`。`ProfileService.generateAndSavePairCode` 與 `NotificationService.initFCM` 的兩行 error log 是刻意保留的，不要刪。

## 環境與資料庫

- **`MamoriServer/.env` 的 `DATABASE_URL` 不是正式環境資料庫**（實測互相看不到資料）。不要用它下關於線上資料的結論；正式連線字串要從 Railway 控制台取得，不要猜。
- 查線上資料可打唯讀 API：`GET /api/emergency-contacts/:elderId`（404／200 存在性探針）、`/api/steps/:elderId`、`/api/medication/:elderId`。
- 後端 start script 含 `prisma db push --accept-data-loss`，每次部署都會執行——風險已知、尚未驗證。
- API base URL 與 axios timeout（10 秒）在 `src/api/client.ts`；deviceId 一律走 `src/utils/deviceId.ts` 的 `getOrCreateDeviceId()`。

## 建置與安裝

- 用 `/build-install` 建 release APK 並安裝到測試機。
- 簽署 keystore：`android/app/mamori-release.keystore`（alias `mamori`），密碼在 `android/keystore.properties`，兩者都不進版控。**弄丟就永遠無法更新 App**。
- 測試機：三星 Galaxy A70 `R58M96VQC2W` = 長輩端；紅米 Note 5 Plus `3363c9e30804` = 家屬端。
- **紅米一定要 `adb -s 3363c9e30804 install -r --user 0 <apk>`**，否則會裝進 MIUI 第二空間（User 10），主畫面看不到。
- **不要對測試機執行 `adb uninstall` / `pm clear`**：會清掉配對與 AsyncStorage，必須先問使用者。
- `adb devices` 顯示 offline 時：`adb kill-server` 再 `adb start-server`。

（`.claude/hooks/guard-destructive.js` 會對解除安裝、`prisma db push`、Railway CLI、force push、動到 keystore／`.env` 等指令強制跳出確認。）

## 驗證

- 規劃修改或寫驗證清單前，**先看實機畫面**——從程式碼推導的 UI 流程常與實際不符。
- 驗證 release bundle 內含某字串時：bundle 是 Hermes bytecode，字串要用 **UTF-16LE** 搜尋。
- 後端驗證寫入路徑要送完整合法 body，空 body 只會碰到 400 驗證。
