# jinsb-tweaks

jinsb 的 tweak 來源。在 jinsb → Sources → + 貼上：

`https://raw.githubusercontent.com/jamie950315/jinsb-tweaks/main/repo.json`

| Tweak | 功能 | 測試狀態 |
|---|---|---|
| Instagram Lite | 擋 Instagram 廣告，需要 jinsb 2.0 以上 | 真機測過：iOS 27.2.1、Instagram 460.0.0 |
| Pad Dock | iPad 的浮動 Dock，主畫面和 App 內都能用 | 0.1.5 真機測過：iOS 27.2.1，放手後 30 次有 29 次留住 Dock |
| Goose | 卡通小鵝在畫面上閒晃、大叫、留腳印、叼紙條，不擋觸控 | 只在 iOS 27.0 模擬器測過 |
| Chroma | 螢幕邊緣和底部指示條的流動彩色光 | 只在 iOS 27.0 模擬器測過；App 內的指示條沒確認到 |
| Gravity | 主畫面圖示掉下來，跟著手機傾斜滾動 | 只在 iOS 27.0 模擬器測過；兩指手勢和傾斜感應沒測 |
| Charge | 插上充電器時的全螢幕電量動畫 | 只在 iOS 27.0 模擬器測過；沒有真的插過充電器 |
| Edgy | 收到通知時，螢幕邊緣亮起該 App 圖示的顏色 | 只在 iOS 27.0 模擬器測過；黑屏時收到通知沒測 |

## 使用

- **Instagram Lite**：先在 Log 分頁按 Inject，再到 Apps 分頁選 Instagram 注入。
- **Pad Dock**：先移除其他 iPad Dock tweak 並 respring，再按 Inject。
- **Goose、Chroma、Gravity、Charge、Edgy**：按 Inject 後就會動，設定都在 tweak 的設定頁，改了馬上生效。
- **Gravity**：在主畫面用兩指點兩下開始，再點兩下就飛回原位。時間到或打開 App 也會結束。小工具留在原位。
- **Charge、Edgy**：切換設定裡的預覽開關，不用插充電器或等通知就能看效果。Edgy 只讀通知來自哪個 App，不讀內容。

## 修改

改 `source/tweaks/` 裡的檔案，調高 `package.json` 的版本，執行：

    python3 build.py
    node test/test.js packages/dev.0ruka.instagramlite-<版本>.json

在模擬器試 SpringBoard tweak（需要 Xcode 和 iOS 27.0 runtime，會自己建一台 `jinsb Lab`）：

    test/sim/run.sh start source/tweaks/Goose
    test/sim/run.sh pref count 4
    test/sim/run.sh shot goose.png
    test/sim/run.sh stop

模擬器的 tweak 跑在 SpringBoard 裡面，真機是從另一個 process 呼叫，所以速度和物件釋放的問題只有真機看得到。

jinsb 會核對 sha256，所以不要手動改 `packages/` 裡的檔案。

## 授權

- Instagram Lite：GPL-3.0。hook 點來自 [SCInsta](https://github.com/SoCuul/SCInsta)（GPL-3.0）。
- Pad Dock：AGPL-3.0。建立 Dock 的方法參考 [Cyanide](https://github.com/kolbicz/Cyanide-terminus)（AGPL-3.0）。
