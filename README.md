# OpenLanguage

**[繁體中文](README.md) | [English](README.en.md)**

OpenLanguage 是免費的 Dawn 平台，讓人透過歌曲學習任何語言：選一首喜愛的歌，逐句拆開，單句循環播放，直至自己唱得出。全部是真人歌聲，絕無機械人聲。

線上版本：https://openlanguage.dawnstudio.app/

Dawn Studio 產品。`/` 為介紹頁；`/learn` 為學習頁：搜尋歌曲 → 逐句拆開 → 單句循環 → 點詞看讀音 → 說出該句。連續三次聽寫清楚即為記住，其後按 FSRS 排程溫習，標註隨進度淡出。日文有完整讀音，其他語言可循環及核對。

## 開發

無 build、無 `npm install`；Cloudflare Pages 直接發佈此 repo。需 Node 24。

- 測試：`npm test`；`python3 .tests/mutation-check.py` 證明測試能失敗。
- 本地執行：`npx wrangler pages dev .`，然後開啟 `/learn`。
- `app/`：學習頁。`reading.js` 讀音、`gate.js` 聲音核對、`core.js` 學習紀錄（與語言及歌曲無關，可供 OpenAcademy 共用）、`loop.js` 單句循環、`sync.js` 帳戶同步、`account.js` 登入面板（兩站共用）、`versions.js` 同句異聲、`take.js` 錄音對聽。
- `app/vendor/`：由 `node scripts/vendor.mjs sync` 從固定版本產生（OpenMusic 的歌詞與振假名引擎、ts-fsrs、wanakana、tongwen-dict），不可手改。
- `functions/api/`：通往 OpenMusic API 的唯一入口（Netease 及 QQ 搜尋、歌詞、播放連結、翻譯、帳戶）。
- 新增檔案後，須以 dawn-publish `sync` 更新 `_routes.json`，否則線上為 404。

## 資料

- 學習進度存於瀏覽器（`localStorage`：`dawn-learner-v1`）。登入 Dawn 帳戶（即 OpenMusic 帳戶，電郵登入碼）後，並存於本站 D1 `learners`，每部裝置自動合併（`app/core.js` `mergeRecords`）。D1 不存電郵，只存 `openmusic:<user id>`。
- OpenAcademy 用同一引擎（`core.js`、`sync.js`）及同一 API（`/api/account`、`/api/learner`），故學習者只有一份紀錄。
- D1 有兩個：`openlanguage-learner`（production）、`openlanguage-learner-preview`（所有 branch）。設定在 `wrangler.jsonc`。新增 `migrations/*.sql` 後，deploy 前須先套用，preview 先行：`npx wrangler d1 migrations apply LEARNERS --remote --env preview`，再 `--remote`。無 token 時，經 `dawn-infra` 的 `cf-api.yml` 執行同一 SQL，並於 `d1_migrations` 記錄檔名。只可新增，不可刪改欄位。
- 跟着唱的錄音只留在頁面記憶體，不上傳、不儲存。
- 聲音由瀏覽器的語音服務辨識（Chrome 為 Google，Safari 為 Apple）；本站不接收錄音。
- 匿名使用統計（Dawn Analytics），可於首頁或學習頁底部關閉（同一設定），不含歌名或歌詞；聲音核對只記語言、分數及是否通過，用以調校 `PASS_SCORE`。
- 讀音資料：JMdict 及 KANJIDIC2，EDRDG，CC BY-SA。

App icon：`node scripts/build-icons.mjs` 負責繪製；`node --test test/icons.test.mjs`（每次 push 由 CI 執行）檢查已 commit 的像素：底色一體延伸至邊緣，標誌位於裁切圓之內。
