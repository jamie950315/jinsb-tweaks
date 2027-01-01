// Charge for jinsb, iOS 27: full-screen charging animation when power connects.
// Core Animation runs all motion on the render server; this script only builds and tears down the overlay window.
const VERSION = "0.1.0", TAG = "Charge:";
const CTRL_CLS = "SBChargingController", TRIG_SEL = "playChargingChimeIfAppropriate";
const WIN_LEVEL = 100000000, COOLDOWN = 4, FADE_IN = 0.26, FADE_OUT = 0.45, PI = Math.PI;
const has = (o, s) => !!o && !!o.respondsToSelector_(s);
const ask = (o, s) => has(o, s) ? o[s]() : null;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const nowSec = () => Date.now() / 1000;

// Bounded UIColor cache keeps every colour alive across cross-process autorelease drains.
const colorCache = new Map();
function rgba(r, g, b, a) {
  const k = `${r},${g},${b},${a}`;
  let c = colorCache.get(k);
  if (!c) {
    c = cls("UIColor").colorWithRed_green_blue_alpha_(r, g, b, a);
    if (colorCache.size < 64) colorCache.set(k, c);
  }
  return c;
}
function palette(level) {
  if (level < 20) return { main: [1.0, 0.24, 0.22], hi: [1.0, 0.56, 0.46], deep: [0.62, 0.08, 0.08] };
  if (level < 50) return { main: [1.0, 0.78, 0.14], hi: [1.0, 0.92, 0.52], deep: [0.70, 0.42, 0.04] };
  return { main: [0.18, 0.90, 0.42], hi: [0.58, 1.0, 0.74], deep: [0.05, 0.46, 0.18] };
}
function settings() {
  const s = String(pref("style") || "Liquid"), d = pref("dim");
  return {
    style: s === "Ring" || s === "Pulse" ? s : "Liquid",
    seconds: clamp(Number(pref("seconds")) || 3, 2, 6),
    dim: clamp(Number(d == null ? 35 : d) || 0, 0, 80) / 100
  };
}
const readLevel = c => {
  const raw = ask(c, "batteryCapacityAsPercentage"), n = raw == null ? NaN : Number(raw);
  if (isFinite(n) && n >= 0) return clamp(Math.round(n), 0, 100);
  const f = Number(ask(c, "batteryCapacity"));
  return isFinite(f) ? clamp(Math.round(f * 100), 0, 100) : 75;
};
const liveCtrl = () => ask(cls("UIApplication").sharedApplication(), "chargingController");

let on = true, loggedErr = false, wasOnAC = null, lastFire = 0, gen = 0, lastPreview = null;
let activeWin = null, activeKeep = [], cachedSpark = null, cachedSparkCg = null;
const failOnce = e => { if (!loggedErr) { loggedErr = true; log(TAG, String(e)); } };
const keepObj = o => { if (o) activeKeep.push(o); return o; };

// connectedScenes is an NSSet; prefer the application UIWindowScene over Dynamic Island scenes.
function fgScene() {
  const raw = ask(cls("UIApplication").sharedApplication(), "connectedScenes");
  const scenes = has(raw, "allObjects") ? raw.allObjects() : raw;
  let best = null, score = -1;
  if (scenes && scenes.length) for (const s of scenes) {
    if (!has(s, "session")) continue;
    const role = String(ask(s.session(), "role") || "");
    const sc = (Number(ask(s, "activationState")) === 0 ? 1 : 0) + (role === "UIWindowSceneSessionRoleApplication" ? 2 : 0);
    if (sc > score && has(s, "windows")) { score = sc; best = s; }
  }
  return best;
}
const ease = (x1, y1, x2, y2) => cls("CAMediaTimingFunction").functionWithControlPoints____(x1, y1, x2, y2);
function anim(key, from, to, dur, o) {
  const a = cls("CABasicAnimation").animationWithKeyPath_(key);
  if (from !== null) a.setFromValue_(from);
  if (to !== null) a.setToValue_(to);
  a.setDuration_(dur);
  if (o && o.repeat) a.setRepeatCount_(1e9);
  if (o && o.auto) a.setAutoreverses_(true);
  if (o && o.timing) a.setTimingFunction_(o.timing);
  a.setFillMode_(o && o.fill || "forwards");
  a.setRemovedOnCompletion_(false);
  return a;
}
function kfan(key, vals, times, dur, o) {
  const a = cls("CAKeyframeAnimation").animationWithKeyPath_(key);
  a.setValues_(vals);
  if (times) a.setKeyTimes_(times);
  a.setDuration_(dur);
  if (o && o.repeat) a.setRepeatCount_(1e9);
  if (o && o.timing) a.setTimingFunction_(o.timing);
  a.setFillMode_(o && o.fill || "forwards");
  a.setRemovedOnCompletion_(false);
  return a;
}
function shadow(layer, color, op, r, off) {
  layer.setShadowColor_(color.CGColor());
  layer.setShadowOpacity_(op);
  layer.setShadowRadius_(r);
  layer.setShadowOffset_(off || [0, 0]);
}
// Retain UIBezierPath in activeKeep until Core Animation has consumed its CGPath.
function shape(frame, pathObj, fill, stroke, lw) {
  const l = cls("CAShapeLayer").layer();
  l.setFrame_(frame);
  if (pathObj) { keepObj(pathObj); l.setPath_(pathObj.CGPath()); }
  l.setFillColor_(fill ? fill.CGColor() : null);
  l.setStrokeColor_(stroke ? stroke.CGColor() : null);
  if (lw) l.setLineWidth_(lw);
  return l;
}
function delayed(child, delay, total) {
  const g = cls("CAAnimationGroup").animation();
  child.setBeginTime_(delay); g.setAnimations_([child]); g.setDuration_(total);
  g.setFillMode_("forwards"); g.setRemovedOnCompletion_(false);
  return g;
}
function roundedFont(size, weight) {
  const UIFont = cls("UIFont"), base = UIFont.systemFontOfSize_weight_(size, weight), fd = base.fontDescriptor();
  const r = fd && has(fd, "fontDescriptorWithDesign_") ? fd.fontDescriptorWithDesign_("UICTFontDescriptorSystemDesignRounded") : null;
  return r ? UIFont.fontWithDescriptor_size_(r, size) : base;
}
const ovalPath = (w, h) => cls("UIBezierPath").bezierPathWithOvalInRect_([0, 0, w, h]);
const arcPath = (rad, s, e) => cls("UIBezierPath").bezierPathWithArcCenter_radius_startAngle_endAngle_clockwise_([rad + 30, rad + 30], rad, s, e, true);
function wavePaths(W, poolH, amp, phase, cycles) {
  const fill = cls("UIBezierPath").bezierPath(), rim = cls("UIBezierPath").bezierPath();
  const totalW = W * 2, baseY = amp + 4, steps = 52;
  fill.moveToPoint_([0, poolH]);
  for (let i = 0; i <= steps; i++) {
    const x = (totalW * i) / steps, y = baseY + Math.sin((x / totalW) * cycles * 2 * PI + phase) * amp;
    fill.addLineToPoint_([x, y]);
    if (i === 0) rim.moveToPoint_([x, y]); else rim.addLineToPoint_([x, y]);
  }
  fill.addLineToPoint_([totalW, poolH]); fill.closePath();
  return { fill, rim };
}
function makeBadge(parent, W, H, level, pal, fontSize) {
  const c = rgba(...pal.main, 1), hi = rgba(...pal.hi, 1), blk = rgba(0, 0, 0, 0.65);
  const holder = cls("UIView").alloc().initWithFrame_([W / 2 - 120, H / 2 - 74, 240, 148]);
  holder.setUserInteractionEnabled_(false); holder.setBackgroundColor_(rgba(0, 0, 0, 0));
  parent.addSubview_(holder);
  const UIImg = cls("UIImage"), cfg = cls("UIImageSymbolConfiguration").configurationWithPointSize_weight_(28, 7);
  const bImg = has(UIImg, "systemImageNamed:withConfiguration:") ? UIImg.systemImageNamed_withConfiguration_("bolt.fill", cfg) : UIImg.systemImageNamed_("bolt.fill");
  const bolt = cls("UIImageView").alloc().initWithImage_(bImg);
  bolt.setFrame_([102, 6, 36, 36]); bolt.setContentMode_(1); bolt.setTintColor_(hi);
  shadow(bolt.layer(), c, 1, 14); holder.addSubview_(bolt);
  bolt.layer().addAnimation_forKey_(anim("transform.scale", 0.9, 1.12, 0.85, { repeat: true, auto: true, timing: ease(0.45, 0, 0.55, 1) }), "bpulse");

  const num = cls("UILabel").alloc().initWithFrame_([0, 46, 200, 86]);
  num.setText_(String(level)); num.setFont_(roundedFont(fontSize, 0.58)); num.setTextColor_(rgba(1, 1, 1, 1)); num.setTextAlignment_(1); num.sizeToFit();
  const pct = cls("UILabel").alloc().initWithFrame_([0, 0, 44, 44]);
  pct.setText_("%"); pct.setFont_(roundedFont(Math.round(fontSize * 0.4), 0.36)); pct.setTextColor_(hi); pct.sizeToFit();
  const nf = num.frame(), pf = pct.frame(), gap = 2, nx = (240 - nf[2] - gap - pf[2]) / 2;
  num.setFrame_([nx, 46, nf[2], nf[3]]); pct.setFrame_([nx + nf[2] + gap, 46 + nf[3] - pf[3] - 10, pf[2], pf[3]]);
  shadow(num.layer(), blk, 0.85, 16, [0, 2]); shadow(pct.layer(), c, 0.9, 10);
  holder.addSubview_(num); holder.addSubview_(pct);
  holder.layer().addAnimation_forKey_(kfan("transform.scale", [0.84, 1.04, 1.0], [0, 0.55, 1], 0.55, { timing: ease(0.2, 0.9, 0.25, 1) }), "pop");
  holder.layer().addAnimation_forKey_(anim("opacity", 0, 1, 0.3, { timing: ease(0, 0, 0.2, 1) }), "fin");
  return holder;
}
function buildLiquid(root, W, H, level, pal, dur) {
  const amp = 15, riseDur = Math.min(1.35, dur * 0.45), surfaceY = H * (0.90 - 0.80 * (level / 100)), poolH = H + amp + 80;
  const glow = shape([-60, H + 6, W + 120, 140], ovalPath(W + 120, 140), rgba(...pal.main, 0.85), null, 0);
  shadow(glow, rgba(...pal.main, 1), 0.95, 76, [0, -34]); root.addSublayer_(glow);

  const p1 = wavePaths(W, poolH, amp * 1.2, PI * 0.75, 2), p2 = wavePaths(W, poolH, amp, 0, 2);
  const w1 = shape([0, surfaceY - amp, W * 2, poolH], p1.fill, rgba(...pal.deep, 0.44), null, 0);
  const w2 = shape([0, surfaceY - amp, W * 2, poolH], p2.fill, rgba(...pal.main, 0.44), null, 0);
  const rim = shape([0, 0, W * 2, poolH], p2.rim, null, rgba(...pal.hi, 0.95), 2.8);
  shadow(rim, rgba(...pal.hi, 1), 0.9, 10, [0, -1]); w2.addSublayer_(rim);
  root.addSublayer_(w1); root.addSublayer_(w2);

  const startY = H + poolH / 2 + 10, endY = surfaceY - amp + poolH / 2, curve = ease(0.18, 0.88, 0.25, 1);
  w1.addAnimation_forKey_(anim("position.y", startY, endY, riseDur * 1.08, { timing: curve }), "rise");
  w2.addAnimation_forKey_(anim("position.y", startY, endY, riseDur, { timing: curve }), "rise");
  w1.addAnimation_forKey_(anim("transform.translation.x", 0, -W, 3.1, { repeat: true }), "slide");
  w2.addAnimation_forKey_(anim("transform.translation.x", -W, 0, 2.25, { repeat: true }), "slide");

  const maxTravel = Math.max(90, H - surfaceY - 12);
  for (let i = 0; i < 16; i++) {
    const r = 4 + ((i * 7) % 10), bx = 24 + ((i * 67 + 19) % Math.max(100, W - 48)), sway = (i % 2 ? -1 : 1) * (8 + (i % 4) * 5);
    const bl = shape([bx - r, H + r, r * 2, r * 2], ovalPath(r * 2, r * 2), rgba(1, 1, 1, 0.22), rgba(...pal.hi, 0.65), 1.1);
    const bDur = 1.55 + (i % 5) * 0.34, delay = (i * 0.16) % 1.4, g = cls("CAAnimationGroup").animation();
    g.setAnimations_([
      anim("position.y", H + r + 8, H - maxTravel * (0.55 + (i % 4) * 0.12), bDur, { timing: ease(0.25, 0.1, 0.5, 1) }),
      kfan("position.x", [bx, bx + sway, bx - sway * 0.6, bx + sway * 0.3], [0, 0.35, 0.7, 1], bDur),
      kfan("opacity", [0, 0.92, 0.75, 0], [0, 0.14, 0.74, 1], bDur)
    ]);
    g.setDuration_(bDur); g.setRepeatCount_(1e9); g.setFillMode_("forwards"); g.setRemovedOnCompletion_(false);
    bl.setOpacity_(0); root.addSublayer_(bl);
    bl.addAnimation_forKey_(delay > 0.01 ? delayed(g, delay, dur + 2) : g, "bub");
  }
}
function buildRing(root, W, H, level, pal, dur) {
  const cx = W / 2, cy = H / 2, r = 122, lw = 14, frac = Math.max(0.02, level / 100);
  const c = rgba(...pal.main, 1), hi = rgba(...pal.hi, 1), tr = r + 24;
  const halo = shape([cx - 144, cy - 144, 288, 288], ovalPath(288, 288), rgba(0, 0, 0, 0.42), rgba(...pal.main, 0.18), 2);
  shadow(halo, c, 0.68, 56); root.addSublayer_(halo);
  halo.addAnimation_forKey_(anim("transform.scale", 0.94, 1.05, 1.4, { repeat: true, auto: true, timing: ease(0.45, 0, 0.55, 1) }), "breathe");

  const ticks = shape([cx - tr - 30, cy - tr - 30, (tr + 30) * 2, (tr + 30) * 2], arcPath(tr, -PI / 2, PI * 1.5), null, rgba(...pal.hi, 0.34), 2.2);
  ticks.setLineDashPattern_([2, 11]); root.addSublayer_(ticks);
  ticks.addAnimation_forKey_(anim("transform.rotation.z", 0, PI * 2, 14, { repeat: true }), "spin");

  const box = [cx - r - 30, cy - r - 30, (r + 30) * 2, (r + 30) * 2], full = arcPath(r, -PI / 2, PI * 1.5), drawDur = Math.min(1.15, dur * 0.42);
  root.addSublayer_(shape(box, full, null, rgba(1, 1, 1, 0.14), lw));
  const bloom = shape(box, full, null, rgba(...pal.main, 0.38), lw + 16), prog = shape(box, full, null, hi, lw);
  bloom.setLineCap_("round"); bloom.setStrokeEnd_(0);
  prog.setLineCap_("round"); prog.setStrokeEnd_(0); shadow(prog, c, 1, 20);
  root.addSublayer_(bloom); root.addSublayer_(prog);
  const curve = ease(0.22, 0.92, 0.28, 1);
  bloom.addAnimation_forKey_(anim("strokeEnd", 0, frac, drawDur, { timing: curve }), "draw");
  prog.addAnimation_forKey_(anim("strokeEnd", 0, frac, drawDur, { timing: curve }), "draw");

  const dotHost = cls("CALayer").layer(), dot = shape([0, 0, 14, 14], ovalPath(14, 14), rgba(1, 1, 1, 1), null, 0);
  dotHost.setFrame_(box); shadow(dot, hi, 1, 12); dot.setPosition_([r + 30, 30]);
  dotHost.addSublayer_(dot); root.addSublayer_(dotHost);
  const dotPathObj = keepObj(arcPath(r, -PI / 2, -PI / 2 + 2 * PI * frac));
  const ride = cls("CAKeyframeAnimation").animationWithKeyPath_("position");
  ride.setPath_(dotPathObj.CGPath()); ride.setDuration_(drawDur); ride.setTimingFunction_(curve);
  ride.setFillMode_("forwards"); ride.setRemovedOnCompletion_(false);
  dot.addAnimation_forKey_(ride, "ride");
  dot.addAnimation_forKey_(anim("transform.scale", 0.9, 1.35, 0.55, { repeat: true, auto: true }), "twinkle");
}
// Build a soft feathered white dot CGImage via CIFilter (kept alive in cachedSpark / cachedSparkCg).
function sparkImage() {
  if (cachedSpark) return cachedSparkCg;
  const CIF = cls("CIFilter"), CICtx = cls("CIContext"), CIV = cls("CIVector"), CIC = cls("CIColor");
  if (CIF && CICtx && CIV && CIC) {
    const f = CIF.filterWithName_("CIRadialGradient");
    f.setValue_forKey_(CIV.vectorWithX_Y_(16, 16), "inputCenter");
    f.setValue_forKey_(1, "inputRadius0"); f.setValue_forKey_(15, "inputRadius1");
    f.setValue_forKey_(CIC.colorWithRed_green_blue_alpha_(1, 1, 1, 1), "inputColor0");
    f.setValue_forKey_(CIC.colorWithRed_green_blue_alpha_(1, 1, 1, 0), "inputColor1");
    const out = f.outputImage().imageByCroppingToRect_([0, 0, 32, 32]);
    const ctx = CICtx.context(), cg = ctx.createCGImage_fromRect_(out, [0, 0, 32, 32]);
    if (cg) { cachedSpark = out; cachedSparkCg = cg; return cg; }
  }
  const sym = cls("UIImage").systemImageNamed_("circle.fill");
  cachedSpark = sym; cachedSparkCg = sym ? sym.CGImage() : null;
  return cachedSparkCg;
}
function addFallbackSparks(root, W, H, pal, dur) {
  // jinsb's bridge sends CGImage pointers < 2^53 as JS numbers, which CAEmitterCell.contents (@) cannot accept as CGImageRef.
  const ox = W / 2, hi = rgba(...pal.hi, 1), c = rgba(...pal.main, 1);
  for (let i = 0; i < 20; i++) {
    const sz = 4 + ((i * 5) % 8), dx = ((i * 73) % 210) - 105, peakH = 140 + ((i * 97) % 390);
    const sp = shape([ox - sz / 2, H + sz, sz, sz], ovalPath(sz, sz), i % 3 ? hi : rgba(1, 1, 1, 1), null, 0);
    shadow(sp, c, 1, 9); sp.setOpacity_(0); root.addSublayer_(sp);
    const sDur = 1.15 + (i % 5) * 0.24, delay = (i * 0.14) % 1.4, g = cls("CAAnimationGroup").animation();
    g.setAnimations_([
      anim("position.y", H + 4, H - peakH, sDur, { timing: ease(0.18, 0.82, 0.35, 1) }),
      anim("position.x", ox + dx * 0.25, ox + dx, sDur, { timing: ease(0.2, 0.4, 0.6, 1) }),
      kfan("transform.scale", [0.6, 1.15, 0.25], [0, 0.22, 1], sDur),
      kfan("opacity", [0, 1, 0.75, 0], [0, 0.12, 0.68, 1], sDur)
    ]);
    g.setDuration_(sDur); g.setRepeatCount_(1e9); g.setFillMode_("forwards"); g.setRemovedOnCompletion_(false);
    sp.addAnimation_forKey_(delay > 0.01 ? delayed(g, delay, dur + 2) : g, "spk");
  }
}
function buildPulse(root, W, H, pal, dur) {
  const c = rgba(...pal.main, 1), hi = rgba(...pal.hi, 1), ox = W / 2, oy = H + 8;
  // Tucked below the bottom edge so only pure Gaussian shadow bloom radiates onto the screen.
  const outer = shape([ox - 160, H + 12, 320, 120], ovalPath(320, 120), c, null, 0);
  shadow(outer, c, 1, 80, [0, -36]); root.addSublayer_(outer);
  const core = shape([ox - 90, H + 16, 180, 90], ovalPath(180, 90), hi, null, 0);
  shadow(core, hi, 1, 48, [0, -24]); root.addSublayer_(core);
  core.addAnimation_forKey_(anim("transform.scale", 0.9, 1.22, 0.9, { repeat: true, auto: true, timing: ease(0.45, 0, 0.55, 1) }), "cp");

  // Five staggered expanding rings of light from the bottom edge
  const ringR = 120, ringBox = [ox - ringR, oy - ringR, ringR * 2, ringR * 2], rp = ovalPath(ringR * 2, ringR * 2);
  for (let i = 0; i < 5; i++) {
    const rl = shape(ringBox, rp, null, i % 2 ? c : hi, i % 2 ? 2.6 : 4.0);
    shadow(rl, c, 1, 20); rl.setOpacity_(0); root.addSublayer_(rl);
    const pDur = 2.05, delay = i * 0.42, g = cls("CAAnimationGroup").animation();
    g.setAnimations_([anim("transform.scale", 0.25, 4.1, pDur, { timing: ease(0.16, 0.8, 0.3, 1) }), kfan("opacity", [0, 0.95, 0.5, 0], [0, 0.12, 0.52, 1], pDur)]);
    g.setDuration_(pDur); g.setRepeatCount_(1e9); g.setFillMode_("forwards"); g.setRemovedOnCompletion_(false);
    rl.addAnimation_forKey_(delay > 0.01 ? delayed(g, delay, dur + 2) : g, "wave");
  }

  const E = cls("CAEmitterLayer"), Cell = cls("CAEmitterCell"), cg = sparkImage();
  if (E && Cell && cg && typeof cg === "object") {
    const em = E.layer(); em.setFrame_([0, 0, W, H]); em.setEmitterPosition_([ox, H - 6]);
    em.setEmitterSize_([120, 6]); em.setEmitterShape_("line"); em.setRenderMode_("additive");
    const cell = Cell.emitterCell();
    cell.setContents_(cg); cell.setBirthRate_(38); cell.setLifetime_(1.65); cell.setLifetimeRange_(0.6);
    cell.setVelocity_(320); cell.setVelocityRange_(160); cell.setEmissionLongitude_(-PI / 2); cell.setEmissionRange_(PI * 0.46);
    cell.setYAcceleration_(-55); cell.setScale_(0.35); cell.setScaleRange_(0.22); cell.setScaleSpeed_(-0.18);
    cell.setAlphaRange_(0.3); cell.setAlphaSpeed_(-0.55); cell.setColor_(hi.CGColor());
    em.setEmitterCells_([cell]); root.addSublayer_(em);
    const myGen = gen;
    after(Math.max(0.2, dur - 0.9), () => { if (myGen === gen) try { em.setBirthRate_(0); } catch (_) {} });
  } else {
    addFallbackSparks(root, W, H, pal, dur);
  }
}
function teardown() {
  gen++;
  if (activeWin) { try { activeWin.setHidden_(true); } catch (_) {} activeWin = null; activeKeep = []; }
}
function play(forcedLevel) {
  if (!on) return;
  try {
    teardown();
    const myGen = gen, scene = fgScene(), cfg = settings();
    const level = typeof forcedLevel === "number" ? clamp(Math.round(forcedLevel), 0, 100) : readLevel(liveCtrl());
    const pal = palette(level), bounds = scene ? ask(scene.coordinateSpace(), "bounds") : null;
    const W = (bounds && bounds[2]) || Number(device.width) || 393, H = (bounds && bounds[3]) || Number(device.height) || 852;
    const win = scene ? cls("UIWindow").alloc().initWithWindowScene_(scene) : cls("UIWindow").alloc().initWithFrame_([0, 0, W, H]);
    win.setFrame_([0, 0, W, H]); win.setWindowLevel_(WIN_LEVEL);
    win.setBackgroundColor_(rgba(0, 0, 0, 0)); win.setUserInteractionEnabled_(false); win.layer().setAllowsHitTesting_(false);
    const vc = cls("UIViewController").alloc().init(), host = vc.view(), root = host.layer();
    host.setFrame_([0, 0, W, H]); host.setBackgroundColor_(rgba(0, 0, 0, 0)); host.setUserInteractionEnabled_(false);
    win.setRootViewController_(vc); whenGone(win, "setHidden:", 1);

    const dim = cls("CALayer").layer(); dim.setFrame_([0, 0, W, H]); dim.setBackgroundColor_(rgba(0, 0, 0, cfg.dim).CGColor());
    root.addSublayer_(dim);
    if (cfg.style === "Ring") buildRing(root, W, H, level, pal, cfg.seconds);
    else if (cfg.style === "Pulse") buildPulse(root, W, H, pal, cfg.seconds);
    else buildLiquid(root, W, H, level, pal, cfg.seconds);
    keepObj(vc); keepObj(makeBadge(host, W, H, level, pal, cfg.style === "Ring" ? 66 : 74));

    root.setOpacity_(1);
    root.addAnimation_forKey_(anim("opacity", 0, 1, FADE_IN, { timing: ease(0.2, 0.9, 0.25, 1) }), "show");
    win.setHidden_(false); activeWin = win;
    after(Math.max(0.4, cfg.seconds - FADE_OUT), () => {
      if (myGen !== gen || activeWin !== win) return;
      try { root.setOpacity_(0); root.addAnimation_forKey_(anim("opacity", 1, 0, FADE_OUT, { timing: ease(0.4, 0, 1, 1) }), "hide"); } catch (_) {}
    });
    after(cfg.seconds + 0.08, () => { if (myGen === gen) teardown(); });
  } catch (e) { failOnce(e); teardown(); }
}

hook(CTRL_CLS, TRIG_SEL, (self, orig) => {
  const ans = orig();
  if (!on) return ans;
  after(0.02, () => {
    try {
      if (!on) return;
      const nowAC = !!ask(self, "isOnAC");
      if (wasOnAC === null) { wasOnAC = nowAC; return; }
      const rise = !wasOnAC && nowAC; wasOnAC = nowAC;
      if (!rise) return;
      const t = nowSec(); if (t - lastFire < COOLDOWN) return; lastFire = t;
      play(readLevel(self));
    } catch (e) { failOnce(e); }
  });
  return ans;
});
onPrefs(() => {
  try {
    const pv = !!pref("preview");
    if (lastPreview !== null && pv !== lastPreview) { lastPreview = pv; if (on) play(); }
    else { lastPreview = pv; if (on && activeWin) play(); }
  } catch (e) { failOnce(e); }
});
onSwitch(v => {
  on = !!v;
  if (!on) teardown();
  else { const c = liveCtrl(); wasOnAC = c ? !!ask(c, "isOnAC") : null; }
});
after(1, () => {
  try {
    const c = liveCtrl(); wasOnAC = c ? !!ask(c, "isOnAC") : null;
    lastPreview = !!pref("preview"); log("Charge", VERSION, "ready");
  } catch (e) { failOnce(e); }
});
