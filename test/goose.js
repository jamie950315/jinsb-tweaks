// Pure geometry, 360-degree pose projection, layout, and decision checks for Goose/tweak.js.
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "../source/tweaks/Goose/tweak.js"), "utf8");
const api = new Function("cls", "pref", "log", "onPrefs", "onSwitch", "after", "every", "whenGone", "device",
  src + "\nreturn { quadAt, quadAngle, makeCurve, curveLen, clampBox, angleDiff, poseForHeading, pickTarget, pickNoteDrop, exitPoint, pickAction };")(
  () => null, () => undefined, () => {}, () => {}, () => {}, () => {}, () => () => {}, () => {}, { width: 393, height: 852, scale: 3 }
);

// Quadratic Bezier endpoints & midpoint
const p0 = [20, 200], p1 = [300, 400], cp = api.makeCurve(p0, p1, 20);
assert.deepStrictEqual(api.quadAt(p0, cp, p1, 0), p0);
assert.deepStrictEqual(api.quadAt(p0, cp, p1, 1), p1);
assert.ok(api.curveLen(p0, cp, p1) > Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
assert.ok(Number.isFinite(api.quadAngle(p0, cp, p1, 0.5)));

// angleDiff wraps cleanly to [-PI, PI]
assert.ok(Math.abs(api.angleDiff(Math.PI * 1.9, Math.PI * 0.1) + 0.2 * Math.PI) < 1e-6);

// 360-degree pose projection: face visible toward viewer, hidden when walking straight away
const front = api.poseForHeading(Math.PI / 2, 0);
assert.strictEqual(front.faceFront, true);
assert.strictEqual(front.eyeLOp, 1);
assert.strictEqual(front.eyeROp, 1);
assert.strictEqual(front.beakOp, 1);
assert.ok(Math.abs(front.eyeL[0] - front.eyeR[0]) > 4.5);

for (const ang of [0, 0.68, 2.42, Math.PI, -0.65]) {
  const q = api.poseForHeading(ang, 0);
  assert.strictEqual(q.eyeLOp, 1, `eyeL hidden at ${ang}`);
  assert.strictEqual(q.eyeROp, 1, `eyeR hidden at ${ang}`);
  assert.strictEqual(q.beakOp, 1, `beak hidden at ${ang}`);
}
const side = api.poseForHeading(0, 0);
assert.ok(Math.abs(side.eyeL[1] - side.eyeR[1]) > 3.5, "sideways eyes should stack vertically");

const away = api.poseForHeading(-Math.PI / 2, 0);
assert.strictEqual(away.away, true);
assert.strictEqual(away.eyeLOp, 0);
assert.strictEqual(away.eyeROp, 0);
assert.strictEqual(away.beakOp, 0);

const stretched = api.poseForHeading(0, 1);
const relaxed = api.poseForHeading(0, 0);
assert.ok(stretched.head[1] < relaxed.head[1], "head should lift when stretched");
assert.ok(stretched.head[0] > relaxed.head[0], "head should reach forward when stretched");

// clampBox keeps bubble / note strictly on screen and below Dynamic Island
const [bx, by] = api.clampBox(-30, 10, 48, 22, 393, 852, 62, 10);
assert.strictEqual(bx, 10);
assert.strictEqual(by, 62);
const [bx2, by2] = api.clampBox(380, 900, 48, 22, 393, 852, 62, 10);
assert.strictEqual(bx2, 393 - 48 - 10);
assert.strictEqual(by2, 852 - 22 - 10);

// pickTarget & pickNoteDrop bounds
for (let i = 0; i < 200; i++) {
  const t = api.pickTarget([196, 400], 393, 852, 1);
  assert.ok(t[0] >= 18 && t[0] <= 375 && t[1] >= 66 && t[1] <= 826);
  assert.ok(Math.hypot(t[0] - 196, t[1] - 400) >= 65);
}
for (let i = 0; i < 50; i++) {
  const awayT = api.pickTarget([200, 420], 393, 852, 1, Math.random, [200, 420], 110);
  assert.ok(Math.hypot(awayT[0] - 200, awayT[1] - 420) >= 110);
}
for (const r of [0, 0.5, 1]) {
  const [nx, ny] = api.pickNoteDrop(393, 852, () => r);
  assert.ok(nx >= 56 && nx <= 393 - 56 && ny >= 92 && ny <= 852 - 42);
}

// exitPoint & pickAction
assert.ok(api.exitPoint([350, 300], 393, 852, 1)[0] > 393);
assert.ok(api.exitPoint([40, 300], 393, 852, 1)[0] < 0);
assert.strictEqual(api.pickAction({ honk: true, notes: true }, () => 0.05), "note");
assert.strictEqual(api.pickAction({ honk: true, notes: true }, () => 0.15), "honk");

console.log("Goose: pure 360-degree geometry and decision checks ok");
