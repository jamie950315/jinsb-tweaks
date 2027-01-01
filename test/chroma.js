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
vm.runInContext(src + "\nthis.__t = { parseHexColors, concentricRadius, cycleDuration, clamp, glowRings, fpsRange, advancePhase, edgeDecision, barDecision, maskSignature };", ctx);
const { parseHexColors, concentricRadius, cycleDuration, clamp, glowRings, fpsRange, advancePhase, edgeDecision, barDecision, maskSignature } = ctx.__t;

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

// Frame rate range scales with speed and respects user fps slider.
const norm = v => JSON.parse(JSON.stringify(v));
assert.strictEqual(fpsRange(10, 0), null);
assert.deepStrictEqual(norm(fpsRange(10, 1)), [7, 10, 10]);
assert.deepStrictEqual(norm(fpsRange(10, 4)), [7, 10, 10]);
assert.deepStrictEqual(norm(fpsRange(10, 10)), [7, 10, 10]);
assert.deepStrictEqual(norm(fpsRange(5, 10)), [5, 5, 5]);
assert.deepStrictEqual(norm(fpsRange(20, 4)), [15, 20, 20]);
assert.deepStrictEqual(norm(fpsRange(40, 4)), [22, 30, 30]);

// Phase tracking for jump-free freeze and resume.
const twoPi = Math.PI * 2;
assert.ok(Math.abs(advancePhase(0, 2, 8, 1, twoPi) - Math.PI / 2) < 1e-9);
assert.ok(Math.abs(advancePhase(Math.PI / 2, 10, 8, 1, twoPi) - Math.PI) < 1e-9);
assert.ok(Math.abs(advancePhase(0, 2, 8, -1, twoPi) - 1.5 * Math.PI) < 1e-9);
assert.strictEqual(advancePhase(3, 0, 8, 1, 100), 3);
assert.strictEqual(advancePhase(105, 0, 8, 1, 100), 5);

// Edge visibility & animation gating.
const baseEdge = { on: true, enabled: true, lock: true, locked: false, displayActive: true, lowPowerMode: false, lowpowerPref: true, inApp: false, appstillPref: true, solid: false, speed: 4 };
assert.deepStrictEqual(norm(edgeDecision(baseEdge)), { visible: true, animate: true });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, inApp: true })), { visible: true, animate: false });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, inApp: true, appstillPref: false })), { visible: true, animate: true });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, inApp: true, locked: true })), { visible: true, animate: true });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, locked: true, lock: false })), { visible: false, animate: false });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, displayActive: false })), { visible: false, animate: false });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, lowPowerMode: true })), { visible: true, animate: false });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, lowPowerMode: true, lowpowerPref: false })), { visible: true, animate: true });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, speed: 0 })), { visible: true, animate: false });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, solid: true })), { visible: true, animate: false });
assert.deepStrictEqual(norm(edgeDecision({ ...baseEdge, on: false })), { visible: false, animate: false });

// Home bar attach & animation gating (off-screen pills never animate).
const baseBar = { on: true, enabled: true, lock: true, locked: false, displayActive: true, lowPowerMode: false, lowpowerPref: true, inApp: false, appstillPref: true, solid: false, speed: 4, onLock: false, onScreen: true };
assert.deepStrictEqual(norm(barDecision(baseBar)), { attach: true, animate: true });
assert.deepStrictEqual(norm(barDecision({ ...baseBar, onScreen: false })), { attach: true, animate: false });
assert.deepStrictEqual(norm(barDecision({ ...baseBar, inApp: true })), { attach: true, animate: false });
assert.deepStrictEqual(norm(barDecision({ ...baseBar, inApp: true, appstillPref: false })), { attach: true, animate: true });
assert.deepStrictEqual(norm(barDecision({ ...baseBar, onLock: true, locked: true })), { attach: true, animate: true });
assert.deepStrictEqual(norm(barDecision({ ...baseBar, onLock: true, locked: true, lock: false })), { attach: false, animate: false });
assert.deepStrictEqual(norm(barDecision({ ...baseBar, displayActive: false })), { attach: true, animate: false });
assert.deepStrictEqual(norm(barDecision({ ...baseBar, lowPowerMode: true })), { attach: true, animate: false });

// Mask cache signature reacts only to geometry/glow params.
assert.strictEqual(maskSignature(393, 852, 3, 55, 2, 0, 8, 0.7), maskSignature(393, 852, 3, 55, 2, 0, 8, 0.7));
assert.notStrictEqual(maskSignature(393, 852, 3, 55, 2, 0, 8, 0.7), maskSignature(393, 852, 3, 55, 3, 0, 8, 0.7));
assert.notStrictEqual(maskSignature(393, 852, 3, 55, 2, 0, 8, 0.7), maskSignature(393, 852, 3, 55, 2, 0, 0, 0.7));

console.log("chroma.js: all checks passed");
