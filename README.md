# jinsb-tweaks

jinsb 的 tweak 來源，目前有 Instagram Lite：擋 Instagram 廣告。需要 jinsb 2.0 以上。已在真機測過：iOS 27.2.1、Instagram 460.0.0。

## 安裝

1. jinsb → Sources → +，貼上
   `https://raw.githubusercontent.com/jamie950315/jinsb-tweaks/main/repo.json`
2. 安裝 Instagram Lite。先在 Log 分頁按 Inject，再到 Apps 分頁選 Instagram 注入。

## 修改

改 `source/tweaks/InstagramLite/`，調高 `package.json` 的版本，執行：

    python3 build.py
    node test/test.js packages/dev.0ruka.instagramlite-<版本>.json

jinsb 會核對 sha256，所以不要手動改 `packages/` 裡的檔案。

## 授權

GPL-3.0。hook 點來自 [SCInsta](https://github.com/SoCuul/SCInsta)（GPL-3.0）。
