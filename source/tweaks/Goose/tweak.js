// Goose for jinsb, iOS 27: wandering vector geese above Home Screen and apps without blocking touches.
// No hooks are used. Each leg is handed to Core Animation once and the script wakes only between legs.
const VERSION = "0.1.0", GW = 56, GH = 48, GROUND = 46; // ~46 pt tall at 100%
const MAX_MUD = 32, MAX_NOTES = 4, TOP_SAFE = 62, BOTTOM_SAFE = 30, EDGE_X = 24;
const PALETTES = [
  { body: [1, 1, 1], stroke: [0.55, 0.60, 0.66], wing: [0.76, 0.81, 0.86], beak: [0.96, 0.54, 0.12], bill: [0.78, 0.36, 0.04], leg: [0.96, 0.51, 0.13] },
  { body: [1, 0.75, 0.48], stroke: [0.72, 0.42, 0.16], wing: [0.92, 0.60, 0.31], beak: [0.93, 0.38, 0.05], bill: [0.68, 0.25, 0.02], leg: [0.90, 0.36, 0.04] },
  { body: [1, 0.73, 0.80], stroke: [0.71, 0.36, 0.46], wing: [0.91, 0.55, 0.65], beak: [0.96, 0.54, 0.12], bill: [0.78, 0.36, 0.04], leg: [0.96, 0.51, 0.13] },
  { body: [0.67, 0.91, 0.80], stroke: [0.27, 0.54, 0.43], wing: [0.47, 0.79, 0.65], beak: [0.96, 0.54, 0.12], bill: [0.78, 0.36, 0.04], leg: [0.96, 0.51, 0.13] },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const cg = (rgb, a) => cls("UIColor").colorWithRed_green_blue_alpha_(rgb[0], rgb[1], rgb[2], a == null ? 1 : a).CGColor();
const pathOf = fn => { const p = cls("UIBezierPath").bezierPath(); fn(p); return p; };
const noAnim = fn => { const T = cls("CATransaction"); T.begin(); T.setDisableActions_(true); try { fn(); } finally { T.commit(); } };
const holdAnim = (a, dur) => { a.setDuration_(dur); a.setRemovedOnCompletion_(false); a.setFillMode_("forwards"); return a; };
const prefNum = (k, lo, hi, fb) => { const n = Number(pref(k)); return Number.isFinite(n) ? clamp(n, lo, hi) : fb; };
const settings = () => ({
  count: Math.round(prefNum("count", 1, 4, 2)), scale: prefNum("size", 60, 180, 100) / 100, speed: prefNum("speed", 50, 200, 100) / 100,
  colors: pref("colors") !== false, honk: pref("honk") !== false, mud: pref("mud") !== false, notes: pref("notes") !== false,
  text: String(pref("text") == null ? "peace was never an option" : pref("text")),
});

// Pure path/layout helpers (also exercised by test/goose.js).
const quadAt = (p0, cp, p1, t) => { const u = 1 - t; return [u * u * p0[0] + 2 * u * t * cp[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * cp[1] + t * t * p1[1]]; };
const quadAngle = (p0, cp, p1, t) => Math.atan2(2 * (1 - t) * (cp[1] - p0[1]) + 2 * t * (p1[1] - cp[1]), 2 * (1 - t) * (cp[0] - p0[0]) + 2 * t * (p1[0] - cp[0]));
const makeCurve = (p0, p1, bend) => { const dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.hypot(dx, dy) || 1; return [(p0[0] + p1[0]) / 2 - (dy / len) * bend, (p0[1] + p1[1]) / 2 + (dx / len) * bend]; };
const curveLen = (p0, cp, p1) => { let d = 0, q0 = p0; for (let i = 1; i <= 10; i++) { const q = quadAt(p0, cp, p1, i / 10); d += Math.hypot(q[0] - q0[0], q[1] - q0[1]); q0 = q; } return d; };
const clampBox = (x, y, w, h, sw, sh, topSafe, pad) => [clamp(x, pad, Math.max(pad, sw - w - pad)), clamp(y, topSafe, Math.max(topSafe, sh - h - pad))];
function pickTarget(from, sw, sh, scale, r = Math.random) {
  const padX = EDGE_X * Math.max(0.8, scale), minY = TOP_SAFE + 42 * scale, maxY = Math.max(minY + 20, sh - BOTTOM_SAFE);
  const yFloor = r() < 0.08 ? Math.max(TOP_SAFE + 10, minY - 30) : minY; // mostly avoid Dynamic Island / status bar
  for (let i = 0; i < 6; i++) {
    const x = padX + r() * Math.max(20, sw - padX * 2), y = yFloor + r() * Math.max(20, maxY - yFloor);
    if (Math.hypot(x - from[0], y - from[1]) >= 75) return [x, y];
  }
  return [from[0] < sw / 2 ? sw - padX : padX, (yFloor + maxY) / 2];
}
const exitPoint = (from, sw, sh, scale) => [from[0] > sw / 2 ? sw + 46 * scale : -46 * scale, clamp(from[1] + rand(-28, 28), TOP_SAFE + 60, sh - 60)];
function pickAction(s, r = Math.random) {
  const x = r();
  if (s.notes && x < 0.06) return "note";
  if (s.honk && x < 0.22) return "honk";
  return x < 0.40 ? "stand" : x < 0.58 ? "run" : "walk";
}

function shape(parent, p, fill, stroke, lw, frame) {
  const l = cls("CAShapeLayer").layer();
  if (frame) l.setFrame_(frame);
  if (p) l.setPath_(p.CGPath());
  l.setFillColor_(fill || null); l.setStrokeColor_(stroke || null);
  if (lw) { l.setLineWidth_(lw); l.setLineCap_("round"); l.setLineJoin_("round"); }
  if (parent) parent.addSublayer_(l);
  return l;
}
const oval = (parent, rect, fill) => shape(parent, pathOf(p => p.appendPath_(cls("UIBezierPath").bezierPathWithOvalInRect_(rect))), fill, null, 0, [0, 0, GW, GH]);
const setScale = (layer, sx, sy) => layer.setTransform_([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); // direct matrix avoids KVC flip-Y decomposition

// Vector goose (side view facing right). Neck sits behind body and body stroke leaves a gap at the join for zero seam.
const legPath = p => { p.moveToPoint_([4, 1]); p.addLineToPoint_([4, 10.5]); p.addLineToPoint_([10.5, 12.2]); p.moveToPoint_([4, 10.5]); p.addLineToPoint_([9.2, 13.6]); p.moveToPoint_([4, 10.5]); p.addLineToPoint_([2.5, 12.8]); };
const neckPath = p => {
  p.moveToPoint_([25.5, 27]);
  p.addCurveToPoint_controlPoint1_controlPoint2_([32.5, 11], [27, 20.5], [30, 15.5]);
  p.addCurveToPoint_controlPoint1_controlPoint2_([43.5, 5.5], [34, 3.8], [39.8, 2.2]);
  p.addCurveToPoint_controlPoint1_controlPoint2_([43.8, 12.8], [45.6, 7.6], [45.6, 10.8]);
  p.addCurveToPoint_controlPoint1_controlPoint2_([37.2, 28], [41.2, 16.5], [38.5, 21]);
  p.closePath();
};
const bodyOutline = p => {
  p.moveToPoint_([36.8, 22.8]);
  p.addCurveToPoint_controlPoint1_controlPoint2_([33.5, 35.6], [41, 25], [39.8, 32]);
  p.addCurveToPoint_controlPoint1_controlPoint2_([7.5, 30.2], [25, 39.2], [12, 37.8]);
  p.addQuadCurveToPoint_controlPoint_([4, 19], [5, 25.2]);
  p.addQuadCurveToPoint_controlPoint_([21.5, 21.6], [11.5, 23]);
  p.addQuadCurveToPoint_controlPoint_([27.5, 21.5], [24.8, 21.2]);
};
const bodyFillPath = p => { bodyOutline(p); p.addQuadCurveToPoint_controlPoint_([36.8, 22.8], [32, 20.8]); p.closePath(); };
const wingPath = p => { p.moveToPoint_([13.5, 25.5]); p.addCurveToPoint_controlPoint1_controlPoint2_([28.5, 28], [16.5, 32.8], [24.5, 32]); p.moveToPoint_([16.5, 28.8]); p.addQuadCurveToPoint_controlPoint_([22.5, 29.8], [19.8, 30.8]); };
const mudPath = p => { p.moveToPoint_([0, 0]); p.addLineToPoint_([6.5, -2.5]); p.moveToPoint_([0, 0]); p.addLineToPoint_([7.5, 0]); p.moveToPoint_([0, 0]); p.addLineToPoint_([6.5, 2.5]); p.moveToPoint_([0, 0]); p.addLineToPoint_([-2.2, 0]); };

function buildGoose(index) {
  const root = cls("CALayer").layer(); root.setBounds_([0, 0, GW, GH]); root.setAnchorPoint_([0.5, GROUND / GH]);
  oval(root, [12, 41.5, 28, 6.2], cg([0, 0, 0], 0.17));
  const lp = pathOf(legPath);
  const legL = shape(root, lp, null, null, 2.5, [0, 0, 14, 15]); legL.setAnchorPoint_([4 / 14, 1 / 15]); legL.setPosition_([21.5, 33.5]);
  const legR = shape(root, lp, null, null, 2.5, [0, 0, 14, 15]); legR.setAnchorPoint_([4 / 14, 1 / 15]); legR.setPosition_([28.5, 33.5]);

  const neck = cls("CALayer").layer(); neck.setBounds_([0, 0, GW, GH]); neck.setAnchorPoint_([31.5 / GW, 24 / GH]); neck.setPosition_([31.5, 24]);
  const neckShape = shape(neck, pathOf(neckPath), null, null, 1.15, [0, 0, GW, GH]);
  const jaw = shape(neck, pathOf(p => { p.moveToPoint_([44.4, 12.1]); p.addLineToPoint_([52, 14.3]); p.addLineToPoint_([44.4, 13.5]); p.closePath(); }), null, null, 0.8, [0, 0, GW, GH]);
  jaw.setOpacity_(0);
  const beak = shape(neck, pathOf(p => { p.moveToPoint_([44.2, 8.8]); p.addLineToPoint_([53.6, 10.6]); p.addQuadCurveToPoint_controlPoint_([53.4, 12.4], [54.6, 11.5]); p.addLineToPoint_([44.1, 12.9]); p.closePath(); }), null, null, 0.9, [0, 0, GW, GH]);
  oval(neck, [46.6, 9.8, 1.3, 1.1], cg([0.45, 0.19, 0.03]));
  oval(neck, [38.6, 10.4, 3.6, 2.0], cg([1, 0.45, 0.55], 0.34));
  oval(neck, [39.6, 6.5, 3.3, 3.5], cg([0.1, 0.1, 0.12]));
  oval(neck, [40.6, 7.2, 1.15, 1.15], cg([1, 1, 1], 0.95));
  root.addSublayer_(neck);

  const body = cls("CALayer").layer(); body.setBounds_([0, 0, GW, GH]); body.setAnchorPoint_([0.5, 0.58]); body.setPosition_([28, 28]);
  const bodyFill = shape(body, pathOf(bodyFillPath), null, null, 0, [0, 0, GW, GH]);
  const bodyStroke = shape(body, pathOf(bodyOutline), null, null, 1.15, [0, 0, GW, GH]);
  const wing = shape(body, pathOf(wingPath), null, null, 1.35, [0, 0, GW, GH]);
  root.addSublayer_(body);
  return { index, root, legL, legR, neck, neckShape, jaw, beak, body, bodyFill, bodyStroke, wing, pos: [0, 0], dir: 1, carrying: false, dead: false };
}

function paintGoose(g, colorsOn) {
  const p = PALETTES[colorsOn ? g.index % PALETTES.length : 0];
  noAnim(() => {
    const bFill = cg(p.body), bStroke = cg(p.stroke), bk = cg(p.beak), bl = cg(p.bill);
    g.bodyFill.setFillColor_(bFill); g.bodyStroke.setStrokeColor_(bStroke); g.wing.setStrokeColor_(cg(p.wing));
    g.neckShape.setFillColor_(bFill); g.neckShape.setStrokeColor_(bStroke);
    g.beak.setFillColor_(bk); g.beak.setStrokeColor_(bl); g.jaw.setFillColor_(bk); g.jaw.setStrokeColor_(bl);
    g.legL.setStrokeColor_(cg(p.leg, 0.9)); g.legR.setStrokeColor_(cg(p.leg));
  });
}

let ui = null, geese = [], muds = [], notes = [], on = true, gen = 0, sw = 393, sh = 852;

function findScene() {
  const app = cls("UIApplication").sharedApplication();
  if (app.respondsToSelector_("windowSceneManager")) {
    const sm = app.windowSceneManager();
    if (sm && sm.respondsToSelector_("embeddedDisplayWindowScene")) { const s = sm.embeddedDisplayWindowScene(); if (s) return s; }
  }
  for (const w of app.windows()) if (String(w.class()) === "SBHomeScreenWindow" && w.windowScene()) return w.windowScene();
  return null;
}

function ensureOverlay() {
  if (ui) return true;
  const scene = findScene();
  if (!scene) { log("Goose: no SpringBoard window scene found"); return false; }
  const b = scene.screen().bounds();
  sw = Math.min(b[2], b[3]) || device.width; sh = Math.max(b[2], b[3]) || device.height;
  const win = cls("UIWindow").alloc().initWithWindowScene_(scene);
  if (!win) { log("Goose: failed to create overlay window"); return false; }
  win.setFrame_([0, 0, sw, sh]); win.setWindowLevel_(1000000);
  win.setBackgroundColor_(cls("UIColor").clearColor());
  win.setUserInteractionEnabled_(false); win.layer().setAllowsHitTesting_(false);
  const vc = cls("UIViewController").alloc().init(), host = vc.view();
  host.setFrame_([0, 0, sw, sh]); host.setBackgroundColor_(cls("UIColor").clearColor());
  host.setUserInteractionEnabled_(false); host.layer().setAllowsHitTesting_(false);
  win.setRootViewController_(vc); win.setHidden_(false);
  whenGone(win, "setHidden:", 1);
  const mk = () => { const l = cls("CALayer").layer(); l.setFrame_([0, 0, sw, sh]); l.setAllowsHitTesting_(false); host.layer().addSublayer_(l); return l; };
  ui = { win, host, mudLayer: mk(), noteLayer: mk(), gooseLayer: mk(), fxLayer: mk() };
  return true;
}

function addMudBatch(p0, cp, p1, dur, scale) {
  if (!ui) return;
  const count = clamp(Math.floor(curveLen(p0, cp, p1) / (22 * Math.max(0.85, scale))), 2, 9);
  while (muds.length + count > MAX_MUD) { const old = muds.shift(); if (old) old.removeFromSuperlayer(); }
  const foot = pathOf(mudPath), brown = cg([0.46, 0.31, 0.19], 0.72), fadeDur = dur + 5.2;
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1), q = quadAt(p0, cp, p1, t), ang = quadAngle(p0, cp, p1, t), off = 4.2 * scale * (i % 2 ? -1 : 1);
    const fl = shape(ui.mudLayer, foot, null, brown, 1.5 * Math.max(0.8, scale), [0, 0, 10, 6]);
    fl.setAnchorPoint_([0, 0]); fl.setPosition_([q[0] + Math.sin(ang) * off, q[1] - Math.cos(ang) * off]); fl.setOpacity_(0);
    fl.setValue_forKeyPath_(ang, "transform.rotation.z");
    const ts = clamp(t * dur / fadeDur, 0.01, 0.85), a = holdAnim(cls("CAKeyframeAnimation").animationWithKeyPath_("opacity"), fadeDur);
    a.setKeyTimes_([0, Math.max(0.001, ts - 0.005), ts, clamp(ts + 2.4 / fadeDur, ts + 0.01, 0.95), 1]); a.setValues_([0, 0, 0.68, 0.55, 0]);
    fl.addAnimation_forKey_(a, "fade"); muds.push(fl);
  }
}

function showHonk(g, scale) {
  const bw = 64, bh = 28, [x, y] = clampBox(g.pos[0] + g.dir * 26 * scale - bw / 2, g.pos[1] - 58 * scale - bh / 2, bw, bh, sw, sh, TOP_SAFE, 10);
  const b = cls("CALayer").layer(); b.setBounds_([0, 0, bw, bh]); b.setPosition_([x + bw / 2, y + bh / 2]);
  b.setBackgroundColor_(cg([1, 1, 1], 0.96)); b.setBorderColor_(cg([0.15, 0.15, 0.18], 0.9)); b.setBorderWidth_(1.5); b.setCornerRadius_(10);
  b.setShadowColor_(cg([0, 0, 0], 0.25)); b.setShadowOpacity_(1); b.setShadowRadius_(4); b.setShadowOffset_([0, 2]);
  shape(b, pathOf(p => { p.moveToPoint_([bw / 2 - 6, bh - 1]); p.addLineToPoint_([bw / 2, bh + 6]); p.addLineToPoint_([bw / 2 + 6, bh - 1]); p.closePath(); }), cg([1, 1, 1], 0.96), cg([0.15, 0.15, 0.18], 0.9), 1.4);
  shape(b, pathOf(p => p.appendPath_(cls("UIBezierPath").bezierPathWithRect_([bw / 2 - 5.5, bh - 3, 11, 4]))), cg([1, 1, 1], 0.98), null, 0);
  const txt = cls("CATextLayer").layer(); txt.setFrame_([0, 5, bw, bh - 4]); txt.setContentsScale_(device.scale || 3);
  txt.setString_("HONK!"); txt.setFont_("Helvetica-Bold"); txt.setFontSize_(13.5); txt.setAlignmentMode_("center"); txt.setForegroundColor_(cg([0.12, 0.12, 0.14]));
  b.addSublayer_(txt); ui.fxLayer.addSublayer_(b);
  const pop = holdAnim(cls("CAKeyframeAnimation").animationWithKeyPath_("transform.scale"), 1.35);
  pop.setKeyTimes_([0, 0.10, 0.18, 0.80, 1]); pop.setValues_([0.2, 1.18, 1, 1, 0.5]);
  const op = holdAnim(cls("CAKeyframeAnimation").animationWithKeyPath_("opacity"), 1.35);
  op.setKeyTimes_([0, 0.08, 0.80, 1]); op.setValues_([0, 1, 1, 0]);
  b.addAnimation_forKey_(pop, "pop"); b.addAnimation_forKey_(op, "op");
  const myGen = gen; after(1.5, () => { if (myGen === gen) b.removeFromSuperlayer(); });
}

function makeNote(text) {
  const nw = 104, nh = 54, n = cls("CALayer").layer(); n.setBounds_([0, 0, nw, nh]);
  n.setBackgroundColor_(cg([1, 0.985, 0.91], 0.98)); n.setBorderColor_(cg([0.74, 0.72, 0.64], 0.9)); n.setBorderWidth_(1); n.setCornerRadius_(3);
  n.setShadowColor_(cg([0, 0, 0], 0.22)); n.setShadowOpacity_(1); n.setShadowRadius_(5); n.setShadowOffset_([0, 3]);
  const tape = cls("CALayer").layer(); tape.setFrame_([32, -4, 40, 9]); tape.setBackgroundColor_(cg([0.93, 0.42, 0.36], 0.65)); n.addSublayer_(tape);
  const t = cls("CATextLayer").layer(); t.setFrame_([7, 9, nw - 14, nh - 14]); t.setContentsScale_(device.scale || 3);
  t.setString_(text || "..."); t.setFont_("ChalkboardSE-Regular"); t.setFontSize_(11); t.setWrapped_(true); t.setAlignmentMode_("center"); t.setForegroundColor_(cg([0.16, 0.16, 0.18]));
  n.addSublayer_(t); n.setValue_forKeyPath_(rand(-0.14, 0.14), "transform.rotation.z");
  while (notes.length >= MAX_NOTES) { const old = notes.shift(); if (old) old.removeFromSuperlayer(); }
  ui.noteLayer.addSublayer_(n); notes.push(n);
  return n;
}

function clearGait(g) {
  for (const [l, k] of [[g.legL, "swing"], [g.legR, "swing"], [g.body, "bob"], [g.neck, "look"], [g.jaw, "open"]]) l.removeAnimationForKey_(k);
  noAnim(() => { g.legL.setValue_forKeyPath_(0, "transform.rotation.z"); g.legR.setValue_forKeyPath_(0, "transform.rotation.z"); g.body.setPosition_([28, 28]); g.neck.setValue_forKeyPath_(0, "transform.rotation.z"); g.jaw.setOpacity_(0); });
}

function moveLeg(g, to, dur, fast, mudOn, scale, note) {
  const from = g.pos, cp = makeCurve(from, to, rand(-28, 28));
  if (Math.abs(to[0] - from[0]) > 6) g.dir = to[0] >= from[0] ? 1 : -1;
  const bz = pathOf(p => { p.moveToPoint_(from); p.addQuadCurveToPoint_controlPoint_(to, cp); });
  noAnim(() => { g.root.setPosition_(to); g.root.setZPosition_(to[1]); setScale(g.root, g.dir * scale, scale); });
  const pa = holdAnim(cls("CAKeyframeAnimation").animationWithKeyPath_("position"), dur); pa.setPath_(bz.CGPath()); pa.setCalculationMode_("paced"); g.root.addAnimation_forKey_(pa, "pos");
  const za = holdAnim(cls("CABasicAnimation").animationWithKeyPath_("zPosition"), dur); za.setFromValue_(from[1]); za.setToValue_(to[1]); g.root.addAnimation_forKey_(za, "z");
  const amp = fast ? 0.56 : 0.36, step = fast ? 0.22 : 0.44, reps = Math.max(1, dur / step);
  const swing = ph => { const a = cls("CAKeyframeAnimation").animationWithKeyPath_("transform.rotation.z"); a.setValues_([ph * amp, -ph * amp, ph * amp]); a.setDuration_(step); a.setRepeatCount_(reps); return a; };
  g.legL.addAnimation_forKey_(swing(1), "swing"); g.legR.addAnimation_forKey_(swing(-1), "swing");
  const bob = cls("CAKeyframeAnimation").animationWithKeyPath_("position.y"); bob.setValues_([28, fast ? 24.8 : 26.2, 28]); bob.setDuration_(step / 2); bob.setRepeatCount_(reps * 2); g.body.addAnimation_forKey_(bob, "bob");
  const tilt = cls("CABasicAnimation").animationWithKeyPath_("transform.rotation.z"); tilt.setFromValue_(fast ? 0.26 : 0.06); tilt.setToValue_(fast ? 0.30 : -0.04); tilt.setDuration_(step * 2); tilt.setAutoreverses_(true); tilt.setRepeatCount_(Math.max(1, dur / (step * 4))); g.neck.addAnimation_forKey_(tilt, "look");
  if (mudOn) addMudBatch(from, cp, to, dur, scale);
  if (note) {
    const ox = -g.dir * 42 * scale, oy = -12 * scale, ns = [from[0] + ox, from[1] + oy], nc = [cp[0] + ox, cp[1] + oy];
    const [nx, ny] = clampBox(to[0] + ox - 52, to[1] + oy - 27, 104, 54, sw, sh, TOP_SAFE, 10);
    const ne = [nx + 52, ny + 27];
    const na = holdAnim(cls("CAKeyframeAnimation").animationWithKeyPath_("position"), dur);
    na.setPath_(pathOf(p => { p.moveToPoint_(ns); p.addQuadCurveToPoint_controlPoint_(ne, nc); }).CGPath()); na.setCalculationMode_("paced");
    noAnim(() => note.setPosition_(ne)); note.addAnimation_forKey_(na, "pos");
    const myGen = gen;
    after(dur + 0.05, () => {
      if (myGen !== gen) return;
      const f = holdAnim(cls("CAKeyframeAnimation").animationWithKeyPath_("opacity"), 9.0);
      f.setKeyTimes_([0, 8 / 9, 1]); f.setValues_([1, 1, 0]); note.addAnimation_forKey_(f, "fade");
      after(9.3, () => { if (myGen !== gen) return; note.removeFromSuperlayer(); const i = notes.indexOf(note); if (i >= 0) notes.splice(i, 1); });
    });
  }
  g.pos = to;
}

function nextLeg(g, myGen) {
  if (!on || myGen !== gen || g.dead || !ui) return;
  const s = settings(); clearGait(g);
  if (g.carrying) {
    g.carrying = false;
    const enterRight = g.pos[0] > sw / 2, pad = 62 + 42 * s.scale;
    const minX = enterRight ? 54 : Math.min(sw / 2, pad), maxX = enterRight ? Math.max(sw / 2, sw - pad) : sw - 54;
    const to = [rand(minX, Math.max(minX, maxX)), clamp(rand(TOP_SAFE + 85, sh - 95), TOP_SAFE + 70, Math.max(TOP_SAFE + 70, sh - 95))];
    const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 0), to) / (78 * s.speed), 1.4, 5.5);
    moveLeg(g, to, dur, false, false, s.scale, makeNote(s.text));
    return after(dur + 0.5, () => nextLeg(g, myGen));
  }
  const act = pickAction(s);
  if (act === "stand") {
    const dur = rand(1.8, 3.6), look = cls("CAKeyframeAnimation").animationWithKeyPath_("transform.rotation.z");
    look.setValues_([0, 0.24, -0.14, 0.34, 0]); look.setKeyTimes_([0, 0.25, 0.55, 0.8, 1]); look.setDuration_(dur); g.neck.addAnimation_forKey_(look, "look");
    return after(dur, () => nextLeg(g, myGen));
  }
  if (act === "honk") {
    const tilt = holdAnim(cls("CAKeyframeAnimation").animationWithKeyPath_("transform.rotation.z"), 0.8); tilt.setValues_([0, 0.34, 0.34, 0]); tilt.setKeyTimes_([0, 0.2, 0.78, 1]); g.neck.addAnimation_forKey_(tilt, "look");
    const open = holdAnim(cls("CAKeyframeAnimation").animationWithKeyPath_("opacity"), 0.8); open.setValues_([0, 1, 1, 0]); open.setKeyTimes_([0, 0.2, 0.78, 1]); g.jaw.addAnimation_forKey_(open, "open");
    showHonk(g, s.scale); return after(1.3, () => nextLeg(g, myGen));
  }
  if (act === "note") {
    const to = exitPoint(g.pos, sw, sh, s.scale), dur = clamp(Math.hypot(to[0] - g.pos[0], to[1] - g.pos[1]) / (105 * s.speed), 1.0, 4.0);
    g.carrying = true; moveLeg(g, to, dur, true, s.mud && Math.random() < 0.5, s.scale, null);
    return after(dur + 0.5, () => nextLeg(g, myGen));
  }
  const fast = act === "run", to = pickTarget(g.pos, sw, sh, s.scale);
  const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 14), to) / ((fast ? 148 : 66) * s.speed), 0.9, 6.5);
  moveLeg(g, to, dur, fast, s.mud && Math.random() < (fast ? 0.85 : 0.45), s.scale, null);
  after(dur + (fast ? rand(0.1, 0.4) : rand(0.25, 0.9)), () => nextLeg(g, myGen));
}

function reconcile() {
  if (!ui) return;
  const s = settings();
  while (geese.length > s.count) { const g = geese.pop(); g.dead = true; g.root.removeFromSuperlayer(); }
  while (geese.length < s.count) {
    const g = buildGoose(geese.length); g.pos = [rand(60, sw - 60), rand(TOP_SAFE + 80, sh - 120)]; g.dir = Math.random() < 0.5 ? 1 : -1;
    noAnim(() => { g.root.setPosition_(g.pos); g.root.setZPosition_(g.pos[1]); setScale(g.root, g.dir * s.scale, s.scale); });
    paintGoose(g, s.colors); ui.gooseLayer.addSublayer_(g.root); geese.push(g);
    const myGen = gen; after(rand(0.15, 0.9), () => nextLeg(g, myGen));
  }
  for (const g of geese) { paintGoose(g, s.colors); noAnim(() => setScale(g.root, g.dir * s.scale, s.scale)); }
}

function clearAll() {
  gen++;
  for (const g of geese) { g.dead = true; g.root.removeFromSuperlayer(); }
  for (const l of muds) l.removeFromSuperlayer();
  for (const l of notes) l.removeFromSuperlayer();
  geese = []; muds = []; notes = [];
  if (ui && ui.fxLayer) { const subs = ui.fxLayer.sublayers(); if (subs) for (const l of subs) l.removeFromSuperlayer(); }
}

function apply() {
  try {
    if (!on) { clearAll(); if (ui) ui.win.setHidden_(true); return log("Goose off"); }
    if (!ensureOverlay()) return;
    ui.win.setHidden_(false); const first = geese.length === 0; reconcile();
    if (first) log("Goose", VERSION, "ready");
  } catch (e) { log("Goose:", String(e)); }
}

onPrefs(() => { if (on) apply(); });
onSwitch(v => { on = !!v; apply(); });
after(0.8, apply);
