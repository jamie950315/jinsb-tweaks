// Goose for jinsb, iOS 27: small, flat, outline-free 360-degree cartoon geese above Home Screen and apps.
// In apps (default mode), geese walk off random screen edges after appsecs and walk back in on Home.
// The overlay window stays portrait-fixed via SBSystemApertureCaptureVisibilityShimViewController and rotates
// a single container CALayer to match activeInterfaceOrientation in landscape.
// Power-friendly design: every animation (including explicit turn transitions) carries preferredFrameRateRange,
// no repeating timers or kept finished animations, shared active/rest cycles idle at 0%, and hooks stop work
// when the display is off/dimmed, locked (unless enabled), hidden or gone in apps, or in Low Power Mode.
const VERSION = "0.2.1", BOX = 42, MAX_MUD = 32, MAX_NOTES = 4, COLOR_MAX = 64;
const TOP_SAFE = 62, BOTTOM_SAFE = 26, EDGE_X = 18, NOTE_W = 92, NOTE_H = 44;
const TURN_DUR = 0.22, REST_FADE_DUR = 0.35, EXIT_STAGGER = 0.8, MAX_WALK_DUR = 5.0;
const EDGE_OUT_X = 28, EDGE_OUT_TOP = 28, EDGE_OUT_BOT = 38;
const INAPP_NORMAL = "\u7167\u5e38", INAPP_FADE = "\u52d5\u4e00\u4e0b\u5c31\u6d88\u5931", INAPP_HIDE = "\u4e0d\u51fa\u73fe";
const BODY_COLORS = [
  [1, 1, 1],             // #FFFFFF white
  [0.941, 0.400, 0.169], // #F0662B orange
  [0.933, 0.184, 0.753], // #EE2FC0 magenta
  [0.933, 0.267, 0.137], // #EE4423 red-orange
  [0.941, 0.498, 0.169], // #F07F2B light orange
];
const ORANGE = [0.949, 0.569, 0.188]; // #F29130 beak & feet
const BLACK = [0, 0, 0];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const prefNum = (k, lo, hi, fb) => { const n = Number(pref(k)); return Number.isFinite(n) ? clamp(n, lo, hi) : fb; };
const prefChoice = (k, opts, fb) => { const v = pref(k); return typeof v === "string" && opts.indexOf(v) >= 0 ? v : fb; };
const settings = () => ({
  count: Math.round(prefNum("count", 1, 4, 2)),
  scale: prefNum("size", 60, 180, 100) / 100,
  speed: prefNum("speed", 50, 200, 100) / 100,
  fps: Math.round(prefNum("fps", 15, 60, 30) / 5) * 5,
  active: prefNum("active", 5, 120, 20),
  rest: prefNum("rest", 0, 300, 0),
  inapp: prefChoice("inapp", [INAPP_NORMAL, INAPP_FADE, INAPP_HIDE], INAPP_FADE),
  appsecs: prefNum("appsecs", 3, 60, 8),
  lowpower: pref("lowpower") !== false,
  colors: pref("colors") !== false,
  honk: pref("honk") !== false,
  mud: pref("mud") !== false,
  notes: pref("notes") !== false,
  lock: pref("lock") === true,
  text: String(pref("text") == null ? "peace was never an option" : pref("text")),
});

// Pure power/state helpers (also exercised by test/goose.js).
function frameRateRange(fps) {
  const f = clamp(Math.round(Number(fps) || 30), 15, 60);
  return [Math.min(15, f), f, f];
}
function restDurationForState(restSec, inapp, inAppNow) {
  const r = Math.max(0, Number(restSec) || 0);
  if (r <= 0) return 0;
  return inAppNow && inapp === INAPP_FADE ? 0 : r; // such a visit ends by walking off instead
}
function orientationLayout(ori, baseW, baseH) {
  const o = Number(ori) || 1;
  // Relative to a portrait-fixed window: LandscapeRight (3) is +90 deg, LandscapeLeft (4) is -90 deg.
  if (o === 3) return { ori: 3, w: baseH, h: baseW, angle: Math.PI / 2 };
  if (o === 4) return { ori: 4, w: baseH, h: baseW, angle: -Math.PI / 2 };
  if (o === 2) return { ori: 2, w: baseW, h: baseH, angle: Math.PI };
  return { ori: 1, w: baseW, h: baseH, angle: 0 };
}
function rotZMatrix(a) {
  const c = Math.abs(Math.cos(a)) < 1e-12 ? 0 : Math.cos(a);
  const s = Math.abs(Math.sin(a)) < 1e-12 ? 0 : Math.sin(a);
  return [c, s, 0, 0, s === 0 ? 0 : -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}
function clampOnScreen(pos, scale, sw, sh) {
  const padX = EDGE_X * Math.max(0.8, scale), minY = TOP_SAFE + 26 * scale, maxY = Math.max(minY + 20, sh - BOTTOM_SAFE);
  return [clamp(pos[0], padX, Math.max(padX, sw - padX)), clamp(pos[1], minY, maxY)];
}
function remapPos(pos, oldW, oldH, newW, newH, scale) {
  const rx = clamp((Number(pos[0]) || 0) / Math.max(1, oldW), 0, 1);
  const ry = clamp((Number(pos[1]) || 0) / Math.max(1, oldH), 0, 1);
  return clampOnScreen([rx * newW, ry * newH], scale, newW, newH);
}
function walkDuration(dist, speed, minDur = 0.4, maxDur = MAX_WALK_DUR) {
  return clamp(dist / (66 * Math.max(0.1, Number(speed) || 1)), minDur, maxDur);
}
function computeMode(s, env) {
  if (!env.on) return "off";
  if (!env.screenActive) return "hidden";
  if (!s.lock && env.locked) return "hidden";
  if (s.inapp === INAPP_HIDE && env.inAppNow) return "hidden";
  if (s.inapp === INAPP_FADE && env.vanished && !env.locked) return "hidden";
  if (s.lowpower && env.lowPower) return "paused";
  return "run";
}
function isDisplayActiveState(screenOn, screenDim, blsState) {
  if (screenOn === false) return false;
  if (screenDim === true) return false;
  // On iOS 27.0 simulator, BLSBacklight.sharedBacklight().backlightState() is 2 when ActiveOn.
  if (blsState !== null && blsState !== undefined && Number(blsState) !== 2) return false;
  return true;
}

// Pure geometry & 360-degree oblique projection helpers (also exercised by test/goose.js).
const quadAt = (p0, cp, p1, t) => { const u = 1 - t; return [u * u * p0[0] + 2 * u * t * cp[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * cp[1] + t * t * p1[1]]; };
const quadAngle = (p0, cp, p1, t) => Math.atan2(2 * (1 - t) * (cp[1] - p0[1]) + 2 * t * (p1[1] - cp[1]), 2 * (1 - t) * (cp[0] - p0[0]) + 2 * t * (p1[0] - cp[0]));
const makeCurve = (p0, p1, bend) => { const dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.hypot(dx, dy) || 1; return [(p0[0] + p1[0]) / 2 - (dy / len) * bend, (p0[1] + p1[1]) / 2 + (dx / len) * bend]; };
const curveLen = (p0, cp, p1) => { let d = 0, q0 = p0; for (let i = 1; i <= 10; i++) { const q = quadAt(p0, cp, p1, i / 10); d += Math.hypot(q[0] - q0[0], q[1] - q0[1]); q0 = q; } return d; };
const clampBox = (x, y, w, h, sw, sh, topSafe, pad) => [clamp(x, pad, Math.max(pad, sw - w - pad)), clamp(y, topSafe, Math.max(topSafe, sh - h - pad))];
const angleDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

// Oblique 3D -> 2D projection inside the 42x42 box (ground center at 21, 27).
// Two thick round-capped capsules (tail->chest, chest->head) naturally form the iconic bean/heart/pill silhouettes.
function poseForHeading(angle, stretch = 0) {
  const fx = Math.cos(angle), fy = Math.sin(angle), rx = -fy, ry = fx;
  const cx = BOX / 2, cy = 27.5;
  const proj = (x, y, z) => [cx + x, cy + y * 0.78 - z * 0.90];
  const tail = proj(-5.4 * fx, -5.4 * fy, 7.6);
  const chest = proj((3.6 + stretch * 1.2) * fx, (3.6 + stretch * 1.2) * fy, 3.4);
  const head = proj((3.8 + stretch * 2.0) * fx, (3.8 + stretch * 2.0) * fy, 12.2 + stretch * 1.4);
  const up = Math.max(0, -fy);
  const eyeDist = 1.6, eyeSpread = 2.7, eyeZ = 12.5 + stretch * 1.4;
  const eyeL = proj((3.8 + stretch * 2.0 + eyeDist) * fx - eyeSpread * rx, (3.8 + stretch * 2.0 + eyeDist) * fy - eyeSpread * ry, eyeZ);
  const eyeR = proj((3.8 + stretch * 2.0 + eyeDist) * fx + eyeSpread * rx, (3.8 + stretch * 2.0 + eyeDist) * fy + eyeSpread * ry, eyeZ);
  // Lift beak smoothly on upward diagonals so the lower eye clears beneath it instead of sitting centered on it.
  const beak = proj((3.8 + stretch * 2.0 + 4.4 + 0.5 * up) * fx, (3.8 + stretch * 2.0 + 4.4 + 0.5 * up) * fy, 9.6 + stretch * 1.2 + 5.2 * up);
  const footL = proj(-1.8 * fx - 4.7 * rx, -1.8 * fy - 4.7 * ry, -0.4);
  const footR = proj(-1.8 * fx + 4.7 * rx, -1.8 * fy + 4.7 * ry, -0.4);
  // Show both eyes and beak across all front, diagonal, and sideways headings; hide only when walking away.
  const away = fy < -0.78;
  const faceFront = fy >= -0.72;
  return { fx, fy, tail, chest, head, eyeL, eyeR, beak, footL, footR, away, faceFront, eyeLOp: away ? 0 : 1, eyeROp: away ? 0 : 1, beakOp: away ? 0 : 1 };
}

function pickTarget(from, sw, sh, scale, r = Math.random, avoid = null, avoidDist = 0) {
  const padX = EDGE_X * Math.max(0.8, scale), minY = TOP_SAFE + 26 * scale, maxY = Math.max(minY + 20, sh - BOTTOM_SAFE);
  const yFloor = r() < 0.08 ? Math.max(TOP_SAFE + 8, minY - 22) : minY;
  for (let i = 0; i < 10; i++) {
    const x = padX + r() * Math.max(20, sw - padX * 2), y = yFloor + r() * Math.max(20, maxY - yFloor);
    if (Math.hypot(x - from[0], y - from[1]) >= 65 && (!avoid || Math.hypot(x - avoid[0], y - avoid[1]) >= avoidDist)) return [x, y];
  }
  return [from[0] < sw / 2 ? sw - padX : padX, from[1] < sh / 2 ? maxY - 20 : yFloor + 20];
}
function pickNoteDrop(sw, sh, r = Math.random) {
  const [x, y] = clampBox(10 + r() * Math.max(1, sw - NOTE_W - 20), TOP_SAFE + 12 + r() * Math.max(1, sh - TOP_SAFE - NOTE_H - 34), NOTE_W, NOTE_H, sw, sh, TOP_SAFE + 8, 10);
  return [x + NOTE_W / 2, y + NOTE_H / 2];
}
function pickEdgePoint(sw, sh, scale, r = Math.random) {
  const edge = Math.min(3, Math.floor(r() * 4));
  const u = clamp(r(), 0, 1);
  const padX = Math.min(sw * 0.25, 52), padY = Math.min(sh * 0.25, 80);
  const x = padX + u * Math.max(1, sw - padX * 2);
  const y = padY + u * Math.max(1, sh - padY * 2);
  if (edge === 0) return [x, -EDGE_OUT_TOP * scale];       // top
  if (edge === 1) return [sw + EDGE_OUT_X * scale, y];     // right
  if (edge === 2) return [x, sh + EDGE_OUT_BOT * scale];   // bottom
  return [-EDGE_OUT_X * scale, y];                         // left
}
const exitPoint = (from, sw, sh, scale) => [from[0] > sw / 2 ? sw + EDGE_OUT_X * scale : -EDGE_OUT_X * scale, clamp(from[1] + rand(-24, 24), TOP_SAFE + 40, sh - 44)];
function pickAction(s, r = Math.random) {
  const x = r();
  if (s.notes && x < 0.06) return "note";
  if (s.honk && x < 0.22) return "honk";
  return x < 0.40 ? "stand" : x < 0.58 ? "run" : "walk";
}

// Cached classes, retained UIColors (bounded), retained UIBezierPaths, and reusable Core Animation templates.
let K = null, P = null, A = null, colorCache = new Map();
let backlight = null, blsBacklight = null, lockMgr = null, procInfo = null, switcherCtrl = null;
let canScreenOn = false, canScreenDim = false, canBlsState = false, canLocked = false, canLpm = false, canEnvMode = false;
let hasFpsRange = null, curFps = 30;

const has = (o, sel) => !!o && typeof o.respondsToSelector_ === "function" && !!o.respondsToSelector_(sel);
const classHas = (name, sel) => { const c = cls(name); return !!c && typeof c.instancesRespondToSelector_ === "function" && !!c.instancesRespondToSelector_(sel); };

function capAnim(a, fps) {
  if (!a) return a;
  if (hasFpsRange === null) hasFpsRange = has(a, "setPreferredFrameRateRange:");
  if (hasFpsRange) a.setPreferredFrameRateRange_(frameRateRange(fps));
  return a;
}
function applyFpsTemplates(fps) {
  curFps = fps;
  if (!A) return;
  const rng = frameRateRange(fps);
  if (hasFpsRange === null) hasFpsRange = has(A.pos, "setPreferredFrameRateRange:");
  if (!hasFpsRange) return;
  for (const a of [A.pos, A.z, A.honkPop, A.honkOp, A.noteFade, A.lookX,
    A.walk.roll, A.walk.bob, A.walk.fl, A.walk.fr,
    A.run.roll, A.run.bob, A.run.fl, A.run.fr]) {
    a.setPreferredFrameRateRange_(rng);
  }
}

function initCaches() {
  if (K) return;
  K = {
    UIColor: cls("UIColor"), UIBezierPath: cls("UIBezierPath"), CATransaction: cls("CATransaction"),
    CAShapeLayer: cls("CAShapeLayer"), CALayer: cls("CALayer"), CATextLayer: cls("CATextLayer"),
    CAKeyframeAnimation: cls("CAKeyframeAnimation"), CABasicAnimation: cls("CABasicAnimation"),
    UIWindow: cls("UIWindow"), UIViewController: cls("UIViewController"), UIApplication: cls("UIApplication"),
    ShimVC: cls("SBSystemApertureCaptureVisibilityShimViewController"),
    NSProcessInfo: cls("NSProcessInfo"),
  };
  const bc = cls("SBBacklightController"), lm = cls("SBLockScreenManager"), blsCls = cls("BLSBacklight");
  backlight = bc && bc.respondsToSelector_("sharedInstanceForMainDisplayIfExists") ? bc.sharedInstanceForMainDisplayIfExists() : null;
  blsBacklight = blsCls && blsCls.respondsToSelector_("sharedBacklight") ? blsCls.sharedBacklight() : null;
  lockMgr = lm && lm.respondsToSelector_("sharedInstance") ? lm.sharedInstance() : null;
  procInfo = K.NSProcessInfo && K.NSProcessInfo.respondsToSelector_("processInfo") ? K.NSProcessInfo.processInfo() : null;
  canScreenOn = has(backlight, "screenIsOn");
  canScreenDim = has(backlight, "screenIsDim");
  canBlsState = has(blsBacklight, "backlightState");
  canLocked = has(lockMgr, "isUILocked");
  canLpm = has(procInfo, "isLowPowerModeEnabled");
  if (!canScreenOn) log("Goose: SBBacklightController screenIsOn unavailable");
  if (!canLocked) log("Goose: SBLockScreenManager isUILocked unavailable");
  if (!canLpm) log("Goose: NSProcessInfo isLowPowerModeEnabled unavailable");

  const mkDot = d => { const bp = K.UIBezierPath.bezierPathWithOvalInRect_([-d / 2, -d / 2, d, d]); return { bp, cg: bp.CGPath() }; };
  const mkOval = (w, h) => { const bp = K.UIBezierPath.bezierPathWithOvalInRect_([-w / 2, -h / 2, w, h]); return { bp, cg: bp.CGPath() }; };
  const mkP = fn => { const bp = K.UIBezierPath.bezierPath(); fn(bp); return { bp, cg: bp.CGPath() }; };
  P = {
    shadow: mkOval(19, 10), eye: mkDot(3.3), beak: mkDot(5.3), foot: mkDot(4.2),
    mud: mkP(p => { p.moveToPoint_([0, 0]); p.addLineToPoint_([3.8, -1.6]); p.moveToPoint_([0, 0]); p.addLineToPoint_([4.4, 0]); p.moveToPoint_([0, 0]); p.addLineToPoint_([3.8, 1.6]); }),
    honkTail: mkP(p => { p.moveToPoint_([20, 21]); p.addLineToPoint_([24, 26]); p.addLineToPoint_([28, 21]); p.closePath(); }),
    honkMask: (() => { const bp = K.UIBezierPath.bezierPathWithRect_([20.5, 19, 7, 3.5]); return { bp, cg: bp.CGPath() }; })(),
  };

  const mkRoll = (amp, step) => { const a = K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z"); a.setValues_([-amp, amp, -amp]); a.setDuration_(step); a.setRepeatCount_(1e6); return a; };
  const mkBob = (dy, step) => { const a = K.CAKeyframeAnimation.animationWithKeyPath_("transform.translation.y"); a.setValues_([0, -dy, 0]); a.setDuration_(step / 2); a.setRepeatCount_(1e6); return a; };
  const mkStep = (dy, step, ph) => { const a = K.CAKeyframeAnimation.animationWithKeyPath_("transform.translation.y"); a.setValues_([ph * dy, -ph * dy, ph * dy]); a.setDuration_(step); a.setRepeatCount_(1e6); return a; };
  const pos = K.CAKeyframeAnimation.animationWithKeyPath_("position"); pos.setDuration_(1); pos.setCalculationMode_("paced");
  const z = K.CABasicAnimation.animationWithKeyPath_("zPosition"); z.setDuration_(1);
  const honkPop = K.CAKeyframeAnimation.animationWithKeyPath_("transform.scale"); honkPop.setDuration_(1.3); honkPop.setKeyTimes_([0, 0.10, 0.18, 0.80, 1]); honkPop.setValues_([0.2, 1.18, 1, 1, 0.5]);
  const honkOp = K.CAKeyframeAnimation.animationWithKeyPath_("opacity"); honkOp.setDuration_(1.3); honkOp.setKeyTimes_([0, 0.08, 0.80, 1]); honkOp.setValues_([0, 1, 1, 0]);
  const noteFade = K.CAKeyframeAnimation.animationWithKeyPath_("opacity"); noteFade.setDuration_(9.0); noteFade.setKeyTimes_([0, 8 / 9, 1]); noteFade.setValues_([1, 1, 0]);
  const lookX = K.CAKeyframeAnimation.animationWithKeyPath_("transform.translation.x"); lookX.setValues_([0, 2.2, -2.0, 2.4, 0]); lookX.setKeyTimes_([0, 0.25, 0.55, 0.8, 1]); lookX.setDuration_(2.2);
  A = {
    pos, z,
    walk: { roll: mkRoll(0.085, 0.42), bob: mkBob(1.5, 0.42), fl: mkStep(1.6, 0.42, 1), fr: mkStep(1.6, 0.42, -1) },
    run: { roll: mkRoll(0.14, 0.22), bob: mkBob(2.1, 0.22), fl: mkStep(2.3, 0.22, 1), fr: mkStep(2.3, 0.22, -1) },
    honkPop, honkOp, noteFade, lookX,
  };
  applyFpsTemplates(settings().fps);
}

function cg(rgb, a = 1) {
  const k = rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a;
  let e = colorCache.get(k);
  if (!e) {
    const uiColor = K.UIColor.colorWithRed_green_blue_alpha_(rgb[0], rgb[1], rgb[2], a);
    e = { ui: uiColor, cg: uiColor.CGColor() }; // retain UIColor so JSPtr never dangles in SpringBoard
    if (colorCache.size >= COLOR_MAX) colorCache.delete(colorCache.keys().next().value);
    colorCache.set(k, e);
  }
  return e.cg;
}
function mkSeg(p0, p1) {
  const bp = K.UIBezierPath.bezierPath(); bp.moveToPoint_(p0); bp.addLineToPoint_(p1);
  // cg is the raw pointer for setPath_; animation values need the object form.
  return { bp, cg: bp.CGPath(), obj: bp.performSelector_("CGPath") };
}
function mkCurve(from, cp, to) {
  const bp = K.UIBezierPath.bezierPath(); bp.moveToPoint_(from); bp.addQuadCurveToPoint_controlPoint_(to, cp);
  return { bp, cg: bp.CGPath() };
}
const noAnim = fn => { const T = K.CATransaction; T.begin(); T.setDisableActions_(true); try { fn(); } finally { T.commit(); } };

const displayActive = () => isDisplayActiveState(
  backlight && canScreenOn ? !!backlight.screenIsOn() : true,
  backlight && canScreenDim ? !!backlight.screenIsDim() : false,
  blsBacklight && canBlsState ? Number(blsBacklight.backlightState()) : null
);
const isLocked = () => !!lockMgr && canLocked && !!lockMgr.isUILocked();
const isLowPower = () => !!procInfo && canLpm && !!procInfo.isLowPowerModeEnabled();
// 1 = Home Screen, 2 = app switcher, 3 = app
const envMode = () => (switcherCtrl && canEnvMode ? Number(switcherCtrl.unlockedEnvironmentMode()) : 1);
const activeOri = () => {
  const app = K && K.UIApplication ? K.UIApplication.sharedApplication() : null;
  if (app && has(app, "activeInterfaceOrientation")) {
    const o = Number(app.activeInterfaceOrientation());
    if (o >= 1 && o <= 4) return o;
  }
  return 1;
};

function addTurnAnim(layer, keyPath, fromVal, toVal, fps) {
  const a = K.CABasicAnimation.animationWithKeyPath_(keyPath);
  a.setFromValue_(fromVal); a.setToValue_(toVal); a.setDuration_(TURN_DUR);
  capAnim(a, fps);
  layer.addAnimation_forKey_(a, "turn." + keyPath);
}

function dot(parent, pObj, color) {
  const l = K.CAShapeLayer.layer();
  l.setPath_(pObj.cg); l.setFillColor_(color); l.setStrokeColor_(null);
  parent.addSublayer_(l); return l;
}
function capsule(parent, width) {
  const l = K.CAShapeLayer.layer();
  l.setFrame_([0, 0, BOX, BOX]); l.setFillColor_(null); l.setLineWidth_(width); l.setLineCap_("round");
  parent.addSublayer_(l); return l;
}

function buildGoose(index) {
  const root = K.CALayer.layer(); root.setBounds_([0, 0, BOX, BOX]); root.setAnchorPoint_([0.5, 29 / BOX]);
  const shadow = dot(root, P.shadow, cg([0, 0, 0], 0.13)); shadow.setPosition_([BOX / 2, 27.5]);
  const wobble = K.CALayer.layer(); wobble.setBounds_([0, 0, BOX, BOX]); wobble.setAnchorPoint_([0.5, 27 / BOX]); wobble.setPosition_([BOX / 2, 27]);
  const footL = dot(wobble, P.foot, cg(ORANGE));
  const footR = dot(wobble, P.foot, cg(ORANGE));
  const body = capsule(wobble, 12.2);
  const neck = capsule(wobble, 10.6);
  const eyeL = dot(wobble, P.eye, cg(BLACK));
  const eyeR = dot(wobble, P.eye, cg(BLACK));
  const beak = dot(wobble, P.beak, cg(ORANGE));
  body.setZPosition_(2); neck.setZPosition_(3); beak.setZPosition_(4); eyeL.setZPosition_(5); eyeR.setZPosition_(5);
  footL.setZPosition_(1); footR.setZPosition_(1);
  root.addSublayer_(wobble);
  return {
    index, root, wobble, footL, footR, body, neck, eyeL, eyeR, beak,
    pos: [0, 0], angle: 0.7, stretch: 0, lastAngle: null, lastStretch: null,
    pose: null, bodyPathObj: null, neckPathObj: null, prevBodyPathObj: null, prevNeckPathObj: null,
    curveObj: null, carrying: false, justDropped: false, droppedAt: null,
    gait: "idle", colorsOn: null, lastScale: null, dead: false,
    walkState: "idle", // "idle" | "waitingIn" | "walkingIn" | "walkingOut" | "outside"
  };
}

function applyPose(g, angle, stretch, animate, fps) {
  if (g.lastAngle !== null && Math.abs(angleDiff(angle, g.lastAngle)) < 0.08 && stretch === g.lastStretch) return;
  const prevPose = g.pose, prevBody = g.bodyPathObj, prevNeck = g.neckPathObj;
  g.lastAngle = angle; g.lastStretch = stretch; g.angle = angle; g.stretch = stretch;
  const q = poseForHeading(angle, stretch);
  const bObj = mkSeg(q.tail, q.chest), nObj = mkSeg(q.chest, q.head);
  // Keep both previous and current UIBezierPath objects alive on the goose while Core Animation interpolates.
  g.prevBodyPathObj = prevBody; g.prevNeckPathObj = prevNeck;
  g.bodyPathObj = bObj; g.neckPathObj = nObj; g.pose = q;
  noAnim(() => {
    g.body.setPath_(bObj.cg); g.neck.setPath_(nObj.cg);
    g.eyeL.setPosition_(q.eyeL); g.eyeR.setPosition_(q.eyeR); g.beak.setPosition_(q.beak);
    g.footL.setPosition_(q.footL); g.footR.setPosition_(q.footR);
    g.eyeL.setOpacity_(q.eyeLOp); g.eyeR.setOpacity_(q.eyeROp); g.beak.setOpacity_(q.beakOp);
    const front = q.faceFront ? 3 : 1;
    g.neck.setZPosition_(front); g.beak.setZPosition_(front + 1); g.eyeL.setZPosition_(front + 2); g.eyeR.setZPosition_(front + 2);
  });
  if (animate && prevPose && prevBody && prevNeck) {
    const f = fps || curFps;
    addTurnAnim(g.body, "path", prevBody.obj, bObj.obj, f);
    addTurnAnim(g.neck, "path", prevNeck.obj, nObj.obj, f);
    addTurnAnim(g.eyeL, "position", prevPose.eyeL, q.eyeL, f);
    addTurnAnim(g.eyeR, "position", prevPose.eyeR, q.eyeR, f);
    addTurnAnim(g.beak, "position", prevPose.beak, q.beak, f);
    addTurnAnim(g.footL, "position", prevPose.footL, q.footL, f);
    addTurnAnim(g.footR, "position", prevPose.footR, q.footR, f);
    if (prevPose.eyeLOp !== q.eyeLOp) addTurnAnim(g.eyeL, "opacity", prevPose.eyeLOp, q.eyeLOp, f);
    if (prevPose.eyeROp !== q.eyeROp) addTurnAnim(g.eyeR, "opacity", prevPose.eyeROp, q.eyeROp, f);
    if (prevPose.beakOp !== q.beakOp) addTurnAnim(g.beak, "opacity", prevPose.beakOp, q.beakOp, f);
  }
}

function paintGoose(g, colorsOn) {
  if (g.colorsOn === colorsOn) return;
  g.colorsOn = colorsOn;
  const col = cg(BODY_COLORS[colorsOn ? g.index % BODY_COLORS.length : 0]);
  noAnim(() => { g.body.setStrokeColor_(col); g.neck.setStrokeColor_(col); });
}
const setScaleIfChanged = (g, scale) => {
  if (scale !== g.lastScale) { g.lastScale = scale; g.root.setTransform_([scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
};

let ui = null, winHidden = true, geese = [], muds = [], notes = [], honks = [];
let on = true, legGen = 0, phaseTok = 0, fadeTok = 0;
let baseW = 393, baseH = 852, curOri = 1, sw = 393, sh = 852;
// One visit to apps: after appsecs the geese walk off random edges and stay away until Home is back.
let vanished = false, visiting = false, visitTok = 0, needWalkIn = false;
let phase = "stopped", lastActiveSec = 20, lastRestDur = 20, envQueued = false;
const showWin = show => { if (ui && winHidden === show) { winHidden = !show; ui.win.setHidden_(!show); } };

function findScene() {
  const app = K.UIApplication.sharedApplication();
  if (app.respondsToSelector_("windowSceneManager")) {
    const sm = app.windowSceneManager();
    if (sm && sm.respondsToSelector_("embeddedDisplayWindowScene")) { const s = sm.embeddedDisplayWindowScene(); if (s) return s; }
  }
  for (const w of app.windows()) if (String(w.class()) === "SBHomeScreenWindow" && w.windowScene()) return w.windowScene();
  return null;
}
function applyContainerLayout(lay) {
  curOri = lay.ori; sw = lay.w; sh = lay.h;
  if (!ui) return;
  noAnim(() => {
    ui.container.setBounds_([0, 0, sw, sh]);
    ui.container.setPosition_([baseW / 2, baseH / 2]);
    ui.container.setTransform_(rotZMatrix(lay.angle));
    ui.mudLayer.setFrame_([0, 0, sw, sh]);
    ui.noteLayer.setFrame_([0, 0, sw, sh]);
    ui.gooseLayer.setFrame_([0, 0, sw, sh]);
    ui.fxLayer.setFrame_([0, 0, sw, sh]);
  });
}
// A window made while the phone is sideways starts out turned, and the fixed controller would keep it that way for good.
const ROTATE = "_rotateWindowToOrientation:updateStatusBar:duration:skipCallbacks:";
function keepPortrait(win, frame) {
  if (win.respondsToSelector_(ROTATE)) win._rotateWindowToOrientation_updateStatusBar_duration_skipCallbacks_(1, false, 0, true);
  else log("Goose: cannot straighten the overlay window");
  win.setFrame_(frame);
}
function ensureOverlay() {
  if (ui) return true;
  initCaches();
  const scene = findScene();
  if (!scene) { log("Goose: no SpringBoard window scene found"); return false; }
  const del = has(scene, "delegate") ? scene.delegate() : null;
  const sbCtx = has(del, "_sbWindowSceneContext") ? del._sbWindowSceneContext() : null;
  switcherCtrl = has(sbCtx, "switcherController") ? sbCtx.switcherController() : null;
  canEnvMode = has(switcherCtrl, "unlockedEnvironmentMode");
  if (!canEnvMode) log("Goose: SBSwitcherController unlockedEnvironmentMode unavailable");
  const scr = scene.screen();
  const b = has(scr, "fixedCoordinateSpace") ? scr.fixedCoordinateSpace().bounds() : scr.bounds();
  baseW = Math.min(b[2], b[3]) || device.width; baseH = Math.max(b[2], b[3]) || device.height;
  const lay = orientationLayout(activeOri(), baseW, baseH);
  curOri = lay.ori; sw = lay.w; sh = lay.h;
  const win = K.UIWindow.alloc().initWithWindowScene_(scene);
  if (!win) { log("Goose: failed to create overlay window"); return false; }
  win.setFrame_([0, 0, baseW, baseH]); win.setWindowLevel_(1000000);
  win.setBackgroundColor_(K.UIColor.clearColor());
  win.setUserInteractionEnabled_(false); win.layer().setAllowsHitTesting_(false);
  const vcCls = K.ShimVC || K.UIViewController;
  if (!K.ShimVC) log("Goose: SBSystemApertureCaptureVisibilityShimViewController unavailable, using UIViewController");
  const vc = vcCls.alloc().init(), host = vc.view();
  host.setFrame_([0, 0, baseW, baseH]); host.setBackgroundColor_(K.UIColor.clearColor());
  host.setUserInteractionEnabled_(false); host.layer().setAllowsHitTesting_(false);
  win.setRootViewController_(vc); keepPortrait(win, [0, 0, baseW, baseH]); win.setHidden_(false); winHidden = false;
  whenGone(win, "setHidden:", 1);
  const container = K.CALayer.layer();
  container.setAllowsHitTesting_(false);
  host.layer().addSublayer_(container);
  const mk = () => { const l = K.CALayer.layer(); l.setFrame_([0, 0, sw, sh]); l.setAllowsHitTesting_(false); container.addSublayer_(l); return l; };
  ui = { win, host, container, mudLayer: mk(), noteLayer: mk(), gooseLayer: mk(), fxLayer: mk() };
  applyContainerLayout(lay);
  return true;
}

const dropLayers = arr => { if (!arr.length) return; noAnim(() => { for (const l of arr) l.removeFromSuperlayer(); }); arr.length = 0; };
function fadeOutAndDrop(arr, fps) {
  if (!arr.length) return;
  let anyFade = false;
  const keep = [];
  noAnim(() => {
    for (const l of arr) {
      const pres = has(l, "presentationLayer") ? l.presentationLayer() : null;
      const op = pres ? Number(pres.opacity()) : Number(l.opacity());
      l.removeAllAnimations(); l.setOpacity_(0);
      if (!Number.isFinite(op) || op <= 0.02) { l.removeFromSuperlayer(); continue; }
      const a = K.CABasicAnimation.animationWithKeyPath_("opacity");
      a.setFromValue_(op); a.setToValue_(0); a.setDuration_(REST_FADE_DUR);
      capAnim(a, fps);
      l.addAnimation_forKey_(a, "restFade");
      keep.push(l); anyFade = true;
    }
  });
  arr.length = 0;
  for (const l of keep) arr.push(l);
  if (anyFade) {
    const myFade = ++fadeTok;
    after(REST_FADE_DUR + 0.05, () => {
      if (myFade === fadeTok) { dropLayers(muds); dropLayers(notes); }
    });
  }
}

function addMudBatch(p0, cp, p1, dur, scale, fps) {
  const count = clamp(Math.floor(curveLen(p0, cp, p1) / (16 * Math.max(0.85, scale))), 2, 9);
  noAnim(() => {
    while (muds.length + count > MAX_MUD) { const old = muds.shift(); if (old) old.removeFromSuperlayer(); }
    const brown = cg([0.46, 0.31, 0.19], 0.65), fadeDur = dur + 5.0, lw = 1.2 * Math.max(0.8, scale);
    for (let i = 1; i <= count; i++) {
      const t = i / (count + 1), q = quadAt(p0, cp, p1, t), ang = quadAngle(p0, cp, p1, t), off = 3.0 * scale * (i % 2 ? -1 : 1);
      const fl = K.CAShapeLayer.layer();
      fl.setFrame_([0, 0, 8, 6]); fl.setAnchorPoint_([0, 0]); fl.setPath_(P.mud.cg); fl.setFillColor_(null); fl.setStrokeColor_(brown);
      fl.setLineWidth_(lw); fl.setLineCap_("round"); fl.setPosition_([q[0] + Math.sin(ang) * off, q[1] - Math.cos(ang) * off]); fl.setOpacity_(0);
      fl.setValue_forKeyPath_(ang, "transform.rotation.z");
      const ts = clamp(t * dur / fadeDur, 0.01, 0.85);
      const a = K.CAKeyframeAnimation.animationWithKeyPath_("opacity");
      a.setDuration_(fadeDur);
      a.setKeyTimes_([0, Math.max(0.001, ts - 0.005), ts, clamp(ts + 2.4 / fadeDur, ts + 0.01, 0.95), 1]);
      a.setValues_([0, 0, 0.62, 0.48, 0]);
      capAnim(a, fps);
      fl.addAnimation_forKey_(a, "fade"); ui.mudLayer.addSublayer_(fl); muds.push(fl);
    }
  });
}

function showHonk(g, scale) {
  const bw = 48, bh = 22, [x, y] = clampBox(g.pos[0] + Math.cos(g.angle) * 10 * scale - bw / 2, g.pos[1] - 34 * scale - bh / 2, bw, bh, sw, sh, TOP_SAFE, 10);
  const b = K.CALayer.layer(); b.setBounds_([0, 0, bw, bh]); b.setPosition_([x + bw / 2, y + bh / 2]);
  b.setBackgroundColor_(cg([1, 1, 1], 0.96)); b.setBorderColor_(cg([0.15, 0.15, 0.18], 0.9)); b.setBorderWidth_(1.2); b.setCornerRadius_(8);
  b.setOpacity_(0);
  const tail = K.CAShapeLayer.layer(); tail.setPath_(P.honkTail.cg); tail.setFillColor_(cg([1, 1, 1], 0.96)); tail.setStrokeColor_(cg([0.15, 0.15, 0.18], 0.9)); tail.setLineWidth_(1.2); b.addSublayer_(tail);
  const mask = K.CAShapeLayer.layer(); mask.setPath_(P.honkMask.cg); mask.setFillColor_(cg([1, 1, 1], 0.98)); mask.setStrokeColor_(null); b.addSublayer_(mask);
  const txt = K.CATextLayer.layer(); txt.setFrame_([0, 4, bw, bh - 4]); txt.setContentsScale_(device.scale || 3);
  txt.setString_("HONK!"); txt.setFont_("Helvetica-Bold"); txt.setFontSize_(10.5); txt.setAlignmentMode_("center"); txt.setForegroundColor_(cg([0.12, 0.12, 0.14]));
  b.addSublayer_(txt);
  noAnim(() => ui.fxLayer.addSublayer_(b));
  honks.push(b);
  b.addAnimation_forKey_(A.honkPop, "pop"); b.addAnimation_forKey_(A.honkOp, "op");
  const myGen = legGen; after(1.45, () => { if (myGen === legGen) { noAnim(() => b.removeFromSuperlayer()); const i = honks.indexOf(b); if (i >= 0) honks.splice(i, 1); } });
}

function makeNote(text) {
  const n = K.CALayer.layer(); n.setBounds_([0, 0, NOTE_W, NOTE_H]);
  n.setBackgroundColor_(cg([1, 0.985, 0.91], 0.98)); n.setBorderColor_(cg([0.74, 0.72, 0.64], 0.9)); n.setBorderWidth_(0.9); n.setCornerRadius_(3);
  const tape = K.CALayer.layer(); tape.setFrame_([NOTE_W / 2 - 16, -3, 32, 7]); tape.setBackgroundColor_(cg([0.93, 0.42, 0.36], 0.65)); n.addSublayer_(tape);
  const t = K.CATextLayer.layer(); t.setFrame_([4, 8, NOTE_W - 8, NOTE_H - 12]); t.setContentsScale_(device.scale || 3);
  t.setString_(text || "..."); t.setFont_("ChalkboardSE-Regular"); t.setFontSize_(8.5); t.setWrapped_(true); t.setAlignmentMode_("center"); t.setForegroundColor_(cg([0.16, 0.16, 0.18]));
  n.addSublayer_(t); n.setValue_forKeyPath_(rand(-0.14, 0.14), "transform.rotation.z");
  noAnim(() => {
    while (notes.length >= MAX_NOTES) { const old = notes.shift(); if (old) old.removeFromSuperlayer(); }
    ui.noteLayer.addSublayer_(n);
  });
  notes.push(n);
  return n;
}

function setGait(g, mode, force) {
  if (!force && g.gait === mode) return;
  g.gait = mode;
  if (mode === "walk" || mode === "run") {
    const t = A[mode];
    g.wobble.addAnimation_forKey_(t.roll, "roll"); g.wobble.addAnimation_forKey_(t.bob, "bob");
    g.footL.addAnimation_forKey_(t.fl, "step"); g.footR.addAnimation_forKey_(t.fr, "step");
    return;
  }
  g.wobble.removeAnimationForKey_("roll"); g.wobble.removeAnimationForKey_("bob");
  g.footL.removeAnimationForKey_("step"); g.footR.removeAnimationForKey_("step");
}

function currentPos(g) {
  const hasPosAnim = has(g.root, "animationForKey:") && !!g.root.animationForKey_("pos");
  if (hasPosAnim && has(g.root, "presentationLayer")) {
    const pres = g.root.presentationLayer();
    if (pres && has(pres, "position")) {
      const pp = pres.position();
      if (Array.isArray(pp) && Number.isFinite(pp[0]) && Number.isFinite(pp[1])) return [pp[0], pp[1]];
    }
  }
  return [g.pos[0], g.pos[1]];
}

function stopGooseMotion(g) {
  const pos = currentPos(g);
  noAnim(() => {
    g.root.removeAnimationForKey_("pos");
    g.root.removeAnimationForKey_("z");
    g.root.setPosition_(pos);
    g.root.setZPosition_(pos[1]);
  });
  g.pos = pos; g.carrying = false; g.justDropped = false; g.droppedAt = null; g.curveObj = null;
  return pos;
}

function freezeGoose(g, scale, shouldClamp = true) {
  let pos = currentPos(g);
  if (shouldClamp) pos = clampOnScreen(pos, scale, sw, sh);
  noAnim(() => {
    g.root.removeAllAnimations(); g.wobble.removeAllAnimations();
    g.footL.removeAllAnimations(); g.footR.removeAllAnimations();
    g.eyeL.removeAllAnimations(); g.eyeR.removeAllAnimations(); g.beak.removeAllAnimations();
    g.body.removeAllAnimations(); g.neck.removeAllAnimations();
    g.root.setPosition_(pos); g.root.setZPosition_(pos[1]);
  });
  g.pos = pos; g.gait = "stand"; g.carrying = false; g.justDropped = false; g.droppedAt = null; g.curveObj = null;
  applyPose(g, g.angle, 0, false, curFps);
}

function moveLeg(g, to, dur, fast, mudOn, scale, fps, note, noteEnd) {
  const from = g.pos, ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const cp = makeCurve(from, to, rand(-16, 16));
  const curveObj = mkCurve(from, cp, to);
  g.curveObj = curveObj;
  applyPose(g, ang, fast ? 1 : 0, true, fps);
  noAnim(() => { g.root.setPosition_(to); g.root.setZPosition_(to[1]); setScaleIfChanged(g, scale); });
  A.pos.setDuration_(dur); A.pos.setPath_(curveObj.cg); g.root.addAnimation_forKey_(A.pos, "pos");
  if (Math.abs(to[1] - from[1]) >= 15) { A.z.setDuration_(dur); A.z.setFromValue_(from[1]); A.z.setToValue_(to[1]); g.root.addAnimation_forKey_(A.z, "z"); }
  setGait(g, fast ? "run" : "walk");
  if (mudOn) addMudBatch(from, cp, to, dur, scale, fps);
  if (note) {
    const ox = -Math.cos(ang) * 24 * scale, oy = -Math.sin(ang) * 16 * scale - 6 * scale;
    const ncObj = mkCurve([from[0] + ox, from[1] + oy], [cp[0] + ox, cp[1] + oy], noteEnd);
    g.noteCurveObj = ncObj;
    noAnim(() => note.setPosition_(noteEnd));
    A.pos.setDuration_(dur); A.pos.setPath_(ncObj.cg); note.addAnimation_forKey_(A.pos, "pos");
    const myGen = legGen;
    after(dur + 0.05, () => {
      if (myGen !== legGen || phase !== "active" || !settings().notes) return;
      noAnim(() => note.setOpacity_(0));
      note.addAnimation_forKey_(A.noteFade, "fade");
      after(9.3, () => { if (myGen !== legGen) return; noAnim(() => note.removeFromSuperlayer()); const i = notes.indexOf(note); if (i >= 0) notes.splice(i, 1); });
    });
  }
  g.pos = to;
}

function readEnv() {
  return { on, screenActive: displayActive(), locked: isLocked(), inAppNow: envMode() === 3, atHome: envMode() === 1, vanished, lowPower: isLowPower() };
}

function nextLeg(g, myGen) {
  if (!on || myGen !== legGen || g.dead || !ui) return;
  if (phase === "leaving") {
    if (g.walkState === "idle") walkOutGoose(g, settings(), myGen, visitTok);
    return;
  }
  if (phase !== "active" || g.walkState !== "idle") return;
  const s = settings(), env = readEnv(), mode = computeMode(s, env);
  if (mode !== "run") { evaluate("leg"); return; }
  showWin(true);
  if (g.carrying) {
    g.carrying = false;
    const noteEnd = s.notes ? pickNoteDrop(sw, sh) : null;
    const to = noteEnd ? [clamp(noteEnd[0] + (g.pos[0] > sw / 2 ? -24 : 24) * s.scale, 28, sw - 28), clamp(noteEnd[1] + 8 * s.scale, TOP_SAFE + 28, sh - 24)] : pickTarget(g.pos, sw, sh, s.scale);
    const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 0), to) / (86 * s.speed), 1.2, 5.0);
    moveLeg(g, to, dur, false, false, s.scale, s.fps, noteEnd ? makeNote(s.text) : null, noteEnd);
    if (noteEnd) { g.justDropped = true; g.droppedAt = noteEnd; return after(dur + 0.06, () => nextLeg(g, myGen)); }
    return after(dur + 0.25, () => nextLeg(g, myGen));
  }
  if (g.justDropped) {
    g.justDropped = false;
    const to = pickTarget(g.pos, sw, sh, s.scale, Math.random, g.droppedAt, 110); g.droppedAt = null;
    const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 12), to) / (118 * s.speed), 0.9, 4.5);
    moveLeg(g, to, dur, true, s.mud && Math.random() < 0.5, s.scale, s.fps, null, null);
    return after(dur + rand(0.2, 0.6), () => nextLeg(g, myGen));
  }
  const act = pickAction(s);
  if (act === "stand") {
    setGait(g, "stand");
    if (g.stretch !== 0) applyPose(g, g.angle, 0, true, s.fps);
    g.eyeL.addAnimation_forKey_(A.lookX, "look"); g.eyeR.addAnimation_forKey_(A.lookX, "look"); g.beak.addAnimation_forKey_(A.lookX, "look");
    return after(rand(1.6, 3.0), () => nextLeg(g, myGen));
  }
  if (act === "honk") {
    setGait(g, "honk"); applyPose(g, g.angle, 1, true, s.fps);
    showHonk(g, s.scale); return after(1.25, () => nextLeg(g, myGen));
  }
  if (act === "note") {
    const to = exitPoint(g.pos, sw, sh, s.scale), dur = clamp(Math.hypot(to[0] - g.pos[0], to[1] - g.pos[1]) / (105 * s.speed), 1.0, 4.0);
    g.carrying = true; moveLeg(g, to, dur, true, s.mud && Math.random() < 0.5, s.scale, s.fps, null, null);
    return after(dur + 0.3, () => nextLeg(g, myGen));
  }
  const fast = act === "run", to = pickTarget(g.pos, sw, sh, s.scale);
  const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 10), to) / ((fast ? 148 : 66) * s.speed), 0.9, 6.5);
  moveLeg(g, to, dur, fast, s.mud && Math.random() < (fast ? 0.85 : 0.45), s.scale, s.fps, null, null);
  after(dur + (fast ? rand(0.1, 0.4) : rand(0.25, 0.9)), () => nextLeg(g, myGen));
}

function scheduleActiveEnd(activeSec) {
  lastActiveSec = activeSec;
  const tok = ++phaseTok;
  after(activeSec, () => {
    if (tok !== phaseTok || phase !== "active") return;
    const s = settings(), env = readEnv();
    if (computeMode(s, env) !== "run") { evaluate("phase"); return; }
    const restDur = restDurationForState(s.rest, s.inapp, env.inAppNow);
    if (restDur <= 0) { lastRestDur = 0; return; }
    enterRest(s, restDur);
  });
}

function scheduleWake(restDur) {
  lastRestDur = restDur;
  const tok = ++phaseTok;
  after(restDur, () => {
    if (tok !== phaseTok || phase !== "resting") return;
    const s = settings(), env = readEnv(), mode = computeMode(s, env);
    if (mode !== "run") { evaluate("wake"); return; }
    enterActive(s, env);
  });
}

function stopAllAnimations(s, fade, shouldClamp = true) {
  legGen++; phaseTok++; fadeTok++;
  dropLayers(honks);
  if (fade) {
    fadeOutAndDrop(muds, s.fps);
    fadeOutAndDrop(notes, s.fps);
  } else {
    dropLayers(muds);
    dropLayers(notes);
  }
  for (const g of geese) { g.walkState = "idle"; freezeGoose(g, s.scale, shouldClamp); }
}

function enterRest(s, restDur) {
  phase = "resting";
  stopAllAnimations(s, true, true);
  scheduleWake(restDur);
}

function enterActive(s, env) {
  phase = "active";
  legGen++; phaseTok++;
  showWin(true);
  const myGen = legGen;
  for (let i = 0; i < geese.length; i++) {
    const g = geese[i];
    if (g.dead) continue;
    g.walkState = "idle";
    if (i === 0) nextLeg(g, myGen);
    else after(i * 0.25 + rand(0, 0.15), () => nextLeg(g, myGen));
  }
  const restDur = restDurationForState(s.rest, s.inapp, env.inAppNow);
  lastRestDur = restDur;
  if (restDur > 0) scheduleActiveEnd(s.active);
}

function checkAllOutside(tok) {
  if (tok !== visitTok || phase !== "leaving" || !on) return;
  if (geese.some(g => !g.dead && g.walkState !== "outside")) return;
  endVisit();
  vanished = true;
  stopAllAnimations(settings(), false, false);
  phase = "stopped";
  showWin(false);
}

function walkOutGoose(g, s, myGen, tok) {
  if (tok !== visitTok || myGen !== legGen || phase !== "leaving" || !on || g.dead) return;
  if (g.walkState === "walkingOut" || g.walkState === "outside") return;
  if (g.walkState === "waitingIn") {
    freezeGoose(g, s.scale, false);
    g.walkState = "outside";
    checkAllOutside(tok);
    return;
  }
  const from = stopGooseMotion(g);
  g.walkState = "walkingOut";
  const to = pickEdgePoint(sw, sh, s.scale);
  const dur = walkDuration(curveLen(from, makeCurve(from, to, 0), to), s.speed, 0.4, MAX_WALK_DUR);
  moveLeg(g, to, dur, false, false, s.scale, s.fps, null, null);
  after(dur + 0.05, () => {
    if (tok !== visitTok || myGen !== legGen || phase !== "leaving" || !on || g.dead) return;
    freezeGoose(g, s.scale, false);
    g.walkState = "outside";
    checkAllOutside(tok);
  });
}

function walkInGoose(g, s, myGen, from) {
  if (myGen !== legGen || phase !== "active" || !on || g.dead) return;
  g.pos = [from[0], from[1]];
  g.walkState = "walkingIn";
  const to = pickTarget(from, sw, sh, s.scale);
  const dur = walkDuration(curveLen(from, makeCurve(from, to, 0), to), s.speed, 0.6, MAX_WALK_DUR);
  moveLeg(g, to, dur, false, false, s.scale, s.fps, null, null);
  after(dur + 0.05, () => {
    if (myGen !== legGen || phase !== "active" || !on || g.dead) return;
    g.walkState = "idle";
    nextLeg(g, myGen);
  });
}

function enterWalkingIn(s, env) {
  phase = "active";
  legGen++; phaseTok++;
  showWin(true);
  const myGen = legGen;
  for (let i = 0; i < geese.length; i++) {
    const g = geese[i];
    if (g.dead) continue;
    freezeGoose(g, s.scale, false);
    const startPos = pickEdgePoint(sw, sh, s.scale);
    noAnim(() => {
      g.root.setPosition_(startPos);
      g.root.setZPosition_(startPos[1]);
      setScaleIfChanged(g, s.scale);
    });
    g.pos = startPos;
    g.walkState = "waitingIn";
    const delay = i === 0 ? rand(0, 0.15) : rand(0.1, EXIT_STAGGER);
    after(delay, () => {
      if (myGen !== legGen || phase !== "active" || !on || g.dead || g.walkState !== "waitingIn") return;
      walkInGoose(g, settings(), myGen, g.pos);
    });
  }
  const restDur = restDurationForState(s.rest, s.inapp, env.inAppNow);
  lastRestDur = restDur;
  if (restDur > 0) scheduleActiveEnd(s.active);
}

function turnBackIn(s, env) {
  phase = "active";
  legGen++; phaseTok++;
  showWin(true);
  const myGen = legGen;
  for (let i = 0; i < geese.length; i++) {
    const g = geese[i];
    if (g.dead) continue;
    if (g.walkState === "outside" || g.walkState === "waitingIn") {
      const startPos = g.walkState === "outside" ? pickEdgePoint(sw, sh, s.scale) : g.pos;
      freezeGoose(g, s.scale, false);
      noAnim(() => { g.root.setPosition_(startPos); g.root.setZPosition_(startPos[1]); });
      g.pos = startPos;
      g.walkState = "waitingIn";
      const delay = i === 0 ? rand(0, 0.15) : rand(0.1, EXIT_STAGGER);
      after(delay, () => {
        if (myGen !== legGen || phase !== "active" || !on || g.dead || g.walkState !== "waitingIn") return;
        walkInGoose(g, settings(), myGen, g.pos);
      });
    } else if (g.walkState === "walkingOut") {
      const from = stopGooseMotion(g);
      walkInGoose(g, s, myGen, from);
    } else {
      g.walkState = "idle";
      nextLeg(g, myGen);
    }
  }
  const restDur = restDurationForState(s.rest, s.inapp, env.inAppNow);
  lastRestDur = restDur;
  if (restDur > 0) scheduleActiveEnd(s.active);
}

function beginLeaving(s, tok) {
  phase = "leaving";
  phaseTok++;
  dropLayers(honks);
  fadeOutAndDrop(muds, s.fps);
  fadeOutAndDrop(notes, s.fps);
  const myGen = legGen;
  for (let i = 0; i < geese.length; i++) {
    const g = geese[i];
    if (g.dead) continue;
    if (g.walkState === "waitingIn" || g.walkState === "outside") {
      freezeGoose(g, s.scale, false);
      g.walkState = "outside";
      continue;
    }
    const delay = i === 0 ? 0 : rand(0.1, EXIT_STAGGER);
    if (delay <= 0) walkOutGoose(g, s, myGen, tok);
    else after(delay, () => walkOutGoose(g, settings(), myGen, tok));
  }
  checkAllOutside(tok);
}

function syncOrientation(s) {
  if (!ui) return false;
  const targetOri = activeOri();
  if (targetOri === curOri) return false;
  const oldW = sw, oldH = sh;
  const lay = orientationLayout(targetOri, baseW, baseH);
  applyContainerLayout(lay);
  dropLayers(muds); dropLayers(notes); dropLayers(honks);
  if (vanished || phase === "stopped") return true;
  if (phase === "paused" || phase === "resting") {
    for (const g of geese) {
      if (g.dead) continue;
      const np = remapPos(currentPos(g), oldW, oldH, sw, sh, s.scale);
      g.pos = np;
      freezeGoose(g, s.scale, true);
    }
    return true;
  }
  if (phase === "leaving") {
    const myGen = legGen, tok = visitTok;
    for (const g of geese) {
      if (g.dead || g.walkState === "outside") continue;
      if (g.walkState === "waitingIn") { g.walkState = "outside"; continue; }
      const np = remapPos(currentPos(g), oldW, oldH, sw, sh, s.scale);
      freezeGoose(g, s.scale, false);
      g.pos = np;
      noAnim(() => { g.root.setPosition_(np); g.root.setZPosition_(np[1]); });
      g.walkState = "idle";
      walkOutGoose(g, s, myGen, tok);
    }
    checkAllOutside(tok);
    return true;
  }
  // phase === "active"
  const myGen = ++legGen;
  for (const g of geese) {
    if (g.dead) continue;
    if (g.walkState === "waitingIn") {
      const startPos = pickEdgePoint(sw, sh, s.scale);
      g.pos = startPos;
      noAnim(() => { g.root.setPosition_(startPos); g.root.setZPosition_(startPos[1]); });
      const delay = rand(0, EXIT_STAGGER);
      after(delay, () => {
        if (myGen !== legGen || phase !== "active" || !on || g.dead || g.walkState !== "waitingIn") return;
        walkInGoose(g, settings(), myGen, g.pos);
      });
      continue;
    }
    const np = remapPos(currentPos(g), oldW, oldH, sw, sh, s.scale);
    freezeGoose(g, s.scale, false);
    g.pos = np;
    noAnim(() => { g.root.setPosition_(np); g.root.setZPosition_(np[1]); });
    g.walkState = "idle";
    nextLeg(g, myGen);
  }
  return true;
}

function syncGeese(s, deferStart) {
  if (!s.mud) dropLayers(muds);
  if (!s.notes) dropLayers(notes);
  if (!s.honk) dropLayers(honks);
  const prevFps = curFps;
  if (s.fps !== prevFps) applyFpsTemplates(s.fps);
  noAnim(() => {
    while (geese.length > s.count) { const g = geese.pop(); g.dead = true; g.root.removeFromSuperlayer(); }
  });
  while (geese.length < s.count) {
    const g = buildGoose(geese.length); g.pos = [rand(48, Math.max(49, sw - 48)), rand(TOP_SAFE + 60, Math.max(TOP_SAFE + 61, sh - 100))];
    applyPose(g, rand(0, Math.PI * 2), 0, false, s.fps);
    noAnim(() => { g.root.setPosition_(g.pos); g.root.setZPosition_(g.pos[1]); setScaleIfChanged(g, s.scale); });
    paintGoose(g, s.colors); noAnim(() => ui.gooseLayer.addSublayer_(g.root)); geese.push(g);
    if (!deferStart && phase === "active") { const myGen = legGen; after(rand(0.15, 0.9), () => nextLeg(g, myGen)); }
  }
  for (const g of geese) {
    paintGoose(g, s.colors);
    if (g.lastScale !== s.scale) noAnim(() => setScaleIfChanged(g, s.scale));
    if (s.fps !== prevFps && (g.gait === "walk" || g.gait === "run")) setGait(g, g.gait, true);
  }
}

function clearAll() {
  legGen++; phaseTok++; fadeTok++; phase = "stopped";
  noAnim(() => {
    for (const g of geese) { g.dead = true; g.root.removeFromSuperlayer(); }
  });
  geese = []; dropLayers(muds); dropLayers(notes); dropLayers(honks);
}

function endVisit() { visiting = false; visitTok++; }
function startVisit(s) {
  visiting = true; phaseTok++;
  const tok = ++visitTok;
  after(s.appsecs, () => {
    if (tok !== visitTok || !on) return;
    const cs = settings(), env = readEnv(), mode = computeMode(cs, env);
    if (mode === "paused") { vanished = true; endVisit(); evaluate("vanished"); return; }
    if (mode !== "run" || !env.inAppNow || env.locked || cs.inapp !== INAPP_FADE) { endVisit(); evaluate("visit"); return; }
    beginLeaving(cs, tok);
  });
}

function evaluate(reason) {
  try {
    if (!on) { endVisit(); vanished = false; needWalkIn = false; clearAll(); showWin(false); return; }
    if (!ensureOverlay()) return;
    const s = settings();
    syncOrientation(s);
    const wasLeaving = phase === "leaving";
    let cameFromPref = false;
    // A changed setting brings vanished/leaving geese back for a preview, then starts a fresh visit.
    if (reason === "pref" && (visiting || vanished || wasLeaving)) {
      if (vanished) { vanished = false; needWalkIn = true; cameFromPref = true; }
      else if (wasLeaving) cameFromPref = true;
      endVisit();
    }
    const env0 = readEnv();
    if (vanished && env0.atHome && !env0.locked) { vanished = false; needWalkIn = true; }
    const env = readEnv(), mode = computeMode(s, env);
    if (mode === "hidden") {
      const wasEnteringOrLeaving = phase === "leaving" || geese.some(g => g.walkState === "waitingIn" || g.walkState === "walkingIn" || g.walkState === "outside");
      if (s.inapp === INAPP_HIDE && env.inAppNow && !env.locked && env.screenActive) needWalkIn = true;
      else if (!vanished && wasEnteringOrLeaving) needWalkIn = true;
      endVisit();
      if (phase !== "stopped" || !winHidden) { stopAllAnimations(s, false, true); phase = "stopped"; showWin(false); }
      return;
    }
    const walkInOnHome = needWalkIn && (env.atHome || cameFromPref);
    if (needWalkIn && !env.atHome && !cameFromPref && !env.locked) needWalkIn = false;
    const willWalkIn = mode === "run" && (walkInOnHome || (wasLeaving && (env.atHome || env.locked || s.inapp !== INAPP_FADE || cameFromPref)));
    syncGeese(s, willWalkIn);
    if (mode === "paused") {
      if (phase === "leaving") {
        endVisit();
        vanished = true;
        stopAllAnimations(s, false, true);
        phase = "stopped";
        showWin(false);
        return;
      }
      needWalkIn = false;
      showWin(true);
      if (phase !== "paused" || geese.some(g => g.walkState !== "idle")) { stopAllAnimations(s, true, true); phase = "paused"; }
      if (s.inapp === INAPP_FADE && env.inAppNow && !env.locked && !visiting) startVisit(s);
      return;
    }
    if (wasLeaving && !cameFromPref && s.inapp === INAPP_FADE && env.inAppNow && !env.locked) return;
    if (wasLeaving && (env.atHome || env.locked || s.inapp !== INAPP_FADE || cameFromPref)) {
      endVisit();
      needWalkIn = false;
      turnBackIn(s, env);
      if (s.inapp === INAPP_FADE && env.inAppNow && !env.locked) startVisit(s);
      return;
    }
    if (walkInOnHome) {
      needWalkIn = false;
      enterWalkingIn(s, env);
      if (s.inapp === INAPP_FADE && env.inAppNow && !env.locked && !visiting) startVisit(s);
      return;
    }
    if (s.inapp === INAPP_FADE && env.inAppNow && !env.locked) {
      if (!visiting) startVisit(s);
    } else if (visiting && (env.atHome || env.locked || s.inapp !== INAPP_FADE)) {
      endVisit();
      const rest = restDurationForState(s.rest, s.inapp, env.inAppNow);
      if (phase === "active" && rest > 0) scheduleActiveEnd(s.active);
    }
    showWin(true);
    const restDur = restDurationForState(s.rest, s.inapp, env.inAppNow);
    if (phase !== "active" && phase !== "resting") {
      enterActive(s, env);
      return;
    }
    if (phase === "resting") {
      if (restDur <= 0) return enterActive(s, env);
      if (reason === "app" && !env.inAppNow && lastRestDur > restDur) return enterActive(s, env);
      if ((reason === "pref" || reason === "app") && restDur !== lastRestDur) scheduleWake(restDur);
      return;
    }
    if (reason === "pref") {
      if (restDur <= 0 && lastRestDur > 0) { phaseTok++; lastRestDur = 0; }
      else if (restDur > 0 && (lastRestDur === 0 || s.active !== lastActiveSec)) { lastRestDur = restDur; scheduleActiveEnd(s.active); }
      else lastRestDur = restDur;
    }
  } catch (e) { log("Goose:", String(e)); }
}

const queueEnv = reason => {
  if (!on || envQueued) return;
  envQueued = true;
  after(0.05, () => { envQueued = false; evaluate(reason); });
};

function installHooks() {
  if (typeof hook !== "function") return;
  if (classHas("SBBacklightController", "_notifyObserversDidTransitionToBacklightState:source:")) {
    hook("SBBacklightController", "_notifyObserversDidTransitionToBacklightState:source:", (self, orig, st, src) => {
      orig(st, src);
      if (on) queueEnv("backlight");
    });
  } else log("Goose: SBBacklightController backlight hook unavailable");
  if (classHas("SBLockScreenManager", "_setUILocked:")) {
    hook("SBLockScreenManager", "_setUILocked:", (self, orig, locked) => {
      orig(locked);
      if (on) queueEnv("lock");
    });
  } else log("Goose: SBLockScreenManager lock hook unavailable");
  if (classHas("SBSwitcherController", "layoutStateTransitionCoordinator:transitionDidEndWithTransitionContext:")) {
    hook("SBSwitcherController", "layoutStateTransitionCoordinator:transitionDidEndWithTransitionContext:", (self, orig, coord, ctx) => {
      orig(coord, ctx);
      if (on) queueEnv("app");
    });
  } else log("Goose: SBSwitcherController transition hook unavailable");
  if (classHas("SBSwitcherController", "_updateContentViewInterfaceOrientation:")) {
    hook("SBSwitcherController", "_updateContentViewInterfaceOrientation:", (self, orig, ori) => {
      orig(ori);
      if (on) queueEnv("orient");
    });
  } else log("Goose: SBSwitcherController orientation hook unavailable");
}

function apply(reason) {
  const wasEmpty = geese.length === 0;
  evaluate(reason || "init");
  if (!on && wasEmpty) return;
  if (on && wasEmpty && geese.length > 0) log("Goose", VERSION, "ready");
  else if (!on) log("Goose off");
}

installHooks();
onPrefs(() => { if (on) apply("pref"); });
onSwitch(v => { on = !!v; apply("switch"); });
after(0.8, () => apply("init"));
