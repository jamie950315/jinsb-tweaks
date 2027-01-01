const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const src = fs.readFileSync("source/tweaks/PerApp/tweak.js", "utf8");
const ctx = {
  cls: () => null, hook: () => {}, after: () => {}, onPrefs: () => {}, onSwitch: () => {},
  pref: () => undefined, log: () => {}, whenGone: () => {}, device: { width: 393, height: 852, scale: 3 }
};
vm.createContext(ctx);
vm.runInContext(src, ctx);

// Split with half-width comma, full-width comma, enumeration comma, whitespace, empties
assert.deepStrictEqual(Array.from(ctx.splitList(" YouTube, 地圖，Safari、 , ")), ["YouTube", "地圖", "Safari"]);
assert.deepStrictEqual(Array.from(ctx.splitList("")), []);

// App list dedupes case-insensitively while preserving first raw label
const list = Array.from(ctx.parseAppList("YouTube, youtube，Maps"));
assert.strictEqual(list.length, 2);
assert.strictEqual(list[0].key, "youtube");
assert.strictEqual(list[0].raw, "YouTube");
assert.strictEqual(list[1].key, "maps");

// Volume map parsing, clamping, percent signs, full-width equals, invalid entries
const vmRes = ctx.parseVolumeMap("YouTube=40, Spotify＝70%，Loud=150, Quiet=-5, Bad, Empty=, NaN=abc, youtube=55");
assert.deepStrictEqual(
  Array.from(vmRes.entries, e => [e.key, e.volume]),
  [["youtube", 55], ["spotify", 70], ["loud", 100], ["quiet", 0]]
);
assert.deepStrictEqual(Array.from(vmRes.invalid), ["Bad", "Empty=", "NaN=abc"]);

// Matching by bundle ID or display name (case-insensitive), preferring non-hidden apps over view services
const catalog = [
  { id: "com.apple.Maps", idLower: "com.apple.maps", nameLower: "地圖", hidden: false },
  { id: "com.apple.SafariViewService", idLower: "com.apple.safariviewservice", nameLower: "safari", hidden: true },
  { id: "com.apple.mobilesafari", idLower: "com.apple.mobilesafari", nameLower: "safari", hidden: false },
  { id: "com.apple.Preferences", idLower: "com.apple.preferences", nameLower: "設定", hidden: false },
];
assert.strictEqual(ctx.matchApp("com.apple.maps", catalog), "com.apple.Maps");
assert.strictEqual(ctx.matchApp("地圖", catalog), "com.apple.Maps");
assert.strictEqual(ctx.matchApp("safari", catalog), "com.apple.mobilesafari");
assert.strictEqual(ctx.matchApp("com.apple.safariviewservice", catalog), "com.apple.SafariViewService");
assert.strictEqual(ctx.matchApp("unknown app", catalog), null);

// Rule resolution collects matched sets, volume map, and unmatched names
const resolved = ctx.resolveRules({
  awake: "地圖, MissingApp",
  portrait: "com.apple.Preferences",
  landscape: "Safari, safari",
  volume: "設定=30, Ghost=50, Broken"
}, catalog);
assert.deepStrictEqual(Array.from(resolved.awake), ["com.apple.Maps"]);
assert.deepStrictEqual(Array.from(resolved.portrait), ["com.apple.Preferences"]);
assert.deepStrictEqual(Array.from(resolved.landscape), ["com.apple.mobilesafari"]);
assert.strictEqual(resolved.volumes.get("com.apple.Preferences"), 30);
assert.deepStrictEqual(Array.from(resolved.unmatched), ["MissingApp", "Ghost", "Broken"]);

// Keep-awake gating
assert.strictEqual(ctx.shouldKeepAwake(true, false, false, false, false), true);
assert.strictEqual(ctx.shouldKeepAwake(true, true, false, false, false), false);
assert.strictEqual(ctx.shouldKeepAwake(true, true, true, false, false), true);
assert.strictEqual(ctx.shouldKeepAwake(true, false, true, true, false), false);
assert.strictEqual(ctx.shouldKeepAwake(true, false, true, false, true), false);
assert.strictEqual(ctx.shouldKeepAwake(false, false, true, false, false), false);

// HUD copy and symbols
assert.deepStrictEqual(
  JSON.parse(JSON.stringify(ctx.hudSpec({ awake: true, lock: null, volume: null }))),
  { symbol: "sun.max.fill", color: [1, 0.84, 0.04, 1], text: "保持亮著" }
);
assert.deepStrictEqual(
  JSON.parse(JSON.stringify(ctx.hudSpec({ awake: true, lock: "portrait", volume: 40 }))),
  { symbol: "sun.max.fill", color: [1, 0.84, 0.04, 1], text: "保持亮著 · 鎖定直向 · 音量 40%" }
);
assert.strictEqual(ctx.hudSpec({ awake: false, lock: null, volume: null }), null);

console.log("perapp tests passed");
