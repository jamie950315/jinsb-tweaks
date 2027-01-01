// Edgy for jinsb, iOS 27: Samsung/3Edgy5Me-style edge lighting on incoming notifications.
// All motion runs in the render server via Core Animation; hooks return immediately and only read
// sectionIdentifier (never title, text, or sender). The overlay window stays hidden when idle.
const VERSION = "0.1.0";
const FALLBACK = [0.76, 0.89, 1.0], PREVIEW_RGB = [0.18, 0.68, 1.0];
const RAINBOW = [[1, 0.23, 0.36], [1, 0.62, 0.04], [1, 0.9, 0.12], [0.18, 0.86, 0.45], [0.08, 0.74, 1], [0.36, 0.36, 1], [0.85, 0.25, 1], [1, 0.23, 0.36]];
const WINDOW_LEVEL = 100000050.0, CI_FORMAT_RGBA8 = 264, SAMPLE_SIDE = 8; // above NetHUD (1e8) and Chroma
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const has = (o, s) => !!o && !!o.respondsToSelector_(s);
const ask = (o, s) => has(o, s) ? o[s]() : null;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Bounded UIColor cache so raw CGColor pointers (JSPtr) stay alive across cross-process calls.
const colorCache = new Map();
function uiColor(r, g, b, a) {
  const key = `${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${Math.round(a * 100)}`;
  let c = colorCache.get(key);
  if (!c) {
    if (colorCache.size >= 128) colorCache.delete(colorCache.keys().next().value);
    c = cls("UIColor").colorWithRed_green_blue_alpha_(r, g, b, a);
    colorCache.set(key, c);
  }
  return c;
}
const cg = (rgb, a = 1) => uiColor(rgb[0], rgb[1], rgb[2], a).CGColor();

function decodeB64(s) {
  const out = [];
  for (let i = 0, buf = 0, bits = 0; i < s.length && s[i] !== "="; i++) {
    const v = B64.indexOf(s[i]);
    if (v < 0) continue;
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
  }
  return out;
}
function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const h = !d ? 0 : mx === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6 : mx === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6;
  return [h, mx ? d / mx : 0, mx];
}
function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6];
}
// Pick the dominant lively colour from RGBA8 bytes; ignore white, black, grey and transparent pixels.
function dominantColor(bytes) {
  const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i + 3 < bytes.length; i += 4) {
    const a = bytes[i + 3] / 255;
    if (a < 0.5) continue;
    const r = bytes[i] / 255, g = bytes[i + 1] / 255, b = bytes[i + 2] / 255, [h, s, v] = rgbToHsv(r, g, b);
    if (v < 0.16 || s < 0.20 || (v > 0.90 && s < 0.18)) continue;
    const w = s * (0.35 + 0.65 * s) * Math.min(1, v * 1.15) * a, bin = bins[Math.floor(h * 12) % 12];
    bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w;
  }
  const best = bins.reduce((m, b) => (!m || b.w > m.w ? b : m), null);
  if (!best || best.w < 0.25) return FALLBACK;
  const [h, s, v] = rgbToHsv(best.r / best.w, best.g / best.w, best.b / best.w);
  return hsvToRgb(h, Math.max(s, 0.72), Math.max(v, 0.94));
}

const iconCache = new Map();
let ciCtx = null;
function appColor(bundleId) {
  if (!bundleId) return FALLBACK;
  if (iconCache.has(bundleId)) return iconCache.get(bundleId);
  let rgb = FALLBACK;
  try {
    const UIImage = cls("UIImage"), img = has(UIImage, "_applicationIconImageForBundleIdentifier:format:scale:")
      ? UIImage._applicationIconImageForBundleIdentifier_format_scale_(bundleId, 2, (device && device.scale) || 3) : null;
    if (img) {
      if (!ciCtx) ciCtx = cls("CIContext").context();
      const ci = cls("CIImage").alloc().initWithImage_(img), ext = ci ? ask(ci, "extent") : null;
      if (ci && ext && ext[2] > 0 && ext[3] > 0) {
        const sx = SAMPLE_SIDE / ext[2], sy = SAMPLE_SIDE / ext[3];
        const small = ci.imageByApplyingTransform_([sx, 0, 0, sy, -ext[0] * sx, -ext[1] * sy]);
        const buf = cls("NSMutableData").dataWithLength_(SAMPLE_SIDE * SAMPLE_SIDE * 4);
        ciCtx.render_toBitmap_rowBytes_bounds_format_colorSpace_(small, buf.mutableBytes(), SAMPLE_SIDE * 4, [0, 0, SAMPLE_SIDE, SAMPLE_SIDE], CI_FORMAT_RGBA8, null);
        rgb = dominantColor(decodeB64(String(buf.base64EncodedStringWithOptions_(0))));
        if (img && ci && small && buf) rgb = rgb; // keep references live through render
      }
    }
  } catch (e) { log("Edgy: icon color", bundleId, String(e)); }
  if (iconCache.size >= 128) iconCache.delete(iconCache.keys().next().value);
  iconCache.set(bundleId, rgb);
  return rgb;
}

function findScene() {
  const scenes = ask(cls("UIApplication").sharedApplication(), "connectedScenes");
  const arr = scenes && has(scenes, "allObjects") ? scenes.allObjects() : (scenes || []);
  let best = null, score = -1;
  for (const s of arr) {
    if (!has(s, "activationState") || !has(s, "screen")) continue;
    const sc = Number(s.activationState()) === 0 ? 10 : Number(s.activationState()) === 1 ? 5 : 1;
    if (sc > score) { score = sc; best = s; }
  }
  return best;
}
function makeShape(parent) {
  const l = cls("CAShapeLayer").layer();
  l.setFillColor_(null); l.setLineCap_("round"); l.setLineJoin_("round"); l.setOpacity_(0);
  parent.addSublayer_(l); return l;
}
// Fixed screen-sized wrapper holds the rounded-rect mask so the conic gradient rotates inside it.
function makeConic(parent, colors, w, h) {
  const wrap = cls("CALayer").layer(), grad = cls("CAGradientLayer").layer(), side = Math.ceil(Math.hypot(w, h)) + 8;
  wrap.setFrame_([0, 0, w, h]); wrap.setOpacity_(0);
  grad.setType_("conic"); grad.setStartPoint_([0.5, 0.5]); grad.setEndPoint_([0.5, 0]);
  grad.setColors_(colors); grad.setBounds_([0, 0, side, side]); grad.setPosition_([w / 2, h / 2]);
  const mask = cls("CAShapeLayer").layer();
  mask.setFrame_([0, 0, w, h]); mask.setFillColor_(null); mask.setLineCap_("round"); mask.setLineJoin_("round");
  mask.setStrokeColor_(cg([1, 1, 1], 1));
  wrap.addSublayer_(grad); wrap.setMask_(mask); parent.addSublayer_(wrap);
  return { wrap, grad, mask };
}
function halfPath(w, h, r, ins, dir) {
  const p = cls("UIBezierPath").bezierPath(), edge = dir > 0 ? w - ins : ins, cx = dir > 0 ? w - ins - r : ins + r;
  p.moveToPoint_([w / 2, ins]); p.addLineToPoint_([cx, ins]);
  p.addArcWithCenter_radius_startAngle_endAngle_clockwise_([cx, ins + r], r, -Math.PI / 2, dir > 0 ? 0 : -Math.PI, dir > 0);
  p.addLineToPoint_([edge, h - ins - r]);
  p.addArcWithCenter_radius_startAngle_endAngle_clockwise_([cx, h - ins - r], r, dir > 0 ? 0 : Math.PI, Math.PI / 2, dir > 0);
  p.addLineToPoint_([w / 2, h - ins]); return p;
}

let ui = null, on = true, runId = 0, lastPreview = false, lastFire = { id: "", t: 0 };
const prefs = () => ({ style: String(pref("style") || "Chase"), width: clamp(Number(pref("width")) || 4, 2, 8), seconds: clamp(Number(pref("seconds")) || 2, 1, 5), appcolor: pref("appcolor") !== false });
function ensureUI() {
  if (ui) return ui;
  const scene = findScene(), screen = scene ? scene.screen() : cls("UIScreen").mainScreen();
  const bounds = screen.bounds(), w = bounds[2], h = bounds[3];
  const rawR = has(screen, "_displayCornerRadius") ? Number(screen._displayCornerRadius()) : 0;
  const win = scene ? cls("UIWindow").alloc().initWithWindowScene_(scene) : cls("UIWindow").alloc().initWithFrame_(bounds);
  win.setWindowLevel_(WINDOW_LEVEL); win.setBackgroundColor_(uiColor(0, 0, 0, 0));
  win.setUserInteractionEnabled_(false); win.setOpaque_(false); win.setHidden_(true);
  const root = cls("UIViewController").alloc().init(), v = root.view();
  v.setBackgroundColor_(uiColor(0, 0, 0, 0)); v.setUserInteractionEnabled_(false); v.setFrame_(bounds);
  win.setRootViewController_(root);
  for (const l of [win.layer(), v.layer()]) if (has(l, "setAllowsHitTesting:")) l.setAllowsHitTesting_(false);
  whenGone(win, "setHidden:", 1);
  // Round-trip via KVC so CGColor stays an ObjC object inside setColors_'s NSArray (pointers < 2^53 are JS numbers).
  const tmp = cls("CALayer").layer(), vl = v.layer();
  const rainbowObjs = RAINBOW.map(c => { tmp.setBackgroundColor_(cg(c, 1)); return tmp.valueForKey_("backgroundColor"); });
  ui = {
    win, root, view: v, layer: vl, w, h, cornerR: rawR > 1 ? rawR : 55, lastW: -1, rainbowObjs,
    fullPath: null, leftPath: null, rightPath: null, flashHalo: makeShape(vl), flashCore: makeShape(vl),
    left: { halo: makeShape(vl), tail: makeShape(vl), core: makeShape(vl) },
    right: { halo: makeShape(vl), tail: makeShape(vl), core: makeShape(vl) },
    rbHalo: makeConic(vl, rainbowObjs, w, h), rbCore: makeConic(vl, rainbowObjs, w, h)
  };
  return ui;
}
function applyGeometry(u, lw) {
  if (Math.abs(u.lastW - lw) < 0.01) return;
  const ins = lw * 0.5 + 0.5, r = Math.max(0, u.cornerR - ins);
  const full = cls("UIBezierPath").bezierPathWithRoundedRect_cornerRadius_([ins, ins, u.w - ins * 2, u.h - ins * 2], r);
  const left = halfPath(u.w, u.h, r, ins, -1), right = halfPath(u.w, u.h, r, ins, 1);
  u.fullPath = full; u.leftPath = left; u.rightPath = right; u.lastW = lw; // retain UIBezierPaths for CGPaths
  const fp = full.CGPath(), lp = left.CGPath(), rp = right.CGPath();
  u.flashHalo.setPath_(fp); u.flashCore.setPath_(fp); u.rbHalo.mask.setPath_(fp); u.rbCore.mask.setPath_(fp);
  u.flashHalo.setLineWidth_(lw * 3.0); u.flashCore.setLineWidth_(lw);
  u.rbHalo.mask.setLineWidth_(lw * 3.4); u.rbCore.mask.setLineWidth_(lw * 1.15);
  for (const [s, p] of [[u.left, lp], [u.right, rp]]) {
    s.halo.setPath_(p); s.tail.setPath_(p); s.core.setPath_(p);
    s.halo.setLineWidth_(lw * 2.8); s.tail.setLineWidth_(lw * 1.35); s.core.setLineWidth_(lw * 0.68);
  }
}
function anim(clsName, path, dur, timing, setup) {
  const a = cls(clsName).animationWithKeyPath_(path);
  setup(a); a.setDuration_(dur); a.setRemovedOnCompletion_(false); a.setFillMode_("forwards");
  if (timing) a.setTimingFunction_(cls("CAMediaTimingFunction").functionWithName_(timing));
  return a;
}
const animKey = (p, v, t, d, fn) => anim("CAKeyframeAnimation", p, d, fn, a => { a.setValues_(v); a.setKeyTimes_(t); });
const animBasic = (p, f, to, d, fn) => anim("CABasicAnimation", p, d, fn, a => { a.setFromValue_(f); a.setToValue_(to); });
function clearLayers(u) {
  for (const l of [u.flashHalo, u.flashCore, u.left.halo, u.left.tail, u.left.core, u.right.halo, u.right.tail, u.right.core, u.rbHalo.wrap, u.rbHalo.grad, u.rbCore.wrap, u.rbCore.grad]) {
    l.removeAllAnimations(); if (l !== u.rbHalo.grad && l !== u.rbCore.grad) l.setOpacity_(0);
  }
}
const styleStroke = (l, c, sr, so) => { l.setStrokeColor_(c); l.setShadowColor_(c); l.setShadowOffset_([0, 0]); l.setShadowRadius_(sr); l.setShadowOpacity_(so); };

function playChase(u, rgb, lw, dur) {
  const main = cg(rgb, 1), halo = cg(rgb, 0.58), hot = cg(mix(rgb, [1, 1, 1], 0.62), 1);
  for (const side of [u.left, u.right]) {
    styleStroke(side.halo, halo, lw * 3.6, 0.95); styleStroke(side.tail, main, lw * 1.9, 1); styleStroke(side.core, hot, lw * 0.9, 1);
    for (const [l, st, en, op] of [
      [side.halo, [0, 0, 0.22, 0.72, 1], [0, 0.18, 0.72, 1, 1], [0, 0.80, 0.84, 0, 0]],
      [side.tail, [0, 0, 0.36, 0.86, 1], [0, 0.20, 0.80, 1, 1], [0, 1, 1, 0, 0]],
      [side.core, [0, 0.08, 0.58, 0.94, 1], [0, 0.22, 0.84, 1, 1], [0, 1, 1, 0, 0]]
    ]) {
      l.setStrokeStart_(0); l.setStrokeEnd_(0);
      l.addAnimation_forKey_(animKey("strokeStart", st, [0, 0.16, 0.44, 0.62, 1], dur, "easeInEaseOut"), "s");
      l.addAnimation_forKey_(animKey("strokeEnd", en, [0, 0.16, 0.44, 0.62, 1], dur, "easeInEaseOut"), "e");
      l.addAnimation_forKey_(animKey("opacity", op, [0, 0.06, 0.50, 0.68, 1], dur, "easeOut"), "o");
    }
  }
  styleStroke(u.flashHalo, halo, lw * 3.8, 1); styleStroke(u.flashCore, hot, lw * 1.6, 1);
  u.flashHalo.addAnimation_forKey_(animKey("opacity", [0, 0, 0.92, 0.46, 0], [0, 0.46, 0.58, 0.78, 1], dur, "easeOut"), "o");
  u.flashCore.addAnimation_forKey_(animKey("opacity", [0, 0, 0.98, 0.38, 0], [0, 0.48, 0.58, 0.76, 1], dur, "easeOut"), "o");
}
function playGlow(u, rgb, lw, dur) {
  const t = [0, 0.22, 0.48, 0.74, 1];
  styleStroke(u.flashHalo, cg(rgb, 0.58), lw * 3.8, 1); styleStroke(u.flashCore, cg(mix(rgb, [1, 1, 1], 0.42), 1), lw * 1.8, 1);
  u.flashHalo.addAnimation_forKey_(animKey("opacity", [0, 0.92, 0.18, 0.85, 0], t, dur, "easeInEaseOut"), "o");
  u.flashCore.addAnimation_forKey_(animKey("opacity", [0, 1, 0.22, 0.95, 0], t, dur, "easeInEaseOut"), "o");
  u.flashCore.addAnimation_forKey_(animKey("lineWidth", [lw * 0.8, lw * 1.25, lw * 0.85, lw * 1.2, lw * 0.75], t, dur, "easeInEaseOut"), "w");
}
function playRainbow(u, dur) {
  const t = [0, 0.14, 0.78, 1];
  u.rbHalo.wrap.addAnimation_forKey_(animKey("opacity", [0, 0.62, 0.56, 0], t, dur, "easeInEaseOut"), "o");
  u.rbCore.wrap.addAnimation_forKey_(animKey("opacity", [0, 1, 0.96, 0], t, dur, "easeInEaseOut"), "o");
  u.rbHalo.grad.addAnimation_forKey_(animBasic("transform.rotation.z", 0, Math.PI * 3, dur, "linear"), "r");
  u.rbCore.grad.addAnimation_forKey_(animBasic("transform.rotation.z", 0, Math.PI * 3, dur, "linear"), "r");
}
function play(rgb) {
  if (!on) return;
  try {
    const p = prefs(), u = ensureUI(), id = ++runId, cat = cls("CATransaction");
    cat.begin(); cat.setDisableActions_(true); clearLayers(u); applyGeometry(u, p.width); u.win.setHidden_(false); cat.commit();
    if (p.style === "Glow") playGlow(u, rgb, p.width, p.seconds);
    else if (p.style === "Rainbow") playRainbow(u, p.seconds);
    else playChase(u, rgb, p.width, p.seconds);
    after(p.seconds + 0.15, () => { if (id !== runId || !ui) return; clearLayers(ui); ui.win.setHidden_(true); });
  } catch (e) { log("Edgy: play", String(e)); }
}
function trigger(bundleId, previewRgb) {
  if (!on) return;
  const now = Date.now();
  if (!previewRgb && bundleId && lastFire.id === bundleId && now - lastFire.t < 250) return;
  if (!previewRgb) lastFire = { id: bundleId || "", t: now };
  const p = prefs();
  play(p.style === "Rainbow" ? FALLBACK : (p.appcolor ? (previewRgb || appColor(bundleId)) : FALLBACK));
}
function stop() { runId++; if (ui) { clearLayers(ui); ui.win.setHidden_(true); } }

try {
  lastPreview = !!pref("preview");
  if (cls("SBNotificationBannerDestination")) {
    hook("SBNotificationBannerDestination", "presentableWillAppearAsBanner:", (self, orig, presentable) => {
      orig();
      if (!on) return;
      try {
        const req = has(self, "_requestFromPresentable:") ? self._requestFromPresentable_(presentable) : ask(presentable, "notificationRequest");
        const sid = req ? ask(req, "sectionIdentifier") : null;
        after(0.02, () => trigger(sid ? String(sid) : ""));
      } catch (e) { log("Edgy: banner hook", String(e)); }
    });
  } else log("Edgy: missing SBNotificationBannerDestination");
  onPrefs(() => { if (!on) return; const p = !!pref("preview"); if (p !== lastPreview) { lastPreview = p; trigger("", PREVIEW_RGB); } });
  onSwitch(v => { on = !!v; if (!on) stop(); });
  log("Edgy", VERSION, "ready");
} catch (e) { log("Edgy:", String(e)); }
