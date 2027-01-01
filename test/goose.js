// Pure geometry, layout, and decision logic checks for Goose/tweak.js.
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "../source/tweaks/Goose/tweak.js"), "utf8");
const api = new Function("cls", "pref", "log", "onPrefs", "onSwitch", "after", "every", "whenGone", "device",
  src + "\nreturn { quadAt, quadAngle, makeCurve, curveLen, clampBox, pickTarget, pickNoteDrop, exitPoint, pickAction };")(
  () => null, () => undefined, () => {}, () => {}, () => {}, () => {}, () => () => {}, () => {}, { width: 393, height: 852, scale: 3 }
);

// Quadratic Bezier endpoints & midpoint
const p0 = [20, 200], p1 = [300, 400], cp = api.makeCurve(p0, p1, 30);
assert.deepStrictEqual(api.quadAt(p0, cp, p1, 0), p0);
assert.deepStrictEqual(api.quadAt(p0, cp, p1, 1), p1);
assert.ok(api.curveLen(p0, cp, p1) > Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
assert.ok(Number.isFinite(api.quadAngle(p0, cp, p1, 0.5)));

// clampBox keeps bubble / note strictly on screen and below Dynamic Island
const [bx, by] = api.clampBox(-30, 10, 64, 28, 393, 852, 62, 10);
assert.strictEqual(bx, 10);
assert.strictEqual(by, 62);
const [bx2, by2] = api.clampBox(380, 900, 64, 28, 393, 852, 62, 10);
assert.strictEqual(bx2, 393 - 64 - 10);
assert.strictEqual(by2, 852 - 28 - 10);

// pickTarget stays inside screen, moves >= 75 pt, mostly below topSafe + goose height, and respects avoid zone
let highCount = 0;
for (let i = 0; i < 200; i++) {
  const t = api.pickTarget([196, 400], 393, 852, 1);
  assert.ok(t[0] >= 24 && t[0] <= 369, `x out of bounds: ${t[0]}`);
  assert.ok(t[1] >= 72 && t[1] <= 822, `y out of bounds: ${t[1]}`);
  assert.ok(Math.hypot(t[0] - 196, t[1] - 400) >= 75);
  if (t[1] < 104) highCount++;
}
assert.ok(highCount < 35, `too many targets near top safe area: ${highCount}`);
for (let i = 0; i < 50; i++) {
  const away = api.pickTarget([200, 420], 393, 852, 1, Math.random, [200, 420], 120);
  assert.ok(Math.hypot(away[0] - 200, away[1] - 420) >= 120, `too close to dropped note: ${away}`);
}

// pickNoteDrop stays fully inside screen margins across the whole range
for (const r of [0, 0.25, 0.5, 0.75, 1]) {
  const [nx, ny] = api.pickNoteDrop(393, 852, () => r);
  assert.ok(nx >= 62 && nx <= 393 - 62, `note x out of bounds: ${nx}`);
  assert.ok(ny >= 99 && ny <= 852 - 49, `note y out of bounds: ${ny}`);
}

// exitPoint picks the closer edge off-screen
assert.ok(api.exitPoint([350, 300], 393, 852, 1)[0] > 393);
assert.ok(api.exitPoint([40, 300], 393, 852, 1)[0] < 0);

// pickAction respects honk/notes switches
const allOff = { honk: false, notes: false };
for (let r = 0; r < 1; r += 0.05) {
  const a = api.pickAction(allOff, () => r);
  assert.ok(a === "walk" || a === "run" || a === "stand", `unexpected action ${a}`);
}
assert.strictEqual(api.pickAction({ honk: true, notes: true }, () => 0.05), "note");
assert.strictEqual(api.pickAction({ honk: true, notes: true }, () => 0.15), "honk");

console.log("Goose: pure geometry and decision checks ok");
