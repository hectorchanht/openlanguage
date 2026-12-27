# OpenLanguage

**[繁體中文](README.md) | [English](README.en.md)**

OpenLanguage 是免費的 Dawn 平台，讓人透過歌曲學習任何語言：選一首喜愛的歌，逐句拆開，單句循環播放，直至自己唱得出。全部是真人歌聲，絕無機械人聲。

線上版本：https://openlanguage.dawnstudio.app/

創立期 landing page，Dawn Studio 產品。單一靜態頁面，無 tracker。

App icon：`node scripts/build-icons.mjs` 負責繪製；`node --test test/icons.test.mjs`（每次 push 由 CI 執行）檢查已 commit 的像素：底色一體延伸至邊緣，標誌位於裁切圓之內。
