# OpenLanguage

**[繁體中文](README.md) | [English](README.en.md)**

OpenLanguage 是免費的 Dawn 平台，讓人透過歌曲學習任何語言：選一首喜愛的歌，逐句拆開，單句循環播放，直至自己唱得出。全部是真人歌聲，絕無機械人聲。

線上版本：https://openlanguage.dawnstudio.app/

Dawn Studio 產品。`/` 為介紹頁；`/learn` 為學習頁：搜尋歌曲 → 逐句拆開 → 單句循環 → 點詞看讀音 → 說出該句。連續三次聽寫清楚即為記住，其後按 FSRS 排程溫習，標註隨進度淡出。日文有完整讀音，其他語言可循環及核對。

## 開發

無 build、無 `npm install`；Cloudflare Pages 直接發佈此 repo。需 Node 24。

- 測試：`npm test`；`python3 .tests/mutation-check.py` 證明測試能失敗。
- 本地執行：`npx wrangler pages dev .`，然後開啟 `/learn`。
- `app/`：學習頁。`reading.js` 讀音、`gate.js` 聲音核對、`core.js` 學習紀錄（與語言及歌曲無關，可供 OpenAcademy 共用）、`loop.js` 單句循環。
- `app/vendor/`：由 `node scripts/vendor.mjs sync` 從固定版本產生（OpenMusic 的歌詞與振假名引擎、ts-fsrs、wanakana、tongwen-dict），不可手改。
- `functions/api/`：通往 OpenMusic API 的唯一入口（搜尋、歌詞、播放連結、翻譯）。
- 新增檔案後，須以 dawn-publish `sync` 更新 `_routes.json`，否則線上為 404。

## 資料

- 學習進度只存於瀏覽器（`localStorage`：`dawn-learner-v1`），未有帳戶同步。
- 聲音由瀏覽器的語音服務辨識（Chrome 為 Google，Safari 為 Apple）；本站不接收錄音。
- 匿名使用統計（Dawn Analytics），可於學習頁底部關閉，不含歌名或歌詞。
- 讀音資料：JMdict 及 KANJIDIC2，EDRDG，CC BY-SA。

App icon：`node scripts/build-icons.mjs` 負責繪製；`node --test test/icons.test.mjs`（每次 push 由 CI 執行）檢查已 commit 的像素：底色一體延伸至邊緣，標誌位於裁切圓之內。
