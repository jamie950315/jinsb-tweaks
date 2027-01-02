// Pure geometry, 360-degree pose projection, layout, and decision checks for Goose/tweak.js.
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "../source/tweaks/Goose/tweak.js"), "utf8");
const api = new Function("cls", "pref", "log", "onPrefs", "onSwitch", "after", "every", "whenGone", "device",
  src + "\nreturn { VERSION, BOX, quadAt, quadAngle, makeCurve, curveLen, clampBox, clampOnScreen, remapPos, angleDiff, poseForHeading, pickTarget, pickNoteDrop, pickEdgePoint, exitPoint, walkDuration, orientationLayout, rotZMatrix, pickAction, frameRateRange, restDurationForState, computeMode, isDisplayActiveState, mischiefAvgPause, mischiefPause, peekPause, choosePrank, pickPrankIcon, hitTestGoose, isBadgeChaseTap, recordStartle, skidOffset, nearestIndices, findGapSpots, pickRestSpot, isCornerSafeForPeek, pickPeekSpot, inRect };")(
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

// exitPoint, pickEdgePoint, walkDuration & pickAction
assert.ok(api.exitPoint([350, 300], 393, 852, 1)[0] > 393);
assert.ok(api.exitPoint([40, 300], 393, 852, 1)[0] < 0);
assert.strictEqual(api.pickAction({ honk: true, notes: true }, () => 0.05), "note");
assert.strictEqual(api.pickAction({ honk: true, notes: true }, () => 0.15), "honk");

// Random edge points cover all 4 edges, avoid corners, and clear the full 42x42 box at scale 1.8.
const seenEdges = new Set();
const maxScale = 1.8;
const boxLeft = 21 * maxScale, boxRight = 21 * maxScale, boxTop = 29 * maxScale, boxBot = 13 * maxScale;
for (const [sw, sh] of [[393, 852], [852, 393]]) {
  seenEdges.clear();
  for (let i = 0; i < 400; i++) {
    const [ex, ey] = api.pickEdgePoint(sw, sh, maxScale);
    if (ey < 0) {
      seenEdges.add("top");
      assert.ok(ey + boxBot < 0, `top edge point not fully outside: ${ey}`);
      assert.ok(ex >= 50 && ex <= sw - 50, `top edge point too close to corner: ${ex}`);
    } else if (ex > sw) {
      seenEdges.add("right");
      assert.ok(ex - boxLeft > sw, `right edge point not fully outside: ${ex}`);
      assert.ok(ey >= 75 && ey <= sh - 75, `right edge point too close to corner: ${ey}`);
    } else if (ey > sh) {
      seenEdges.add("bottom");
      assert.ok(ey - boxTop > sh, `bottom edge point not fully outside: ${ey}`);
      assert.ok(ex >= 50 && ex <= sw - 50, `bottom edge point too close to corner: ${ex}`);
    } else if (ex < 0) {
      seenEdges.add("left");
      assert.ok(ex + boxRight < 0, `left edge point not fully outside: ${ex}`);
      assert.ok(ey >= 75 && ey <= sh - 75, `left edge point too close to corner: ${ey}`);
    } else {
      assert.fail(`edge point not outside screen (${sw}x${sh}): ${ex}, ${ey}`);
    }
  }
  assert.deepStrictEqual([...seenEdges].sort(), ["bottom", "left", "right", "top"]);
}

// walkDuration uses walking speed (66 * speed) and clamps to ~5s max
assert.ok(Math.abs(api.walkDuration(132, 1.0) - 2.0) < 1e-6);
assert.ok(Math.abs(api.walkDuration(132, 2.0) - 1.0) < 1e-6);
assert.strictEqual(api.walkDuration(1000, 1.0), 5.0);
assert.strictEqual(api.walkDuration(1000, 0.5), 5.0);
assert.strictEqual(api.walkDuration(5, 2.0), 0.4);

// Orientation layout mapping & Z rotation matrix
assert.deepStrictEqual(api.orientationLayout(1, 393, 852), { ori: 1, w: 393, h: 852, angle: 0 });
assert.deepStrictEqual(api.orientationLayout(2, 393, 852), { ori: 2, w: 393, h: 852, angle: Math.PI });
assert.deepStrictEqual(api.orientationLayout(3, 393, 852), { ori: 3, w: 852, h: 393, angle: Math.PI / 2 });
assert.deepStrictEqual(api.orientationLayout(4, 393, 852), { ori: 4, w: 852, h: 393, angle: -Math.PI / 2 });
assert.deepStrictEqual(api.rotZMatrix(0), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
assert.deepStrictEqual(api.rotZMatrix(Math.PI / 2), [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
assert.deepStrictEqual(api.rotZMatrix(-Math.PI / 2), [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
assert.deepStrictEqual(api.rotZMatrix(Math.PI), [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

// remapPos preserves relative coordinates and clamps inside new bounds
const rm = api.remapPos([196.5, 426], 393, 852, 852, 393, 1);
assert.ok(Math.abs(rm[0] - 426) < 1e-6 && Math.abs(rm[1] - 196.5) < 1e-6);
const rmClamped = api.remapPos([-50, 900], 393, 852, 852, 393, 1.8);
assert.ok(rmClamped[0] >= 18 * 1.8 && rmClamped[1] <= 393 - 26);

// Power controls: frame rate range, shared rest duration, mode gating, display state
assert.deepStrictEqual(api.frameRateRange(30), [15, 30, 30]);
assert.deepStrictEqual(api.frameRateRange(15), [15, 15, 15]);
assert.deepStrictEqual(api.frameRateRange(60), [15, 60, 60]);
assert.deepStrictEqual(api.frameRateRange(5), [15, 15, 15]);
assert.deepStrictEqual(api.frameRateRange(120), [15, 60, 60]);

assert.strictEqual(api.restDurationForState(0, "動一下就消失", true), 0);
assert.strictEqual(api.restDurationForState(20, "動一下就消失", false), 20);
assert.strictEqual(api.restDurationForState(20, "動一下就消失", true), 0);
assert.strictEqual(api.restDurationForState(20, "照常", true), 20);
assert.strictEqual(api.restDurationForState(20, "不出現", true), 20);

const basePrefs = { lock: false, inapp: "動一下就消失", lowpower: true };
const baseEnv = { on: true, screenActive: true, locked: false, inAppNow: false, lowPower: false };
assert.strictEqual(api.computeMode(basePrefs, baseEnv), "run");
assert.strictEqual(api.computeMode(basePrefs, { ...baseEnv, on: false }), "off");
assert.strictEqual(api.computeMode(basePrefs, { ...baseEnv, screenActive: false }), "hidden");
assert.strictEqual(api.computeMode(basePrefs, { ...baseEnv, locked: true }), "hidden");
assert.strictEqual(api.computeMode({ ...basePrefs, lock: true }, { ...baseEnv, locked: true }), "run");
assert.strictEqual(api.computeMode({ ...basePrefs, inapp: "不出現" }, { ...baseEnv, inAppNow: true }), "hidden");
assert.strictEqual(api.computeMode(basePrefs, { ...baseEnv, inAppNow: true }), "run");
assert.strictEqual(api.computeMode(basePrefs, { ...baseEnv, inAppNow: true, vanished: true }), "hidden");
assert.strictEqual(api.computeMode(basePrefs, { ...baseEnv, inAppNow: true, vanished: true, locked: true }), "hidden");
assert.strictEqual(api.computeMode({ ...basePrefs, lock: true }, { ...baseEnv, inAppNow: true, vanished: true, locked: true }), "run");
assert.strictEqual(api.computeMode({ ...basePrefs, inapp: "照常" }, { ...baseEnv, inAppNow: true, vanished: true }), "run");
assert.strictEqual(api.computeMode(basePrefs, { ...baseEnv, lowPower: true }), "paused");
assert.strictEqual(api.computeMode(basePrefs, { ...baseEnv, inAppNow: true, vanished: true, lowPower: true }), "hidden");
assert.strictEqual(api.computeMode({ ...basePrefs, lowpower: false }, { ...baseEnv, lowPower: true }), "run");

assert.strictEqual(api.isDisplayActiveState(true, false, 2), true);
assert.strictEqual(api.isDisplayActiveState(false, false, 2), false);
assert.strictEqual(api.isDisplayActiveState(true, true, 2), false);
assert.strictEqual(api.isDisplayActiveState(true, false, 0), false);
assert.strictEqual(api.isDisplayActiveState(true, false, 1), false);
assert.strictEqual(api.isDisplayActiveState(true, false, 3), false);
assert.strictEqual(api.isDisplayActiveState(true, false, null), true);

// Version & 0.3.0 pure logic checks
assert.strictEqual(api.VERSION, "0.3.0");

// Mischief pause distribution: 0 disabled, 1=45s, 6=10s, 10=4s, spread x0.5..x1.6
assert.strictEqual(api.mischiefAvgPause(0), 0);
assert.strictEqual(api.mischiefPause(0, () => 0.5), 0);
assert.ok(Math.abs(api.mischiefAvgPause(1) - 45) < 1e-6);
assert.ok(Math.abs(api.mischiefAvgPause(6) - 10) < 1e-6);
assert.ok(Math.abs(api.mischiefAvgPause(10) - 4) < 1e-6);
for (let m = 1; m < 10; m++) {
  assert.ok(api.mischiefAvgPause(m) > api.mischiefAvgPause(m + 1), `pause not decreasing at ${m}`);
}
assert.ok(Math.abs(api.mischiefPause(6, () => 0) - 5) < 1e-6);
assert.ok(Math.abs(api.mischiefPause(6, () => 1) - 16) < 1e-6);

// Peek pause distribution: spread x0.5..x1.7, first >= 10s
assert.ok(Math.abs(api.peekPause(40, false, () => 0) - 20) < 1e-6);
assert.ok(Math.abs(api.peekPause(40, false, () => 1) - 68) < 1e-6);
assert.strictEqual(api.peekPause(10, true, () => 0), 10);
assert.strictEqual(api.peekPause(10, false, () => 0), 5);
assert.ok(Math.abs(api.peekPause(180, false, () => 1) - 306) < 1e-6);

// Prank choice
assert.strictEqual(api.choosePrank({ peck: false, badge: false, canPeck: true, canBadge: true }), null);
assert.strictEqual(api.choosePrank({ peck: true, badge: true, canPeck: false, canBadge: false }), null);
assert.strictEqual(api.choosePrank({ peck: true, badge: true, canPeck: true, canBadge: false }), "peck");
assert.strictEqual(api.choosePrank({ peck: true, badge: true, canPeck: false, canBadge: true }), "badge");
assert.strictEqual(api.choosePrank({ peck: true, badge: true, canPeck: true, canBadge: true }, () => 0.1), "peck");
assert.strictEqual(api.choosePrank({ peck: true, badge: true, canPeck: true, canBadge: true }, () => 0.9), "badge");

// Icon selection: skip widgets, prefer last-used app for peck, avoid repeat, filter badges
const sampleItems = [
  { key: "w1", bundleId: "", isWidget: true, badgeText: "", frame: [24, 80, 160, 160] },
  { key: "p1", bundleId: "com.apple.Maps", isWidget: false, badgeText: "", frame: [28, 277, 64, 78] },
  { key: "p2", bundleId: "com.apple.MobileSMS", isWidget: false, badgeText: "3", frame: [119, 277, 64, 78] },
  { key: "p3", bundleId: "com.apple.mobilesafari", isWidget: false, badgeText: "1", frame: [210, 277, 64, 78] },
];
assert.strictEqual(api.pickPrankIcon(sampleItems, { forBadge: false, lastUsedBid: "com.apple.Maps" }).key, "p1");
assert.notStrictEqual(api.pickPrankIcon(sampleItems, { forBadge: false, lastUsedBid: "com.apple.Maps", lastKey: "p1" }).key, "p1");
assert.strictEqual(api.pickPrankIcon(sampleItems, { forBadge: true, lastKey: "p2" }).key, "p3");
assert.strictEqual(api.pickPrankIcon([sampleItems[0]], { forBadge: false }), null);

// Hit tests & badge chase
const gPos = [[100, 200], [250, 500]];
assert.strictEqual(api.hitTestGoose([120, 210], gPos, 1, 34).index, 0);
assert.strictEqual(api.hitTestGoose([150, 200], gPos, 1, 34), null);
assert.strictEqual(api.hitTestGoose([150, 200], gPos, 1.6, 34).index, 0);
assert.strictEqual(api.isBadgeChaseTap([150, 200], [100, 200], true, 60, 34, 1), true);
assert.strictEqual(api.isBadgeChaseTap([150, 200], [100, 200], false, 60, 34, 1), false);
assert.strictEqual(api.isBadgeChaseTap([120, 200], [100, 200], false, 60, 34, 1), true);
assert.strictEqual(api.isBadgeChaseTap([170, 200], [100, 200], true, 60, 34, 1), false);

// Startle counter & cross threshold
let st = api.recordStartle([], 1000);
assert.strictEqual(st.cross, false);
st = api.recordStartle(st.timestamps, 3000);
assert.strictEqual(st.cross, false);
st = api.recordStartle(st.timestamps, 5000);
assert.strictEqual(st.cross, true);
st = api.recordStartle([1000, 2000], 9500);
assert.strictEqual(st.cross, false);
assert.strictEqual(st.timestamps.length, 1);

// Skid offset & nearestIndices
assert.ok(api.skidOffset(-1, () => 0) === -30 && api.skidOffset(-1, () => 1) === -50);
assert.ok(api.skidOffset(1, () => 0) === 30 && api.skidOffset(1, () => 1) === 50);
assert.deepStrictEqual(api.nearestIndices([[10, 10], [200, 200], [20, 20]], [0, 0], 2), [0, 2]);

// Gap spots avoid icon centers and stay on screen
const iconFrames = [
  [28, 277, 64, 78], [119, 277, 64, 78], [210, 277, 64, 78], [301, 277, 64, 78],
  [28, 376, 64, 78], [119, 376, 64, 78],
];
const gaps = api.findGapSpots(iconFrames, 393, 852, 1);
assert.ok(gaps.length >= 4, "should find resting gap spots");
for (const p of gaps) {
  assert.ok(p[0] >= 18 && p[0] <= 375 && p[1] >= 88 && p[1] <= 826);
  for (const r of iconFrames) {
    assert.ok(!api.inRect(p, r, 2), `gap spot inside icon rect: ${p} vs ${r}`);
  }
}
const restPt = api.pickRestSpot([100, 300], iconFrames, 393, 852, 1, () => 0.25);
assert.ok(restPt && restPt.length === 2);

// Peek spots avoid center of top/bottom edges & differ from previous edge
assert.strictEqual(api.isCornerSafeForPeek(196, "top", 393), false);
assert.strictEqual(api.isCornerSafeForPeek(196, "bottom", 393), false);
assert.strictEqual(api.isCornerSafeForPeek(40, "top", 393), true);
assert.strictEqual(api.isCornerSafeForPeek(360, "bottom", 393), true);
let prevEdge = null, prevPos = null;
for (const [sw, sh] of [[393, 852], [852, 393]]) {
  for (let i = 0; i < 120; i++) {
    const pk = api.pickPeekSpot(sw, sh, 1, prevEdge, prevPos);
    if (prevEdge) assert.notStrictEqual(pk.edge, prevEdge, "peek should not repeat edge");
    if (pk.edge === "top" || pk.edge === "bottom") {
      assert.ok(api.isCornerSafeForPeek(pk.peekPos[0], pk.edge, sw), `unsafe ${pk.edge} x=${pk.peekPos[0]} for sw=${sw}`);
    }
    if (pk.edge === "left") assert.ok(pk.hiddenPos[0] < 0 && pk.peekPos[0] > 0 && pk.peekPos[0] <= 22);
    if (pk.edge === "right") assert.ok(pk.hiddenPos[0] > sw && pk.peekPos[0] < sw && pk.peekPos[0] >= sw - 22);
    prevEdge = pk.edge; prevPos = pk.peekPos;
  }
}

// Static hygiene checks for power requirements & hook safety
assert.ok(!src.includes("removedOnCompletion_(false)"), "must not keep finished animations");
assert.ok(!src.includes("every("), "must not use repeating every() timer");
assert.ok(!src.includes("frontDisplayDidChange"), "must not hook frontDisplayDidChange:");
assert.ok(!src.includes("folderViewDidScroll:"), "must not hook per-frame folderViewDidScroll:");
assert.ok(!src.includes("SBLogWindowTestRecipe"), "must not reuse TapLock target class");
assert.ok(!src.includes("SBReachabilityTestRecipe"), "must not reuse Gravity target class");
assert.ok(!src.includes("setShadowColor_"), "must not set layer shadow without shadowPath");
assert.ok(!src.includes("setShadowOpacity_"), "must not set layer shadowOpacity");
assert.ok(!src.includes("setAnimationDuration_("), "must not use implicit CATransaction turn animation");
assert.ok(!src.includes("VANISH_DUR"), "must remove unused fade constants");
assert.ok(!src.includes("STAND_DUR"), "must remove unused stand constant");
assert.ok(!src.includes("APPEAR_DUR"), "must remove unused appear constant");
assert.ok(!src.includes("fadeGeese"), "must remove unused fadeGeese function");
assert.ok(!src.includes("goneViews"), "must not retain badge views via goneViews");
assert.ok(!src.includes("setAlpha_("), "must not mutate badge view alpha directly");
assert.ok(src.includes("lpmPaused"), "must use unified lpmPaused helper");
assert.ok(src.includes("g.legTok"), "must guard per-goose leg callbacks with legTok");
assert.ok(src.includes("setPreferredFrameRateRange_"), "must cap animation frame rate");

console.log("Goose: pure 360-degree geometry, reaction, mischief, peek, and power checks ok");
