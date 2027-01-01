// Goose for jinsb, iOS 27: small, flat, outline-free 360-degree cartoon geese above Home Screen and apps.
// No hooks are used. Core Animation runs each leg; reusable paths/colors/animations keep __send calls low and objects alive.
const VERSION = "0.1.0", BOX = 42, MAX_MUD = 32, MAX_NOTES = 4, COLOR_MAX = 64, PATH_RING = 24;
const TOP_SAFE = 62, BOTTOM_SAFE = 26, EDGE_X = 18, NOTE_W = 92, NOTE_H = 44;
const BODY_COLORS = [
  [1, 1, 1],             // #FFFFFF white
  [0.941, 0.400, 0.169], // #F0662B orange
  [0.933, 0.184, 0.753], // #EE2FC0 magenta
  [0.933, 0.267, 0.137], // #EE4423 red-orange
  [0.941, 0.498, 0.169], // #F07F2B light orange
];
const ORANGE = [0.949, 0.569, 0.188]; // #F29130 beak & feet
const BLACK = [0.06, 0.06, 0.06];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const prefNum = (k, lo, hi, fb) => { const n = Number(pref(k)); return Number.isFinite(n) ? clamp(n, lo, hi) : fb; };
const settings = () => ({
  count: Math.round(prefNum("count", 1, 4, 2)), scale: prefNum("size", 60, 180, 100) / 100, speed: prefNum("speed", 50, 200, 100) / 100,
  colors: pref("colors") !== false, honk: pref("honk") !== false, mud: pref("mud") !== false,
  notes: pref("notes") !== false, lock: pref("lock") === true,
  text: String(pref("text") == null ? "peace was never an option" : pref("text")),
});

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
  const eyeDist = 2.6, eyeSpread = 1.95;
  const eyeL = proj((3.8 + stretch * 2.0 + eyeDist) * fx - eyeSpread * rx, (3.8 + stretch * 2.0 + eyeDist) * fy - eyeSpread * ry, 12.2 + stretch * 1.4);
  const eyeR = proj((3.8 + stretch * 2.0 + eyeDist) * fx + eyeSpread * rx, (3.8 + stretch * 2.0 + eyeDist) * fy + eyeSpread * ry, 12.2 + stretch * 1.4);
  const beak = proj((3.8 + stretch * 2.0 + 3.6) * fx, (3.8 + stretch * 2.0 + 3.6) * fy, 9.8 + stretch * 1.2);
  const footL = proj(-1.2 * fx - 3.9 * rx, -1.2 * fy - 3.9 * ry, 0.2);
  const footR = proj(-1.2 * fx + 3.9 * rx, -1.2 * fy + 3.9 * ry, 0.2);
  // Hide facial features only when walking nearly straight away from the viewer.
  const away = fy < -0.78;
  const faceFront = fy >= -0.72;
  const eyeLVis = (eyeDist * fy - eyeSpread * ry) > -3.4;
  const eyeRVis = (eyeDist * fy + eyeSpread * ry) > -3.4;
  const beakVis = (3.6 * fy) > -3.2;
  return { fx, fy, tail, chest, head, eyeL, eyeR, beak, footL, footR, away, faceFront, eyeLOp: away ? 0 : (eyeLVis ? 1 : 0), eyeROp: away ? 0 : (eyeRVis ? 1 : 0), beakOp: away ? 0 : (beakVis ? 1 : 0) };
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
const exitPoint = (from, sw, sh, scale) => [from[0] > sw / 2 ? sw + 28 * scale : -28 * scale, clamp(from[1] + rand(-24, 24), TOP_SAFE + 40, sh - 44)];
function pickAction(s, r = Math.random) {
  const x = r();
  if (s.notes && x < 0.06) return "note";
  if (s.honk && x < 0.22) return "honk";
  return x < 0.40 ? "stand" : x < 0.58 ? "run" : "walk";
}

// Cached classes, retained UIColors (bounded), retained UIBezierPaths, and reusable Core Animation templates.
let K = null, P = null, A = null, colorCache = new Map(), pathRing = [], backlight = null, lockMgr = null, canScreenOn = false, canLocked = false;
function initCaches() {
  if (K) return;
  K = {
    UIColor: cls("UIColor"), UIBezierPath: cls("UIBezierPath"), CATransaction: cls("CATransaction"),
    CAShapeLayer: cls("CAShapeLayer"), CALayer: cls("CALayer"), CATextLayer: cls("CATextLayer"),
    CAKeyframeAnimation: cls("CAKeyframeAnimation"), CABasicAnimation: cls("CABasicAnimation"),
    UIWindow: cls("UIWindow"), UIViewController: cls("UIViewController"), UIApplication: cls("UIApplication"),
  };
  const bc = cls("SBBacklightController"), lm = cls("SBLockScreenManager");
  backlight = bc && bc.respondsToSelector_("sharedInstanceForMainDisplayIfExists") ? bc.sharedInstanceForMainDisplayIfExists() : null;
  lockMgr = lm && lm.respondsToSelector_("sharedInstance") ? lm.sharedInstance() : null;
  canScreenOn = !!backlight && !!backlight.respondsToSelector_("screenIsOn");
  canLocked = !!lockMgr && !!lockMgr.respondsToSelector_("isUILocked");
  if (!canScreenOn) log("Goose: SBBacklightController screenIsOn unavailable");
  if (!canLocked) log("Goose: SBLockScreenManager isUILocked unavailable");

  const mkDot = d => { const bp = K.UIBezierPath.bezierPathWithOvalInRect_([-d / 2, -d / 2, d, d]); return { bp, cg: bp.CGPath() }; };
  const mkOval = (w, h) => { const bp = K.UIBezierPath.bezierPathWithOvalInRect_([-w / 2, -h / 2, w, h]); return { bp, cg: bp.CGPath() }; };
  const mkP = fn => { const bp = K.UIBezierPath.bezierPath(); fn(bp); return { bp, cg: bp.CGPath() }; };
  P = {
    shadow: mkOval(19, 10), eye: mkDot(2.9), beak: mkDot(4.7), foot: mkDot(3.9),
    mud: mkP(p => { p.moveToPoint_([0, 0]); p.addLineToPoint_([3.8, -1.6]); p.moveToPoint_([0, 0]); p.addLineToPoint_([4.4, 0]); p.moveToPoint_([0, 0]); p.addLineToPoint_([3.8, 1.6]); }),
    honkTail: mkP(p => { p.moveToPoint_([20, 21]); p.addLineToPoint_([24, 26]); p.addLineToPoint_([28, 21]); p.closePath(); }),
    honkMask: (() => { const bp = K.UIBezierPath.bezierPathWithRect_([20.5, 19, 7, 3.5]); return { bp, cg: bp.CGPath() }; })(),
  };

  const hold = (a, dur) => { a.setDuration_(dur); a.setRemovedOnCompletion_(false); a.setFillMode_("forwards"); return a; };
  const mkRoll = (amp, step) => { const a = K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z"); a.setValues_([-amp, amp, -amp]); a.setDuration_(step); a.setRepeatCount_(1e6); return a; };
  const mkBob = (dy, step) => { const a = K.CAKeyframeAnimation.animationWithKeyPath_("transform.translation.y"); a.setValues_([0, -dy, 0]); a.setDuration_(step / 2); a.setRepeatCount_(1e6); return a; };
  const mkStep = (dy, step, ph) => { const a = K.CAKeyframeAnimation.animationWithKeyPath_("transform.translation.y"); a.setValues_([ph * dy, -ph * dy, ph * dy]); a.setDuration_(step); a.setRepeatCount_(1e6); return a; };
  const pos = hold(K.CAKeyframeAnimation.animationWithKeyPath_("position"), 1); pos.setCalculationMode_("paced");
  const honkPop = hold(K.CAKeyframeAnimation.animationWithKeyPath_("transform.scale"), 1.3); honkPop.setKeyTimes_([0, 0.10, 0.18, 0.80, 1]); honkPop.setValues_([0.2, 1.18, 1, 1, 0.5]);
  const honkOp = hold(K.CAKeyframeAnimation.animationWithKeyPath_("opacity"), 1.3); honkOp.setKeyTimes_([0, 0.08, 0.80, 1]); honkOp.setValues_([0, 1, 1, 0]);
  const noteFade = hold(K.CAKeyframeAnimation.animationWithKeyPath_("opacity"), 9.0); noteFade.setKeyTimes_([0, 8 / 9, 1]); noteFade.setValues_([1, 1, 0]);
  const lookX = K.CAKeyframeAnimation.animationWithKeyPath_("transform.translation.x"); lookX.setValues_([0, 2.2, -2.0, 2.4, 0]); lookX.setKeyTimes_([0, 0.25, 0.55, 0.8, 1]); lookX.setDuration_(2.2);
  A = {
    pos, z: hold(K.CABasicAnimation.animationWithKeyPath_("zPosition"), 1),
    walk: { roll: mkRoll(0.085, 0.42), bob: mkBob(1.5, 0.42), fl: mkStep(1.6, 0.42, 1), fr: mkStep(1.6, 0.42, -1) },
    run: { roll: mkRoll(0.14, 0.22), bob: mkBob(2.1, 0.22), fl: mkStep(2.3, 0.22, 1), fr: mkStep(2.3, 0.22, -1) },
    honkPop, honkOp, noteFade, lookX,
  };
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
function keepSeg(p0, p1) {
  const bp = K.UIBezierPath.bezierPath(); bp.moveToPoint_(p0); bp.addLineToPoint_(p1);
  const cgPath = bp.CGPath();
  pathRing.push(bp); if (pathRing.length > PATH_RING) pathRing.shift();
  return cgPath;
}
function keepCurve(from, cp, to) {
  const bp = K.UIBezierPath.bezierPath(); bp.moveToPoint_(from); bp.addQuadCurveToPoint_controlPoint_(to, cp);
  const cgPath = bp.CGPath();
  pathRing.push(bp); if (pathRing.length > PATH_RING) pathRing.shift();
  return cgPath;
}
const noAnim = fn => { const T = K.CATransaction; T.begin(); T.setDisableActions_(true); try { fn(); } finally { T.commit(); } };
const turnAnim = fn => { const T = K.CATransaction; T.begin(); T.setAnimationDuration_(0.22); try { fn(); } finally { T.commit(); } };
const holdAnim = (a, dur) => { a.setDuration_(dur); a.setRemovedOnCompletion_(false); a.setFillMode_("forwards"); return a; };
const screenOn = () => !backlight || !canScreenOn || !!backlight.screenIsOn();
const isLocked = () => !!lockMgr && canLocked && !!lockMgr.isUILocked();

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
  body.setZPosition_(2); neck.setZPosition_(3); eyeL.setZPosition_(4); eyeR.setZPosition_(4); beak.setZPosition_(5);
  footL.setZPosition_(1); footR.setZPosition_(1);
  root.addSublayer_(wobble);
  return { index, root, wobble, footL, footR, body, neck, eyeL, eyeR, beak, pos: [0, 0], angle: 0.7, stretch: 0, lastAngle: null, lastStretch: null, carrying: false, justDropped: false, droppedAt: null, gait: "idle", colorsOn: null, lastScale: null, paused: false, dead: false };
}

function applyPose(g, angle, stretch, animate) {
  if (g.lastAngle !== null && Math.abs(angleDiff(angle, g.lastAngle)) < 0.08 && stretch === g.lastStretch) return;
  g.lastAngle = angle; g.lastStretch = stretch; g.angle = angle; g.stretch = stretch;
  const q = poseForHeading(angle, stretch);
  const bPath = keepSeg(q.tail, q.chest), nPath = keepSeg(q.chest, q.head);
  const run = () => {
    g.body.setPath_(bPath); g.neck.setPath_(nPath);
    g.eyeL.setPosition_(q.eyeL); g.eyeR.setPosition_(q.eyeR); g.beak.setPosition_(q.beak);
    g.footL.setPosition_(q.footL); g.footR.setPosition_(q.footR);
    g.eyeL.setOpacity_(q.eyeLOp); g.eyeR.setOpacity_(q.eyeROp); g.beak.setOpacity_(q.beakOp);
    const front = q.faceFront ? 3 : 1;
    g.neck.setZPosition_(front); g.eyeL.setZPosition_(front + 1); g.eyeR.setZPosition_(front + 1); g.beak.setZPosition_(front + 2);
  };
  if (animate) turnAnim(run); else noAnim(run);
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

let ui = null, winHidden = true, geese = [], muds = [], notes = [], honks = [], on = true, gen = 0, sw = 393, sh = 852, stopWake = null;
const showWin = show => { if (ui && winHidden === show) { winHidden = !show; ui.win.setHidden_(!show); } };
const cancelWake = () => { if (stopWake) { stopWake(); stopWake = null; } };
function ensureWake() {
  if (stopWake) return;
  stopWake = every(1.5, () => { // every() rests automatically while display is off
    if (!on || !ui) return cancelWake();
    const s = settings();
    if (!screenOn()) return;
    if (!s.lock && isLocked()) return showWin(false);
    showWin(true);
    const list = geese.filter(g => g.paused && !g.dead);
    cancelWake();
    for (const g of list) { g.paused = false; nextLeg(g, gen); }
  });
}

function findScene() {
  const app = K.UIApplication.sharedApplication();
  if (app.respondsToSelector_("windowSceneManager")) {
    const sm = app.windowSceneManager();
    if (sm && sm.respondsToSelector_("embeddedDisplayWindowScene")) { const s = sm.embeddedDisplayWindowScene(); if (s) return s; }
  }
  for (const w of app.windows()) if (String(w.class()) === "SBHomeScreenWindow" && w.windowScene()) return w.windowScene();
  return null;
}
function ensureOverlay() {
  if (ui) return true;
  initCaches();
  const scene = findScene();
  if (!scene) { log("Goose: no SpringBoard window scene found"); return false; }
  const b = scene.screen().bounds();
  sw = Math.min(b[2], b[3]) || device.width; sh = Math.max(b[2], b[3]) || device.height;
  const win = K.UIWindow.alloc().initWithWindowScene_(scene);
  if (!win) { log("Goose: failed to create overlay window"); return false; }
  win.setFrame_([0, 0, sw, sh]); win.setWindowLevel_(1000000);
  win.setBackgroundColor_(K.UIColor.clearColor());
  win.setUserInteractionEnabled_(false); win.layer().setAllowsHitTesting_(false);
  const vc = K.UIViewController.alloc().init(), host = vc.view();
  host.setFrame_([0, 0, sw, sh]); host.setBackgroundColor_(K.UIColor.clearColor());
  host.setUserInteractionEnabled_(false); host.layer().setAllowsHitTesting_(false);
  win.setRootViewController_(vc); win.setHidden_(false); winHidden = false;
  whenGone(win, "setHidden:", 1);
  const mk = () => { const l = K.CALayer.layer(); l.setFrame_([0, 0, sw, sh]); l.setAllowsHitTesting_(false); host.layer().addSublayer_(l); return l; };
  ui = { win, host, mudLayer: mk(), noteLayer: mk(), gooseLayer: mk(), fxLayer: mk() };
  return true;
}

const dropLayers = arr => { for (const l of arr) l.removeFromSuperlayer(); arr.length = 0; };
function addMudBatch(p0, cp, p1, dur, scale) {
  const count = clamp(Math.floor(curveLen(p0, cp, p1) / (16 * Math.max(0.85, scale))), 2, 9);
  while (muds.length + count > MAX_MUD) { const old = muds.shift(); if (old) old.removeFromSuperlayer(); }
  const brown = cg([0.46, 0.31, 0.19], 0.65), fadeDur = dur + 5.0, lw = 1.2 * Math.max(0.8, scale);
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1), q = quadAt(p0, cp, p1, t), ang = quadAngle(p0, cp, p1, t), off = 3.0 * scale * (i % 2 ? -1 : 1);
    const fl = K.CAShapeLayer.layer();
    fl.setFrame_([0, 0, 8, 6]); fl.setAnchorPoint_([0, 0]); fl.setPath_(P.mud.cg); fl.setFillColor_(null); fl.setStrokeColor_(brown);
    fl.setLineWidth_(lw); fl.setLineCap_("round"); fl.setPosition_([q[0] + Math.sin(ang) * off, q[1] - Math.cos(ang) * off]); fl.setOpacity_(0);
    fl.setValue_forKeyPath_(ang, "transform.rotation.z");
    const ts = clamp(t * dur / fadeDur, 0.01, 0.85), a = holdAnim(K.CAKeyframeAnimation.animationWithKeyPath_("opacity"), fadeDur);
    a.setKeyTimes_([0, Math.max(0.001, ts - 0.005), ts, clamp(ts + 2.4 / fadeDur, ts + 0.01, 0.95), 1]); a.setValues_([0, 0, 0.62, 0.48, 0]);
    fl.addAnimation_forKey_(a, "fade"); ui.mudLayer.addSublayer_(fl); muds.push(fl);
  }
}
function showHonk(g, scale) {
  const bw = 48, bh = 22, [x, y] = clampBox(g.pos[0] + Math.cos(g.angle) * 10 * scale - bw / 2, g.pos[1] - 34 * scale - bh / 2, bw, bh, sw, sh, TOP_SAFE, 10);
  const b = K.CALayer.layer(); b.setBounds_([0, 0, bw, bh]); b.setPosition_([x + bw / 2, y + bh / 2]);
  b.setBackgroundColor_(cg([1, 1, 1], 0.96)); b.setBorderColor_(cg([0.15, 0.15, 0.18], 0.9)); b.setBorderWidth_(1.2); b.setCornerRadius_(8);
  b.setShadowColor_(cg([0, 0, 0], 0.22)); b.setShadowOpacity_(1); b.setShadowRadius_(3); b.setShadowOffset_([0, 1.5]);
  const tail = K.CAShapeLayer.layer(); tail.setPath_(P.honkTail.cg); tail.setFillColor_(cg([1, 1, 1], 0.96)); tail.setStrokeColor_(cg([0.15, 0.15, 0.18], 0.9)); tail.setLineWidth_(1.2); b.addSublayer_(tail);
  const mask = K.CAShapeLayer.layer(); mask.setPath_(P.honkMask.cg); mask.setFillColor_(cg([1, 1, 1], 0.98)); mask.setStrokeColor_(null); b.addSublayer_(mask);
  const txt = K.CATextLayer.layer(); txt.setFrame_([0, 4, bw, bh - 4]); txt.setContentsScale_(device.scale || 3);
  txt.setString_("HONK!"); txt.setFont_("Helvetica-Bold"); txt.setFontSize_(10.5); txt.setAlignmentMode_("center"); txt.setForegroundColor_(cg([0.12, 0.12, 0.14]));
  b.addSublayer_(txt); ui.fxLayer.addSublayer_(b); honks.push(b);
  b.addAnimation_forKey_(A.honkPop, "pop"); b.addAnimation_forKey_(A.honkOp, "op");
  const myGen = gen; after(1.45, () => { if (myGen === gen) { b.removeFromSuperlayer(); const i = honks.indexOf(b); if (i >= 0) honks.splice(i, 1); } });
}
function makeNote(text) {
  const n = K.CALayer.layer(); n.setBounds_([0, 0, NOTE_W, NOTE_H]);
  n.setBackgroundColor_(cg([1, 0.985, 0.91], 0.98)); n.setBorderColor_(cg([0.74, 0.72, 0.64], 0.9)); n.setBorderWidth_(0.9); n.setCornerRadius_(3);
  n.setShadowColor_(cg([0, 0, 0], 0.22)); n.setShadowOpacity_(1); n.setShadowRadius_(4); n.setShadowOffset_([0, 2]);
  const tape = K.CALayer.layer(); tape.setFrame_([NOTE_W / 2 - 16, -3, 32, 7]); tape.setBackgroundColor_(cg([0.93, 0.42, 0.36], 0.65)); n.addSublayer_(tape);
  const t = K.CATextLayer.layer(); t.setFrame_([4, 8, NOTE_W - 8, NOTE_H - 12]); t.setContentsScale_(device.scale || 3);
  t.setString_(text || "..."); t.setFont_("ChalkboardSE-Regular"); t.setFontSize_(8.5); t.setWrapped_(true); t.setAlignmentMode_("center"); t.setForegroundColor_(cg([0.16, 0.16, 0.18]));
  n.addSublayer_(t); n.setValue_forKeyPath_(rand(-0.14, 0.14), "transform.rotation.z");
  while (notes.length >= MAX_NOTES) { const old = notes.shift(); if (old) old.removeFromSuperlayer(); }
  ui.noteLayer.addSublayer_(n); notes.push(n);
  return n;
}

function setGait(g, mode) {
  if (g.gait === mode) return;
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

function moveLeg(g, to, dur, fast, mudOn, scale, note, noteEnd) {
  const from = g.pos, ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const cp = makeCurve(from, to, rand(-16, 16));
  const curve = keepCurve(from, cp, to);
  applyPose(g, ang, fast ? 1 : 0, true);
  noAnim(() => { g.root.setPosition_(to); g.root.setZPosition_(to[1]); setScaleIfChanged(g, scale); });
  A.pos.setDuration_(dur); A.pos.setPath_(curve); g.root.addAnimation_forKey_(A.pos, "pos");
  if (Math.abs(to[1] - from[1]) >= 15) { A.z.setDuration_(dur); A.z.setFromValue_(from[1]); A.z.setToValue_(to[1]); g.root.addAnimation_forKey_(A.z, "z"); }
  setGait(g, fast ? "run" : "walk");
  if (mudOn) addMudBatch(from, cp, to, dur, scale);
  if (note) {
    const ox = -Math.cos(ang) * 24 * scale, oy = -Math.sin(ang) * 16 * scale - 6 * scale;
    const nc = keepCurve([from[0] + ox, from[1] + oy], [cp[0] + ox, cp[1] + oy], noteEnd);
    noAnim(() => note.setPosition_(noteEnd));
    A.pos.setDuration_(dur); A.pos.setPath_(nc); note.addAnimation_forKey_(A.pos, "pos");
    const myGen = gen;
    after(dur + 0.05, () => {
      if (myGen !== gen || !settings().notes) return;
      note.addAnimation_forKey_(A.noteFade, "fade");
      after(9.3, () => { if (myGen !== gen) return; note.removeFromSuperlayer(); const i = notes.indexOf(note); if (i >= 0) notes.splice(i, 1); });
    });
  }
  g.pos = to;
}

function nextLeg(g, myGen) {
  if (!on || myGen !== gen || g.dead || !ui) return;
  const s = settings();
  if (!screenOn()) { g.paused = true; return ensureWake(); }
  if (!s.lock && isLocked()) { showWin(false); g.paused = true; return ensureWake(); }
  showWin(true);
  if (g.carrying) {
    g.carrying = false;
    const noteEnd = s.notes ? pickNoteDrop(sw, sh) : null;
    const to = noteEnd ? [clamp(noteEnd[0] + (g.pos[0] > sw / 2 ? -24 : 24) * s.scale, 28, sw - 28), clamp(noteEnd[1] + 8 * s.scale, TOP_SAFE + 28, sh - 24)] : pickTarget(g.pos, sw, sh, s.scale);
    const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 0), to) / (86 * s.speed), 1.2, 5.0);
    moveLeg(g, to, dur, false, false, s.scale, noteEnd ? makeNote(s.text) : null, noteEnd);
    if (noteEnd) { g.justDropped = true; g.droppedAt = noteEnd; return after(dur + 0.06, () => nextLeg(g, myGen)); }
    return after(dur + 0.25, () => nextLeg(g, myGen));
  }
  if (g.justDropped) {
    g.justDropped = false;
    const to = pickTarget(g.pos, sw, sh, s.scale, Math.random, g.droppedAt, 110); g.droppedAt = null;
    const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 12), to) / (118 * s.speed), 0.9, 4.5);
    moveLeg(g, to, dur, true, s.mud && Math.random() < 0.5, s.scale, null, null);
    return after(dur + rand(0.2, 0.6), () => nextLeg(g, myGen));
  }
  const act = pickAction(s);
  if (act === "stand") {
    setGait(g, "stand");
    if (g.stretch !== 0) applyPose(g, g.angle, 0, true);
    g.eyeL.addAnimation_forKey_(A.lookX, "look"); g.eyeR.addAnimation_forKey_(A.lookX, "look"); g.beak.addAnimation_forKey_(A.lookX, "look");
    return after(rand(1.6, 3.0), () => nextLeg(g, myGen));
  }
  if (act === "honk") {
    setGait(g, "honk"); applyPose(g, g.angle, 1, true);
    showHonk(g, s.scale); return after(1.25, () => nextLeg(g, myGen));
  }
  if (act === "note") {
    const to = exitPoint(g.pos, sw, sh, s.scale), dur = clamp(Math.hypot(to[0] - g.pos[0], to[1] - g.pos[1]) / (105 * s.speed), 1.0, 4.0);
    g.carrying = true; moveLeg(g, to, dur, true, s.mud && Math.random() < 0.5, s.scale, null, null);
    return after(dur + 0.3, () => nextLeg(g, myGen));
  }
  const fast = act === "run", to = pickTarget(g.pos, sw, sh, s.scale);
  const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 10), to) / ((fast ? 148 : 66) * s.speed), 0.9, 6.5);
  moveLeg(g, to, dur, fast, s.mud && Math.random() < (fast ? 0.85 : 0.45), s.scale, null, null);
  after(dur + (fast ? rand(0.1, 0.4) : rand(0.25, 0.9)), () => nextLeg(g, myGen));
}

function reconcile() {
  if (!ui) return;
  const s = settings();
  if (!s.mud) dropLayers(muds);
  if (!s.notes) dropLayers(notes);
  if (!s.honk) dropLayers(honks);
  if (!s.lock && isLocked()) showWin(false);
  else if (screenOn()) {
    showWin(true);
    for (const g of geese) if (g.paused && !g.dead) { g.paused = false; nextLeg(g, gen); }
    if (geese.every(g => !g.paused)) cancelWake();
  }
  while (geese.length > s.count) { const g = geese.pop(); g.dead = true; g.root.removeFromSuperlayer(); }
  while (geese.length < s.count) {
    const g = buildGoose(geese.length); g.pos = [rand(48, sw - 48), rand(TOP_SAFE + 60, sh - 100)];
    applyPose(g, rand(0, Math.PI * 2), 0, false);
    noAnim(() => { g.root.setPosition_(g.pos); g.root.setZPosition_(g.pos[1]); setScaleIfChanged(g, s.scale); });
    paintGoose(g, s.colors); ui.gooseLayer.addSublayer_(g.root); geese.push(g);
    const myGen = gen; after(rand(0.15, 0.9), () => nextLeg(g, myGen));
  }
  for (const g of geese) { paintGoose(g, s.colors); if (g.lastScale !== s.scale) noAnim(() => setScaleIfChanged(g, s.scale)); }
}

function clearAll() {
  gen++; cancelWake();
  for (const g of geese) { g.dead = true; g.root.removeFromSuperlayer(); }
  geese = []; dropLayers(muds); dropLayers(notes); dropLayers(honks);
}
function apply() {
  try {
    if (!on) { clearAll(); showWin(false); return log("Goose off"); }
    if (!ensureOverlay()) return;
    const first = geese.length === 0; reconcile();
    if (first) log("Goose", VERSION, "ready");
  } catch (e) { log("Goose:", String(e)); }
}

onPrefs(() => { if (on) apply(); });
onSwitch(v => { on = !!v; apply(); });
after(0.8, apply);
