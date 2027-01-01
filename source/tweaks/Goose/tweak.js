// Goose for jinsb, iOS 27: wandering vector geese above Home Screen and apps without blocking touches.
// No hooks are used. Core Animation runs each leg; reusable paths/colors/animations keep __send calls low and objects alive.
const VERSION = "0.1.0", GW = 56, GH = 48, GROUND = 46; // ~46 pt tall at 100%
const MAX_MUD = 32, MAX_NOTES = 4, COLOR_MAX = 64, PATH_RING = 16;
const TOP_SAFE = 62, BOTTOM_SAFE = 30, EDGE_X = 24, NOTE_W = 104, NOTE_H = 54;
const PALETTES = [
  { body: [1, 1, 1], stroke: [0.55, 0.60, 0.66], wing: [0.76, 0.81, 0.86], beak: [0.96, 0.54, 0.12], bill: [0.78, 0.36, 0.04], leg: [0.96, 0.51, 0.13] },
  { body: [1, 0.75, 0.48], stroke: [0.72, 0.42, 0.16], wing: [0.92, 0.60, 0.31], beak: [0.93, 0.38, 0.05], bill: [0.68, 0.25, 0.02], leg: [0.90, 0.36, 0.04] },
  { body: [1, 0.73, 0.80], stroke: [0.71, 0.36, 0.46], wing: [0.91, 0.55, 0.65], beak: [0.96, 0.54, 0.12], bill: [0.78, 0.36, 0.04], leg: [0.96, 0.51, 0.13] },
  { body: [0.67, 0.91, 0.80], stroke: [0.27, 0.54, 0.43], wing: [0.47, 0.79, 0.65], beak: [0.96, 0.54, 0.12], bill: [0.78, 0.36, 0.04], leg: [0.96, 0.51, 0.13] },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const prefNum = (k, lo, hi, fb) => { const n = Number(pref(k)); return Number.isFinite(n) ? clamp(n, lo, hi) : fb; };
const settings = () => ({
  count: Math.round(prefNum("count", 1, 4, 2)), scale: prefNum("size", 60, 180, 100) / 100, speed: prefNum("speed", 50, 200, 100) / 100,
  colors: pref("colors") !== false, honk: pref("honk") !== false, mud: pref("mud") !== false,
  notes: pref("notes") !== false, lock: pref("lock") === true,
  text: String(pref("text") == null ? "peace was never an option" : pref("text")),
});

// Pure path/layout helpers (also exercised by test/goose.js).
const quadAt = (p0, cp, p1, t) => { const u = 1 - t; return [u * u * p0[0] + 2 * u * t * cp[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * cp[1] + t * t * p1[1]]; };
const quadAngle = (p0, cp, p1, t) => Math.atan2(2 * (1 - t) * (cp[1] - p0[1]) + 2 * t * (p1[1] - cp[1]), 2 * (1 - t) * (cp[0] - p0[0]) + 2 * t * (p1[0] - cp[0]));
const makeCurve = (p0, p1, bend) => { const dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.hypot(dx, dy) || 1; return [(p0[0] + p1[0]) / 2 - (dy / len) * bend, (p0[1] + p1[1]) / 2 + (dx / len) * bend]; };
const curveLen = (p0, cp, p1) => { let d = 0, q0 = p0; for (let i = 1; i <= 10; i++) { const q = quadAt(p0, cp, p1, i / 10); d += Math.hypot(q[0] - q0[0], q[1] - q0[1]); q0 = q; } return d; };
const clampBox = (x, y, w, h, sw, sh, topSafe, pad) => [clamp(x, pad, Math.max(pad, sw - w - pad)), clamp(y, topSafe, Math.max(topSafe, sh - h - pad))];
function pickTarget(from, sw, sh, scale, r = Math.random, avoid = null, avoidDist = 0) {
  const padX = EDGE_X * Math.max(0.8, scale), minY = TOP_SAFE + 42 * scale, maxY = Math.max(minY + 20, sh - BOTTOM_SAFE);
  const yFloor = r() < 0.08 ? Math.max(TOP_SAFE + 10, minY - 30) : minY; // mostly avoid Dynamic Island / status bar
  for (let i = 0; i < 10; i++) {
    const x = padX + r() * Math.max(20, sw - padX * 2), y = yFloor + r() * Math.max(20, maxY - yFloor);
    if (Math.hypot(x - from[0], y - from[1]) >= 75 && (!avoid || Math.hypot(x - avoid[0], y - avoid[1]) >= avoidDist)) return [x, y];
  }
  return [from[0] < sw / 2 ? sw - padX : padX, from[1] < sh / 2 ? maxY - 20 : yFloor + 20];
}
function pickNoteDrop(sw, sh, r = Math.random) {
  const [x, y] = clampBox(10 + r() * Math.max(1, sw - NOTE_W - 20), TOP_SAFE + 14 + r() * Math.max(1, sh - TOP_SAFE - NOTE_H - 36), NOTE_W, NOTE_H, sw, sh, TOP_SAFE + 10, 10);
  return [x + NOTE_W / 2, y + NOTE_H / 2];
}
const exitPoint = (from, sw, sh, scale) => [from[0] > sw / 2 ? sw + 46 * scale : -46 * scale, clamp(from[1] + rand(-28, 28), TOP_SAFE + 60, sh - 60)];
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

  const mkP = fn => { const bp = K.UIBezierPath.bezierPath(); fn(bp); return { bp, cg: bp.CGPath() }; };
  const mkOval = r => { const bp = K.UIBezierPath.bezierPathWithOvalInRect_(r); return { bp, cg: bp.CGPath() }; };
  const bodyOutline = p => {
    p.moveToPoint_([36.8, 22.8]); p.addCurveToPoint_controlPoint1_controlPoint2_([33.5, 35.6], [41, 25], [39.8, 32]);
    p.addCurveToPoint_controlPoint1_controlPoint2_([7.5, 30.2], [25, 39.2], [12, 37.8]); p.addQuadCurveToPoint_controlPoint_([4, 19], [5, 25.2]);
    p.addQuadCurveToPoint_controlPoint_([21.5, 21.6], [11.5, 23]); p.addQuadCurveToPoint_controlPoint_([27.5, 21.5], [24.8, 21.2]);
  };
  P = {
    leg: mkP(p => { p.moveToPoint_([4, 1]); p.addLineToPoint_([4, 10.5]); p.addLineToPoint_([10.5, 12.2]); p.moveToPoint_([4, 10.5]); p.addLineToPoint_([9.2, 13.6]); p.moveToPoint_([4, 10.5]); p.addLineToPoint_([2.5, 12.8]); }),
    neck: mkP(p => {
      p.moveToPoint_([25.5, 27]); p.addCurveToPoint_controlPoint1_controlPoint2_([32.5, 11], [27, 20.5], [30, 15.5]);
      p.addCurveToPoint_controlPoint1_controlPoint2_([43.5, 5.5], [34, 3.8], [39.8, 2.2]); p.addCurveToPoint_controlPoint1_controlPoint2_([43.8, 12.8], [45.6, 7.6], [45.6, 10.8]);
      p.addCurveToPoint_controlPoint1_controlPoint2_([37.2, 28], [41.2, 16.5], [38.5, 21]); p.closePath();
    }),
    bodyStroke: mkP(bodyOutline),
    bodyFill: mkP(p => { bodyOutline(p); p.addQuadCurveToPoint_controlPoint_([36.8, 22.8], [32, 20.8]); p.closePath(); }),
    wing: mkP(p => { p.moveToPoint_([13.5, 25.5]); p.addCurveToPoint_controlPoint1_controlPoint2_([28.5, 28], [16.5, 32.8], [24.5, 32]); p.moveToPoint_([16.5, 28.8]); p.addQuadCurveToPoint_controlPoint_([22.5, 29.8], [19.8, 30.8]); }),
    jaw: mkP(p => { p.moveToPoint_([44.4, 12.1]); p.addLineToPoint_([52, 14.3]); p.addLineToPoint_([44.4, 13.5]); p.closePath(); }),
    beak: mkP(p => { p.moveToPoint_([44.2, 8.8]); p.addLineToPoint_([53.6, 10.6]); p.addQuadCurveToPoint_controlPoint_([53.4, 12.4], [54.6, 11.5]); p.addLineToPoint_([44.1, 12.9]); p.closePath(); }),
    shadow: mkOval([12, 41.5, 28, 6.2]), nostril: mkOval([46.6, 9.8, 1.3, 1.1]), blush: mkOval([38.6, 10.4, 3.6, 2.0]), eye: mkOval([39.6, 6.5, 3.3, 3.5]), glint: mkOval([40.6, 7.2, 1.15, 1.15]),
    mud: mkP(p => { p.moveToPoint_([0, 0]); p.addLineToPoint_([6.5, -2.5]); p.moveToPoint_([0, 0]); p.addLineToPoint_([7.5, 0]); p.moveToPoint_([0, 0]); p.addLineToPoint_([6.5, 2.5]); p.moveToPoint_([0, 0]); p.addLineToPoint_([-2.2, 0]); }),
    honkTail: mkP(p => { p.moveToPoint_([26, 27]); p.addLineToPoint_([32, 34]); p.addLineToPoint_([38, 27]); p.closePath(); }),
    honkMask: (() => { const bp = K.UIBezierPath.bezierPathWithRect_([26.5, 25, 11, 4]); return { bp, cg: bp.CGPath() }; })(),
  };

  const hold = (a, dur) => { a.setDuration_(dur); a.setRemovedOnCompletion_(false); a.setFillMode_("forwards"); return a; };
  const mkSwing = (amp, step, ph) => { const a = K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z"); a.setValues_([ph * amp, -ph * amp, ph * amp]); a.setDuration_(step); a.setRepeatCount_(1e6); return a; };
  const mkBob = (y, step) => { const a = K.CAKeyframeAnimation.animationWithKeyPath_("position.y"); a.setValues_([28, y, 28]); a.setDuration_(step / 2); a.setRepeatCount_(1e6); return a; };
  const mkNeck = (f, t, step) => { const a = K.CABasicAnimation.animationWithKeyPath_("transform.rotation.z"); a.setFromValue_(f); a.setToValue_(t); a.setDuration_(step * 2); a.setAutoreverses_(true); a.setRepeatCount_(1e6); return a; };
  const pos = hold(K.CAKeyframeAnimation.animationWithKeyPath_("position"), 1); pos.setCalculationMode_("paced");
  const honkPop = hold(K.CAKeyframeAnimation.animationWithKeyPath_("transform.scale"), 1.35); honkPop.setKeyTimes_([0, 0.10, 0.18, 0.80, 1]); honkPop.setValues_([0.2, 1.18, 1, 1, 0.5]);
  const honkOp = hold(K.CAKeyframeAnimation.animationWithKeyPath_("opacity"), 1.35); honkOp.setKeyTimes_([0, 0.08, 0.80, 1]); honkOp.setValues_([0, 1, 1, 0]);
  const noteFade = hold(K.CAKeyframeAnimation.animationWithKeyPath_("opacity"), 9.0); noteFade.setKeyTimes_([0, 8 / 9, 1]); noteFade.setValues_([1, 1, 0]);
  const honkTilt = hold(K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z"), 0.8); honkTilt.setValues_([0, 0.34, 0.34, 0]); honkTilt.setKeyTimes_([0, 0.2, 0.78, 1]);
  const honkOpen = hold(K.CAKeyframeAnimation.animationWithKeyPath_("opacity"), 0.8); honkOpen.setValues_([0, 1, 1, 0]); honkOpen.setKeyTimes_([0, 0.2, 0.78, 1]);
  A = {
    pos, z: hold(K.CABasicAnimation.animationWithKeyPath_("zPosition"), 1),
    walk: { l: mkSwing(0.36, 0.44, 1), r: mkSwing(0.36, 0.44, -1), b: mkBob(26.2, 0.44), n: mkNeck(0.06, -0.04, 0.44) },
    run: { l: mkSwing(0.56, 0.22, 1), r: mkSwing(0.56, 0.22, -1), b: mkBob(24.8, 0.22), n: mkNeck(0.26, 0.30, 0.22) },
    honkPop, honkOp, noteFade, honkTilt, honkOpen,
  };
}

function cg(rgb, a = 1) {
  const k = rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a;
  let e = colorCache.get(k);
  if (!e) {
    const uiColor = K.UIColor.colorWithRed_green_blue_alpha_(rgb[0], rgb[1], rgb[2], a);
    e = { ui: uiColor, cg: uiColor.CGColor() }; // keep UIColor alive so JSPtr never dangles in SpringBoard
    if (colorCache.size >= COLOR_MAX) colorCache.delete(colorCache.keys().next().value);
    colorCache.set(k, e);
  }
  return e.cg;
}
function keepCurve(from, cp, to) {
  const bp = K.UIBezierPath.bezierPath(); bp.moveToPoint_(from); bp.addQuadCurveToPoint_controlPoint_(to, cp);
  const cgPath = bp.CGPath();
  pathRing.push(bp); if (pathRing.length > PATH_RING) pathRing.shift(); // keep UIBezierPath alive past setPath_
  return cgPath;
}
const noAnim = fn => { const T = K.CATransaction; T.begin(); T.setDisableActions_(true); try { fn(); } finally { T.commit(); } };
const holdAnim = (a, dur) => { a.setDuration_(dur); a.setRemovedOnCompletion_(false); a.setFillMode_("forwards"); return a; };
const screenOn = () => !backlight || !canScreenOn || !!backlight.screenIsOn();
const isLocked = () => !!lockMgr && canLocked && !!lockMgr.isUILocked();

function shape(parent, pObj, fill, stroke, lw, frame) {
  const l = K.CAShapeLayer.layer();
  if (frame) l.setFrame_(frame);
  l.setPath_(pObj.cg); l.setFillColor_(fill || null); l.setStrokeColor_(stroke || null);
  if (lw) { l.setLineWidth_(lw); l.setLineCap_("round"); l.setLineJoin_("round"); }
  if (parent) parent.addSublayer_(l);
  return l;
}
const setScaleIfChanged = (g, scale) => {
  const sx = g.dir * scale;
  if (sx !== g.lastSX || scale !== g.lastSY) {
    g.lastSX = sx; g.lastSY = scale;
    g.root.setTransform_([sx, 0, 0, 0, 0, scale, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); // direct matrix avoids KVC flip-Y decomposition
  }
};

function buildGoose(index) {
  const root = K.CALayer.layer(); root.setBounds_([0, 0, GW, GH]); root.setAnchorPoint_([0.5, GROUND / GH]);
  shape(root, P.shadow, cg([0, 0, 0], 0.17), null, 0, [0, 0, GW, GH]);
  const legL = shape(root, P.leg, null, null, 2.5, [0, 0, 14, 15]); legL.setAnchorPoint_([4 / 14, 1 / 15]); legL.setPosition_([21.5, 33.5]);
  const legR = shape(root, P.leg, null, null, 2.5, [0, 0, 14, 15]); legR.setAnchorPoint_([4 / 14, 1 / 15]); legR.setPosition_([28.5, 33.5]);

  // Neck sits behind body and body stroke leaves a gap at the join for zero seam while pivoting.
  const neck = K.CALayer.layer(); neck.setBounds_([0, 0, GW, GH]); neck.setAnchorPoint_([31.5 / GW, 24 / GH]); neck.setPosition_([31.5, 24]);
  const neckShape = shape(neck, P.neck, null, null, 1.15, [0, 0, GW, GH]);
  const jaw = shape(neck, P.jaw, null, null, 0.8, [0, 0, GW, GH]); jaw.setOpacity_(0);
  const beak = shape(neck, P.beak, null, null, 0.9, [0, 0, GW, GH]);
  shape(neck, P.nostril, cg([0.45, 0.19, 0.03]), null, 0, [0, 0, GW, GH]);
  shape(neck, P.blush, cg([1, 0.45, 0.55], 0.34), null, 0, [0, 0, GW, GH]);
  shape(neck, P.eye, cg([0.1, 0.1, 0.12]), null, 0, [0, 0, GW, GH]);
  shape(neck, P.glint, cg([1, 1, 1], 0.95), null, 0, [0, 0, GW, GH]);
  root.addSublayer_(neck);

  const body = K.CALayer.layer(); body.setBounds_([0, 0, GW, GH]); body.setAnchorPoint_([0.5, 0.58]); body.setPosition_([28, 28]);
  const bodyFill = shape(body, P.bodyFill, null, null, 0, [0, 0, GW, GH]);
  const bodyStroke = shape(body, P.bodyStroke, null, null, 1.15, [0, 0, GW, GH]);
  const wing = shape(body, P.wing, null, null, 1.35, [0, 0, GW, GH]);
  root.addSublayer_(body);
  return { index, root, legL, legR, neck, neckShape, jaw, beak, body, bodyFill, bodyStroke, wing, pos: [0, 0], dir: 1, carrying: false, justDropped: false, droppedAt: null, gait: "idle", colorsOn: null, lastSX: null, lastSY: null, paused: false, dead: false };
}

function paintGoose(g, colorsOn) {
  if (g.colorsOn === colorsOn) return;
  g.colorsOn = colorsOn;
  const p = PALETTES[colorsOn ? g.index % PALETTES.length : 0];
  noAnim(() => {
    const bFill = cg(p.body), bStroke = cg(p.stroke), bk = cg(p.beak), bl = cg(p.bill);
    g.bodyFill.setFillColor_(bFill); g.bodyStroke.setStrokeColor_(bStroke); g.wing.setStrokeColor_(cg(p.wing));
    g.neckShape.setFillColor_(bFill); g.neckShape.setStrokeColor_(bStroke);
    g.beak.setFillColor_(bk); g.beak.setStrokeColor_(bl); g.jaw.setFillColor_(bk); g.jaw.setStrokeColor_(bl);
    g.legL.setStrokeColor_(cg(p.leg, 0.9)); g.legR.setStrokeColor_(cg(p.leg));
  });
}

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
  const count = clamp(Math.floor(curveLen(p0, cp, p1) / (22 * Math.max(0.85, scale))), 2, 9);
  while (muds.length + count > MAX_MUD) { const old = muds.shift(); if (old) old.removeFromSuperlayer(); }
  const brown = cg([0.46, 0.31, 0.19], 0.72), fadeDur = dur + 5.2, lw = 1.5 * Math.max(0.8, scale);
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1), q = quadAt(p0, cp, p1, t), ang = quadAngle(p0, cp, p1, t), off = 4.2 * scale * (i % 2 ? -1 : 1);
    const fl = shape(ui.mudLayer, P.mud, null, brown, lw, [0, 0, 10, 6]);
    fl.setAnchorPoint_([0, 0]); fl.setPosition_([q[0] + Math.sin(ang) * off, q[1] - Math.cos(ang) * off]); fl.setOpacity_(0);
    fl.setValue_forKeyPath_(ang, "transform.rotation.z");
    const ts = clamp(t * dur / fadeDur, 0.01, 0.85), a = holdAnim(K.CAKeyframeAnimation.animationWithKeyPath_("opacity"), fadeDur);
    a.setKeyTimes_([0, Math.max(0.001, ts - 0.005), ts, clamp(ts + 2.4 / fadeDur, ts + 0.01, 0.95), 1]); a.setValues_([0, 0, 0.68, 0.55, 0]);
    fl.addAnimation_forKey_(a, "fade"); muds.push(fl);
  }
}
function showHonk(g, scale) {
  const bw = 64, bh = 28, [x, y] = clampBox(g.pos[0] + g.dir * 26 * scale - bw / 2, g.pos[1] - 58 * scale - bh / 2, bw, bh, sw, sh, TOP_SAFE, 10);
  const b = K.CALayer.layer(); b.setBounds_([0, 0, bw, bh]); b.setPosition_([x + bw / 2, y + bh / 2]);
  b.setBackgroundColor_(cg([1, 1, 1], 0.96)); b.setBorderColor_(cg([0.15, 0.15, 0.18], 0.9)); b.setBorderWidth_(1.5); b.setCornerRadius_(10);
  b.setShadowColor_(cg([0, 0, 0], 0.25)); b.setShadowOpacity_(1); b.setShadowRadius_(4); b.setShadowOffset_([0, 2]);
  shape(b, P.honkTail, cg([1, 1, 1], 0.96), cg([0.15, 0.15, 0.18], 0.9), 1.4);
  shape(b, P.honkMask, cg([1, 1, 1], 0.98), null, 0);
  const txt = K.CATextLayer.layer(); txt.setFrame_([0, 5, bw, bh - 4]); txt.setContentsScale_(device.scale || 3);
  txt.setString_("HONK!"); txt.setFont_("Helvetica-Bold"); txt.setFontSize_(13.5); txt.setAlignmentMode_("center"); txt.setForegroundColor_(cg([0.12, 0.12, 0.14]));
  b.addSublayer_(txt); ui.fxLayer.addSublayer_(b); honks.push(b);
  b.addAnimation_forKey_(A.honkPop, "pop"); b.addAnimation_forKey_(A.honkOp, "op");
  const myGen = gen; after(1.5, () => { if (myGen === gen) { b.removeFromSuperlayer(); const i = honks.indexOf(b); if (i >= 0) honks.splice(i, 1); } });
}
function makeNote(text) {
  const n = K.CALayer.layer(); n.setBounds_([0, 0, NOTE_W, NOTE_H]);
  n.setBackgroundColor_(cg([1, 0.985, 0.91], 0.98)); n.setBorderColor_(cg([0.74, 0.72, 0.64], 0.9)); n.setBorderWidth_(1); n.setCornerRadius_(3);
  n.setShadowColor_(cg([0, 0, 0], 0.22)); n.setShadowOpacity_(1); n.setShadowRadius_(5); n.setShadowOffset_([0, 3]);
  const tape = K.CALayer.layer(); tape.setFrame_([32, -4, 40, 9]); tape.setBackgroundColor_(cg([0.93, 0.42, 0.36], 0.65)); n.addSublayer_(tape);
  const t = K.CATextLayer.layer(); t.setFrame_([7, 9, NOTE_W - 14, NOTE_H - 14]); t.setContentsScale_(device.scale || 3);
  t.setString_(text || "..."); t.setFont_("ChalkboardSE-Regular"); t.setFontSize_(11); t.setWrapped_(true); t.setAlignmentMode_("center"); t.setForegroundColor_(cg([0.16, 0.16, 0.18]));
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
    g.legL.addAnimation_forKey_(t.l, "swing"); g.legR.addAnimation_forKey_(t.r, "swing");
    g.body.addAnimation_forKey_(t.b, "bob"); g.neck.addAnimation_forKey_(t.n, "look");
    return;
  }
  g.legL.removeAnimationForKey_("swing"); g.legR.removeAnimationForKey_("swing"); g.body.removeAnimationForKey_("bob");
}

function moveLeg(g, to, dur, fast, mudOn, scale, note, noteEnd) {
  const from = g.pos, cp = makeCurve(from, to, rand(-28, 28));
  if (Math.abs(to[0] - from[0]) > 6) g.dir = to[0] >= from[0] ? 1 : -1;
  const curve = keepCurve(from, cp, to);
  noAnim(() => { g.root.setPosition_(to); g.root.setZPosition_(to[1]); setScaleIfChanged(g, scale); });
  A.pos.setDuration_(dur); A.pos.setPath_(curve); g.root.addAnimation_forKey_(A.pos, "pos");
  if (Math.abs(to[1] - from[1]) >= 15) { A.z.setDuration_(dur); A.z.setFromValue_(from[1]); A.z.setToValue_(to[1]); g.root.addAnimation_forKey_(A.z, "z"); }
  setGait(g, fast ? "run" : "walk");
  if (mudOn) addMudBatch(from, cp, to, dur, scale);
  if (note) {
    const ox = -g.dir * 38 * scale, oy = -10 * scale;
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
    const to = noteEnd ? [clamp(noteEnd[0] + (g.pos[0] > sw / 2 ? -42 : 42) * s.scale, 36, sw - 36), clamp(noteEnd[1] + 10 * s.scale, TOP_SAFE + 44, sh - 30)] : pickTarget(g.pos, sw, sh, s.scale);
    const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 0), to) / (86 * s.speed), 1.2, 5.0);
    moveLeg(g, to, dur, false, false, s.scale, noteEnd ? makeNote(s.text) : null, noteEnd);
    if (noteEnd) { g.justDropped = true; g.droppedAt = noteEnd; return after(dur + 0.06, () => nextLeg(g, myGen)); }
    return after(dur + 0.25, () => nextLeg(g, myGen));
  }
  if (g.justDropped) {
    g.justDropped = false;
    const to = pickTarget(g.pos, sw, sh, s.scale, Math.random, g.droppedAt, 120); g.droppedAt = null;
    const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 14), to) / (118 * s.speed), 0.9, 4.5);
    moveLeg(g, to, dur, true, s.mud && Math.random() < 0.5, s.scale, null, null);
    return after(dur + rand(0.2, 0.6), () => nextLeg(g, myGen));
  }
  const act = pickAction(s);
  if (act === "stand") {
    const dur = rand(1.8, 3.6), look = K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z");
    look.setValues_([0, 0.24, -0.14, 0.34, 0]); look.setKeyTimes_([0, 0.25, 0.55, 0.8, 1]); look.setDuration_(dur);
    setGait(g, "stand"); g.neck.addAnimation_forKey_(look, "look");
    return after(dur, () => nextLeg(g, myGen));
  }
  if (act === "honk") {
    setGait(g, "honk"); g.neck.addAnimation_forKey_(A.honkTilt, "look"); g.jaw.addAnimation_forKey_(A.honkOpen, "open");
    showHonk(g, s.scale); return after(1.3, () => nextLeg(g, myGen));
  }
  if (act === "note") {
    const to = exitPoint(g.pos, sw, sh, s.scale), dur = clamp(Math.hypot(to[0] - g.pos[0], to[1] - g.pos[1]) / (105 * s.speed), 1.0, 4.0);
    g.carrying = true; moveLeg(g, to, dur, true, s.mud && Math.random() < 0.5, s.scale, null, null);
    return after(dur + 0.3, () => nextLeg(g, myGen));
  }
  const fast = act === "run", to = pickTarget(g.pos, sw, sh, s.scale);
  const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 14), to) / ((fast ? 148 : 66) * s.speed), 0.9, 6.5);
  moveLeg(g, to, dur, fast, s.mud && Math.random() < (fast ? 0.85 : 0.45), s.scale, null, null);
  after(dur + (fast ? rand(0.1, 0.4) : rand(0.25, 0.9)), () => nextLeg(g, myGen));
}

function reconcile() {
  if (!ui) return;
  const s = settings();
  if (!s.mud) dropLayers(muds);
  if (!s.notes) dropLayers(notes);
  if (!s.honk) { dropLayers(honks); for (const g of geese) if (g.gait === "honk") g.jaw.removeAnimationForKey_("open"); }
  if (!s.lock && isLocked()) showWin(false);
  else if (screenOn()) {
    showWin(true);
    for (const g of geese) if (g.paused && !g.dead) { g.paused = false; nextLeg(g, gen); }
    if (geese.every(g => !g.paused)) cancelWake();
  }
  while (geese.length > s.count) { const g = geese.pop(); g.dead = true; g.root.removeFromSuperlayer(); }
  while (geese.length < s.count) {
    const g = buildGoose(geese.length); g.pos = [rand(60, sw - 60), rand(TOP_SAFE + 80, sh - 120)]; g.dir = Math.random() < 0.5 ? 1 : -1;
    noAnim(() => { g.root.setPosition_(g.pos); g.root.setZPosition_(g.pos[1]); setScaleIfChanged(g, s.scale); });
    paintGoose(g, s.colors); ui.gooseLayer.addSublayer_(g.root); geese.push(g);
    const myGen = gen; after(rand(0.15, 0.9), () => nextLeg(g, myGen));
  }
  for (const g of geese) { paintGoose(g, s.colors); if (g.lastSY !== s.scale) noAnim(() => setScaleIfChanged(g, s.scale)); }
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
