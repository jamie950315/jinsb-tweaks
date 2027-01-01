const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const path = require("path");

// Extract and test pure helpers from Chroma tweak.js without a SpringBoard runtime.
const src = fs.readFileSync(path.join(__dirname, "../source/tweaks/Chroma/tweak.js"), "utf8");
const ctx = vm.createContext({
  cls: () => null, pref: () => undefined, log: () => {},
  hook: () => {}, onPrefs: () => {}, onSwitch: () => {}, after: () => {},
  views: () => [], whenGone: () => {},
});
vm.runInContext(src + "\nthis.__t = { parseHexColors, concentricRadius, cycleDuration, clamp, glowRings };", ctx);
const { parseHexColors, concentricRadius, cycleDuration, clamp, glowRings } = ctx.__t;

// Hex parsing: #RRGGBB, RRGGBB, #RGB, whitespace, invalid entries ignored.
const parsed = parseHexColors(" #00E5FF, nope, #f0a , 7C4DFF, #12345, , #FF4081 ");
assert.strictEqual(parsed.length, 4);
assert.deepStrictEqual(JSON.parse(JSON.stringify(parsed)), [
  [0, 0xE5 / 255, 1],
  [1, 0, 0xAA / 255],
  [0x7C / 255, 0x4D / 255, 1],
  [1, 0x40 / 255, 0x81 / 255],
]);

// Single valid color & zero valid colors.
assert.strictEqual(parseHexColors("invalid, #00FF00, nope").length, 1);
assert.strictEqual(parseHexColors("nope, #ZZZ").length, 0);

// Concentric corner radius & clamping.
assert.strictEqual(concentricRadius(55, 0), 55);
assert.strictEqual(concentricRadius(55, 6), 49);
assert.strictEqual(concentricRadius(4, 6), 0);
assert.strictEqual(concentricRadius(55, -3), 55);
assert.strictEqual(cycleDuration(0), 0);
assert.strictEqual(cycleDuration(4), 8);
assert.strictEqual(clamp(150, 20, 100, 100), 100);
assert.strictEqual(clamp("bad", 0, 6, 2), 2);
assert.strictEqual(clamp(0, 0, 20, 5), 0);

// Glow ring geometry: off at 0, ordered outward with fading opacity, scales with strength.
assert.strictEqual(glowRings(5, 0, 1).length, 0);
const grFull = glowRings(5, 16, 1.0);
const grHalf = glowRings(5, 16, 0.5);
assert.strictEqual(grFull.length, 3);
assert.ok(grFull[0].borderWidth < grFull[1].borderWidth && grFull[1].borderWidth < grFull[2].borderWidth);
assert.ok(grFull[0].shadowRadius < grFull[1].shadowRadius && grFull[1].shadowRadius < grFull[2].shadowRadius);
assert.ok(grFull[0].opacity > grFull[1].opacity && grFull[1].opacity > grFull[2].opacity && grFull[2].opacity > 0);
assert.ok(Math.abs(grHalf[0].opacity - grFull[0].opacity * 0.5) < 1e-9);

console.log("chroma.js: all checks passed");
