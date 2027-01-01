# jinsb-tweaks

jinsb 的 tweak 來源。在 jinsb → Sources → + 貼上：

`https://raw.githubusercontent.com/jamie950315/jinsb-tweaks/main/repo.json`

| Tweak | 功能 | 測試狀態 |
|---|---|---|
| Instagram Lite | 擋 Instagram 廣告，需要 jinsb 2.0 以上 | 真機測過：iOS 27.2.1、Instagram 460.0.0 |
| Pad Dock | iPad 的浮動 Dock，主畫面和 App 內都能用 | iOS 27.2.1 實機可用；放手判斷只用模擬資料測過；0.1.3 起每次放手都會寫進 Log |

## 使用

- **Instagram Lite**：先在 Log 分頁按 Inject，再到 Apps 分頁選 Instagram 注入。
- **Pad Dock**：先移除其他 iPad Dock tweak 並 respring，再按 Inject。

## 修改

改 `source/tweaks/` 裡的檔案，調高 `package.json` 的版本，執行：

    python3 build.py
    node test/test.js packages/dev.0ruka.instagramlite-<版本>.json

jinsb 會核對 sha256，所以不要手動改 `packages/` 裡的檔案。

## 授權

- Instagram Lite：GPL-3.0。hook 點來自 [SCInsta](https://github.com/SoCuul/SCInsta)（GPL-3.0）。
- Pad Dock：AGPL-3.0。建立 Dock 的方法參考 [Cyanide](https://github.com/kolbicz/Cyanide-terminus)（AGPL-3.0）。
