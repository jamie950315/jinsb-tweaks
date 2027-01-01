const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const src = fs.readFileSync("source/tweaks/Livewall/tweak.js", "utf8");
const ctx = {
  cls: () => null, hook: () => {}, after: () => {}, onPrefs: () => {}, onSwitch: () => {},
  pref: () => undefined, log: () => {}, whenGone: () => {}, device: { width: 393, height: 852, scale: 3 }
};
vm.createContext(ctx);
vm.runInContext(src, ctx);

const approx = (a, b, eps = 0.01) => a.every((v, i) => Math.abs(v - b[i]) < eps);

// Hex parser: 6-digit, 3-digit, no hash, invalid/empty -> null
assert(approx(ctx.parseHex("#ff33aa"), [1, 0x33 / 255, 0xaa / 255]));
assert(approx(ctx.parseHex("0af"), [0, 0xaa / 255, 1]));
assert(approx(ctx.parseHex("123456"), [0x12 / 255, 0x34 / 255, 0x56 / 255]));
assert.strictEqual(ctx.parseHex(""), null);
assert.strictEqual(ctx.parseHex("zzzzzz"), null);
assert.strictEqual(ctx.parseHex("#1234"), null);

// HSV <-> RGB roundtrip
for (const rgb of [[1, 0, 0], [0, 1, 0.5], [0.2, 0.4, 0.9], [0.85, 0.35, 0.6]]) {
  const [h, s, v] = ctx.rgbToHsv(...rgb);
  assert(approx(ctx.hsvToRgb(h, s, v), rgb, 0.02));
}

// Palettes: Classic differs per style; named palettes override; custom hex overrides palette
const aurora = ctx.buildPalette("Aurora", "Classic", "");
const matrix = ctx.buildPalette("Matrix", "Classic", "");
const lava = ctx.buildPalette("Lava", "Classic", "");
assert(aurora.cols[0][1] > aurora.cols[0][0]);
assert(matrix.cols[1][1] > matrix.cols[1][0] * 4);
assert(lava.cols[0][0] > lava.cols[0][2] * 3);

const sunset = ctx.buildPalette("Matrix", "Sunset", "");
assert(sunset.cols[0][0] > sunset.cols[0][2]);
const mono = ctx.buildPalette("Aurora", "Mono", "");
assert(Math.abs(mono.cols[0][0] - mono.cols[0][2]) < 0.1);

const custom = ctx.buildPalette("Aurora", "Ocean", "#ff33aa");
assert(custom.cols[0][0] > custom.cols[0][1] * 2);
assert(custom.bg[0] < 0.1 && custom.bg[1] < 0.1 && custom.bg[2] < 0.1);
assert.strictEqual(ctx.buildPalette("Aurora", "Ocean", "invalid"), ctx.buildPalette("Aurora", "Ocean", ""));

// Pref clamping & fallback defaults
const defaults = ctx.cfg();
assert.strictEqual(defaults.style, "Aurora");
assert.strictEqual(defaults.palette, "Classic");
assert.strictEqual(defaults.speed, 1);
assert.strictEqual(defaults.brightness, 0.85);
assert.strictEqual(defaults.blend, 0);
assert.strictEqual(defaults.amount, 1);

console.log("livewall pure logic tests passed");
