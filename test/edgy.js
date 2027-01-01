const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const src = fs.readFileSync("source/tweaks/Edgy/tweak.js", "utf8");
const ctx = {
  cls: () => null, hook: () => {}, after: () => {}, onPrefs: () => {}, onSwitch: () => {},
  pref: () => undefined, log: () => {}, whenGone: () => {}, device: { scale: 3 }
};
vm.createContext(ctx);
vm.runInContext(src, ctx);

const px = (r, g, b, a = 255) => [r, g, b, a];
const grid = (arr) => arr.flat();

// Solid green icon -> lively green
const green = ctx.dominantColor(grid(Array(64).fill(px(52, 199, 89))));
assert(green[1] > green[0] && green[1] > green[2], `expected green, got ${green}`);

// Mostly white icon with red header (like Calendar) -> red dominates
const cal = ctx.dominantColor(grid([...Array(16).fill(px(230, 50, 45)), ...Array(48).fill(px(255, 255, 255))]));
assert(cal[0] > 0.8 && cal[1] < 0.35 && cal[2] < 0.35, `expected red, got ${cal}`);

// Grey / black / white / transparent icon -> white-blue fallback
const grey = ctx.dominantColor(grid(Array(64).fill(px(140, 140, 140))));
assert(grey[2] > grey[0], `expected white-blue fallback for grey, got ${grey}`);
const blank = ctx.dominantColor(grid(Array(64).fill(px(0, 0, 0, 0))));
assert.deepStrictEqual(Array.from(blank), [0.76, 0.89, 1.0]);

// Base64 decode roundtrip
const sample = [0, 127, 255, 10, 20, 30];
assert.deepStrictEqual(Array.from(ctx.decodeB64(Buffer.from(sample).toString("base64"))), sample);

// Hex colour parser: 6-digit, 3-digit, no hash, invalid -> fallback
const approx = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.01);
assert(approx(ctx.parseHex("#5AC8FF"), [0x5a / 255, 0xc8 / 255, 1]));
assert(approx(ctx.parseHex("f0a"), [1, 0, 0xaa / 255]));
assert(approx(ctx.parseHex("FF8800"), [1, 0x88 / 255, 0]));
assert.deepStrictEqual(Array.from(ctx.parseHex("not-a-color")), [0.76, 0.89, 1.0]);
assert.deepStrictEqual(Array.from(ctx.parseHex("")), [0.76, 0.89, 1.0]);

console.log("edgy pure logic tests passed");
