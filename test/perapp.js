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

// 1. Volume only set on enter or own pref change, never overwritten by unrelated events
let vs = null;
let vr = ctx.decideVolume(vs, { bundle: "A", prefPct: 40, cur: 0.7, locked: false, reason: "enter" });
assert.strictEqual(vr.write, 0.4); vs = vr.state;
// User adjusts volume inside A to 0.55; charging/unlock/unrelated pref event must not overwrite
vr = ctx.decideVolume(vs, { bundle: "A", prefPct: 40, cur: 0.55, locked: false, reason: "event" });
assert.strictEqual(vr.write, null); vs = vr.state;
vr = ctx.decideVolume(vs, { bundle: "A", prefPct: 40, cur: 0.55, locked: false, reason: "pref" });
assert.strictEqual(vr.write, null); vs = vr.state;
// Editing A's own volume pref to 30% applies it and preserves user's 0.55 as return baseline
vr = ctx.decideVolume(vs, { bundle: "A", prefPct: 30, cur: 0.55, locked: false, reason: "pref" });
assert.strictEqual(vr.write, 0.3); assert.strictEqual(vr.state.saved, 0.55); vs = vr.state;

// 2. Lock keeps volume across lock/unlock; switchOff while locked never raises volume
vr = ctx.decideVolume(vs, { bundle: "A", prefPct: 30, cur: 0.3, locked: true, reason: "lock" });
assert.strictEqual(vr.write, null); assert.strictEqual(vr.state.bundle, "A");
vr = ctx.decideVolume(vr.state, { bundle: "A", prefPct: 30, cur: 0.3, locked: false, reason: "event" });
assert.strictEqual(vr.write, null);
// switchOff while locked would raise 0.3 -> 0.55: blocked!
vr = ctx.decideVolume(vs, { bundle: "A", prefPct: 30, cur: 0.3, locked: true, reason: "switchOff" });
assert.strictEqual(vr.write, null); assert.strictEqual(vr.state, null);
// switchOff while locked lowering 0.8 -> 0.55: allowed!
vr = ctx.decideVolume({ bundle: "A", saved: 0.55, applied: 0.8, prefPct: 80 }, { bundle: "A", prefPct: 80, cur: 0.8, locked: true, reason: "switchOff" });
assert.strictEqual(vr.write, 0.55);
// Leaving to Home after unlock restores saved baseline (0.55) when volume was not changed
vr = ctx.decideVolume(vs, { bundle: null, prefPct: null, cur: 0.3, locked: false, reason: "enter" });
assert.strictEqual(vr.write, 0.55); assert.strictEqual(vr.state, null);

// 3. Direct A -> B volume transition preserves user-changed volume from A as return baseline
let ab = ctx.decideVolume(null, { bundle: "A", prefPct: 40, cur: 0.7, locked: false, reason: "enter" });
assert.strictEqual(ab.write, 0.4);
// User changes volume inside A to 0.55, then goes straight to B (20%)
ab = ctx.decideVolume(ab.state, { bundle: "B", prefPct: 20, cur: 0.55, locked: false, reason: "enter" });
assert.strictEqual(ab.write, 0.2); assert.strictEqual(ab.state.saved, 0.55);
// Leaving B to Home restores 0.55 (NOT 0.7)
ab = ctx.decideVolume(ab.state, { bundle: null, prefPct: null, cur: 0.2, locked: false, reason: "enter" });
assert.strictEqual(ab.write, 0.55);
// If user did NOT change volume inside A, A -> B -> Home restores original 0.7
let ab2 = ctx.decideVolume(null, { bundle: "A", prefPct: 40, cur: 0.7, locked: false, reason: "enter" });
ab2 = ctx.decideVolume(ab2.state, { bundle: "B", prefPct: 20, cur: 0.4, locked: false, reason: "enter" });
assert.strictEqual(ab2.state.saved, 0.7);
ab2 = ctx.decideVolume(ab2.state, { bundle: null, prefPct: null, cur: 0.2, locked: false, reason: "enter" });
assert.strictEqual(ab2.write, 0.7);

// 4. Rotation lock CC override persists for the entire visit (across lock/unlock, charging, prefs) and stays on exit
let ls = { override: null, userOverrode: false };
let lr = ctx.decideLock(ls, { mode: "portrait", curLocked: false, curOri: 0, locked: false, reason: "enter" });
assert.deepStrictEqual(JSON.parse(JSON.stringify(lr.action)), { type: "lock", ori: 1 }); ls = lr.state;
// User toggles rotation lock in Control Center inside the app
lr = ctx.decideLock(ls, { reason: "userChange" });
assert.strictEqual(lr.action, null); assert.strictEqual(lr.state.userOverrode, true); assert.strictEqual(lr.state.override, null); ls = lr.state;
// Subsequent charging/pref events must NOT re-apply portrait rule
lr = ctx.decideLock(ls, { mode: "portrait", curLocked: false, curOri: 0, locked: false, reason: "event" });
assert.strictEqual(lr.action, null); ls = lr.state;
lr = ctx.decideLock(ls, { mode: "portrait", curLocked: false, curOri: 0, locked: false, reason: "pref" });
assert.strictEqual(lr.action, null); ls = lr.state;
// Lock and unlock while still in the same app must preserve userOverrode and NOT re-apply rule
lr = ctx.decideLock(ls, { mode: "portrait", curLocked: false, curOri: 0, locked: true, reason: "lock" });
assert.strictEqual(lr.action, null); assert.strictEqual(lr.state.userOverrode, true); ls = lr.state;
lr = ctx.decideLock(ls, { mode: "portrait", curLocked: false, curOri: 0, locked: false, reason: "event" });
assert.strictEqual(lr.action, null); ls = lr.state;
// Leaving app does not restore old state (user's choice stays)
lr = ctx.decideLock(ls, { mode: null, curLocked: false, curOri: 0, locked: false, reason: "enter" });
assert.strictEqual(lr.action, null);

// 5. Catalog reload fires once per unseen bundle id
const ids = new Set(["com.apple.Maps"]);
assert.strictEqual(ctx.shouldReloadCatalog("com.example.NewApp", ids, null), true);
assert.strictEqual(ctx.shouldReloadCatalog("com.example.NewApp", ids, "com.example.NewApp"), false);
assert.strictEqual(ctx.shouldReloadCatalog("com.apple.Maps", ids, null), false);
assert.strictEqual(ctx.shouldReloadCatalog(null, ids, null), false);

console.log("perapp tests passed");
