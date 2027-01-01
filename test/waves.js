const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const src = fs.readFileSync("source/tweaks/Waves/tweak.js", "utf8");
const ctx = {
  cls: () => null, hook: () => {}, after: () => {}, onPrefs: () => {}, onSwitch: () => {},
  pref: () => undefined, log: () => {}, whenGone: () => {}, views: () => [], device: { scale: 3 }
};
vm.createContext(ctx);
vm.runInContext(src, ctx);

const px = (r, g, b, a = 255) => [r, g, b, a];
const grid = arr => arr.flat();

// Hex parser: 6-digit, 3-digit, no hash, invalid -> fallback
const approx = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.01);
assert(approx(ctx.parseHex("#38BDF8", [0, 0, 0]), [0x38 / 255, 0xbd / 255, 0xf8 / 255]));
assert(approx(ctx.parseHex("f0a", [0, 0, 0]), [1, 0, 0xaa / 255]));
assert.deepStrictEqual(Array.from(ctx.parseHex("not-a-color", [0.1, 0.2, 0.3])), [0.1, 0.2, 0.3]);

// Two-color artwork extraction: distinct hues stay distinct
const duo = ctx.extractTwoColors(grid([...Array(32).fill(px(255, 70, 90)), ...Array(32).fill(px(30, 140, 255))]));
assert(duo[0][0] > 0.7 && duo[1][2] > 0.7 || duo[1][0] > 0.7 && duo[0][2] > 0.7, `expected red+blue, got ${JSON.stringify(duo)}`);

// Monochrome cover gets harmonious shifted second color
const mono = ctx.extractTwoColors(grid(Array(64).fill(px(40, 200, 110))));
assert(mono[0][1] > mono[0][0] && Math.abs(mono[0][0] - mono[1][0]) + Math.abs(mono[0][2] - mono[1][2]) > 0.15, `expected green + shift, got ${JSON.stringify(mono)}`);

// Grey / blank cover -> blue/violet fallback
assert.deepStrictEqual(Array.from(ctx.extractTwoColors(grid(Array(64).fill(px(120, 120, 120))))[0]), [0.22, 0.74, 0.97]);
assert.deepStrictEqual(Array.from(ctx.extractTwoColors(grid(Array(64).fill(px(0, 0, 0, 0))))[1]), [0.55, 0.36, 0.96]);

// Seamless sine loop: start and end Y at each period boundary match
const pts = ctx.wavePoints(800, 400, 130, 0.5, 0.2, 1.3, 32);
assert.strictEqual(pts.length, 65);
assert(Math.abs(pts[0][1] - pts[32][1]) < 1e-6, "period 1 seam mismatch");
assert(Math.abs(pts[0][1] - pts[64][1]) < 1e-6, "period 2 seam mismatch");

// Visibility rules
assert.strictEqual(ctx.shouldShow({ on: false, screenOn: true, previewing: true, playing: true, locked: true, home: true, appOpen: false }), false);
assert.strictEqual(ctx.shouldShow({ on: true, screenOn: false, previewing: true, playing: true, locked: true, home: true, appOpen: false }), false);
assert.strictEqual(ctx.shouldShow({ on: true, screenOn: true, previewing: true, playing: false, locked: false, home: false, appOpen: true }), true);
assert.strictEqual(ctx.shouldShow({ on: true, screenOn: true, previewing: false, playing: true, locked: true, home: false, appOpen: false }), true);
assert.strictEqual(ctx.shouldShow({ on: true, screenOn: true, previewing: false, playing: false, locked: true, home: true, appOpen: false }), false);
assert.strictEqual(ctx.shouldShow({ on: true, screenOn: true, previewing: false, playing: true, locked: false, home: false, appOpen: false }), false);
assert.strictEqual(ctx.shouldShow({ on: true, screenOn: true, previewing: false, playing: true, locked: false, home: true, appOpen: false }), true);
assert.strictEqual(ctx.shouldShow({ on: true, screenOn: true, previewing: false, playing: true, locked: false, home: true, appOpen: true }), false);

// structSig ignores opacity so opacity sliders never trigger a layer rebuild
const baseCfg = { style: "Wave", height: 130, strength: 1, speed: 1, glow: 0.6, opacity: 0.55, artwork: true, color1: "#38BDF8", color2: "#8B5CF6", home: false };
assert.strictEqual(ctx.structSig(baseCfg), ctx.structSig({ ...baseCfg, opacity: 0.9 }));
assert.notStrictEqual(ctx.structSig(baseCfg), ctx.structSig({ ...baseCfg, height: 160 }));

// queueRefresh(resample) latches resample=true if already queued with resample=false
const timers = [];
const qCtx = {
  cls: n => (n === "UIApplication" ? { sharedApplication: () => ({ windows: () => [] }) } : null),
  hook: () => {}, after: (s, fn) => timers.push({ s, fn }), onPrefs: () => {}, onSwitch: () => {},
  pref: k => (k === "artwork" ? true : undefined), log: () => {}, whenGone: () => {}, views: () => [], device: { scale: 3 }
};
vm.createContext(qCtx);
vm.runInContext(src, qCtx);
qCtx.queueRefresh(false);
qCtx.queueRefresh(true);
assert.strictEqual(timers.length, 1);
timers[0].fn();
assert.strictEqual(timers.length, 2); // delayed 0.35s artwork fallback was NOT dropped
assert.strictEqual(timers[1].s, 0.35);

console.log("waves pure logic tests passed");
