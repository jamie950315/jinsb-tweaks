// Livewall for jinsb, iOS 27: animated Core Animation wallpapers behind the home screen icons.
// All motion runs on the render server with low preferredFrameRateRange and zero repeating timers.
const VERSION = "0.1.0";
const TAG = 0x4c495657, FPS = [15, 24, 24], REP = 1e9, LAYER_CAP = 76;
const STYLES = ["Aurora", "Stars", "Matrix", "Lava"];
const KATA = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789";
const PRIMES = [11, 13, 17, 19, 23, 29, 31];

const CLASSIC = {
  Aurora: { bg: [0.02, 0.03, 0.08], bg2: [0.03, 0.06, 0.14], cols: [[0.08, 0.92, 0.60], [0.10, 0.78, 0.98], [0.50, 0.28, 0.96], [0.84, 0.24, 0.74]], head: [0.82, 1.0, 0.94] },
  Stars:  { bg: [0.01, 0.015, 0.05], bg2: [0.03, 0.04, 0.11], cols: [[0.24, 0.36, 0.88], [0.46, 0.28, 0.86], [0.18, 0.62, 0.92], [0.88, 0.90, 1.0]], head: [1.0, 0.97, 0.90] },
  Matrix: { bg: [0.0, 0.025, 0.01], bg2: [0.01, 0.05, 0.02], cols: [[0.04, 0.56, 0.20], [0.08, 0.92, 0.34], [0.18, 0.98, 0.44], [0.06, 0.72, 0.28]], head: [0.88, 1.0, 0.90] },
  Lava:   { bg: [0.05, 0.015, 0.05], bg2: [0.11, 0.025, 0.07], cols: [[1.0, 0.78, 0.18], [1.0, 0.44, 0.10], [0.96, 0.20, 0.34], [0.86, 0.16, 0.68]], head: [1.0, 0.92, 0.62] },
};
const PALETTES = {
  Sunset: { bg: [0.08, 0.02, 0.07], bg2: [0.16, 0.05, 0.09], cols: [[1.0, 0.72, 0.22], [1.0, 0.40, 0.18], [0.96, 0.24, 0.44], [0.66, 0.18, 0.66]], head: [1.0, 0.92, 0.78] },
  Ocean:  { bg: [0.01, 0.04, 0.10], bg2: [0.02, 0.09, 0.18], cols: [[0.10, 0.94, 0.80], [0.06, 0.70, 0.98], [0.12, 0.44, 0.96], [0.34, 0.26, 0.86]], head: [0.84, 0.98, 1.0] },
  Neon:   { bg: [0.04, 0.01, 0.09], bg2: [0.08, 0.02, 0.14], cols: [[1.0, 0.16, 0.68], [0.04, 0.94, 0.92], [0.54, 0.22, 1.0], [0.36, 1.0, 0.48]], head: [0.95, 0.92, 1.0] },
  Mono:   { bg: [0.03, 0.03, 0.04], bg2: [0.08, 0.08, 0.10], cols: [[0.92, 0.94, 0.96], [0.66, 0.70, 0.75], [0.46, 0.50, 0.56], [0.80, 0.82, 0.86]], head: [1.0, 1.0, 1.0] },
};

const clamp = (v, lo, hi, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb; };
const has = (o, s) => !!o && !!o.respondsToSelector_(s);
const rng = seed => { let s = seed | 0; return () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 0) % 10000) / 10000; }; };

function parseHex(text) {
  let s = String(text || "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
  const n = parseInt(s, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const h = !d ? 0 : mx === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6 : mx === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6;
  return [h, mx ? d / mx : 0, mx];
}
function hsvToRgb(h, s, v) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
}
function buildPalette(style, name, customHex) {
  const custom = parseHex(customHex);
  if (custom) {
    const [h, s, v] = rgbToHsv(custom[0], custom[1], custom[2]), cs = Math.max(0.25, s);
    return {
      bg: hsvToRgb(h, Math.min(0.85, cs), 0.06),
      bg2: hsvToRgb(h + 0.04, Math.min(0.85, cs), 0.13),
      cols: [
        hsvToRgb(h, Math.min(1, cs * 0.95), Math.max(0.75, v)),
        hsvToRgb(h + 0.07, Math.min(1, cs * 0.9), Math.max(0.7, v * 0.95)),
        hsvToRgb(h - 0.08, Math.min(1, cs), Math.max(0.62, v * 0.88)),
        hsvToRgb(h + 0.14, Math.min(1, cs * 0.85), Math.max(0.65, v * 0.9)),
      ],
      head: hsvToRgb(h, Math.min(0.22, cs * 0.3), 1.0),
    };
  }
  return PALETTES[name] || CLASSIC[style] || CLASSIC.Aurora;
}
function cfg() {
  const style = STYLES.indexOf(String(pref("style"))) >= 0 ? String(pref("style")) : "Aurora";
  const palette = String(pref("palette") || "Classic");
  return {
    style, palette, color: String(pref("color") || ""),
    speed: clamp(pref("speed"), 20, 200, 100) / 100,
    brightness: clamp(pref("brightness"), 20, 100, 85) / 100,
    blend: clamp(pref("blend"), 0, 80, 0) / 100,
    amount: clamp(pref("amount"), 50, 150, 100) / 100,
  };
}

// Bounded UIColor cache keeping both object (.cg) and raw pointer (.ptr) forms alive.
const colors = new Map();
function col(rgb, a = 1) {
  const k = `${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)},${Math.round(a * 100)}`;
  let e = colors.get(k);
  if (!e) {
    if (colors.size >= 160) colors.delete(colors.keys().next().value);
    const ui = cls("UIColor").colorWithRed_green_blue_alpha_(rgb[0], rgb[1], rgb[2], a);
    e = { ui, cg: ui.performSelector_("CGColor"), ptr: ui.CGColor() };
    colors.set(k, e);
  }
  return e;
}
const cgObj = (rgb, a = 1) => col(rgb, a).cg;
const cgPtr = (rgb, a = 1) => col(rgb, a).ptr;

const tfCache = Object.create(null);
const TF = n => tfCache[n] || (tfCache[n] = cls("CAMediaTimingFunction").functionWithName_(n));
const noImplicit = fn => { const T = cls("CATransaction"); T.begin(); T.setDisableActions_(true); try { fn(); } finally { T.commit(); } };
const warned = new Set();
const warn = (k, m) => { if (!warned.has(k)) { warned.add(k); log("Livewall:", m); } };

function setupAnim(a, dur, opts) {
  a.setDuration_(dur); a.setRepeatCount_(REP); a.setRemovedOnCompletion_(false);
  if (opts && opts.rev) a.setAutoreverses_(true);
  if (opts && opts.offset) a.setTimeOffset_(opts.offset);
  a.setTimingFunction_(TF((opts && opts.tf) || "easeInEaseOut"));
  if (has(a, "setPreferredFrameRateRange:")) a.setPreferredFrameRateRange_(FPS);
  return a;
}
function basic(kp, from, to, dur, opts) {
  const a = cls("CABasicAnimation").animationWithKeyPath_(kp);
  a.setFromValue_(from); a.setToValue_(to);
  return setupAnim(a, dur, opts);
}
function kf(kp, vals, times, dur, opts) {
  const a = cls("CAKeyframeAnimation").animationWithKeyPath_(kp);
  a.setValues_(vals); a.setKeyTimes_(times);
  a.setCalculationMode_((opts && opts.mode) || "cubic");
  return setupAnim(a, dur, opts);
}
function ptVal(x, y) { return cls("NSValue").valueWithCGPoint_([x, y]); }
function radialLayer(frame, cgColors, locs) {
  const g = cls("CAGradientLayer").layer();
  g.setType_("radial"); g.setFrame_(frame);
  g.setStartPoint_([0.5, 0.5]); g.setEndPoint_([1, 1]);
  g.setColors_(cgColors); g.setLocations_(locs);
  return g;
}

// ---- Style builders ----
function buildAurora(fx, W, H, c, pal) {
  const r = rng(1047), d = 1 / c.speed;
  const horizon = radialLayer([-W * 0.45, H * 0.42, W * 1.9, H * 0.82],
    [cgObj(pal.cols[0], 0.34), cgObj(pal.cols[1], 0.16), cgObj(pal.cols[1], 0)], [0, 0.46, 0.96]);
  horizon.addAnimation_forKey_(basic("opacity", 0.65, 1.0, 15 * d, { rev: true, offset: 3 }), "op");
  fx.addSublayer_(horizon);

  const nStars = Math.min(24, Math.max(8, Math.round(16 * c.amount)));
  for (let i = 0; i < nStars; i++) {
    const sz = 1.6 + r() * 2.2, st = cls("CALayer").layer();
    st.setFrame_([r() * W, r() * H * 0.72, sz, sz]);
    st.setCornerRadius_(sz / 2); st.setBackgroundColor_(cgPtr(pal.head, 0.95));
    if (i < 6) { st.setShadowColor_(cgPtr(pal.head, 1)); st.setShadowOpacity_(0.9); st.setShadowRadius_(3); st.setShadowOffset_([0, 0]); }
    st.addAnimation_forKey_(basic("opacity", 0.25 + r() * 0.25, 1.0, (2.3 + r() * 3.7) * d, { rev: true, offset: r() * 6 }), "tw");
    fx.addSublayer_(st);
  }
  const nVeils = Math.min(10, Math.max(4, Math.round(7 * c.amount)));
  for (let i = 0; i < nVeils; i++) {
    const colRgb = pal.cols[i % pal.cols.length], nextRgb = pal.cols[(i + 1) % pal.cols.length];
    const vw = W * (1.2 + r() * 0.75), vh = H * (0.40 + r() * 0.32);
    const cx = W * (0.12 + r() * 0.76), cy = H * (0.12 + (i / nVeils) * 0.70);
    const veil = radialLayer([cx - vw / 2, cy - vh / 2, vw, vh],
      [cgObj(colRgb, 0.78), cgObj(colRgb, 0.48), cgObj(nextRgb, 0.18), cgObj(nextRgb, 0)], [0, 0.30, 0.62, 0.96]);
    const ang = (r() - 0.5) * 1.05;
    veil.setTransform_([Math.cos(ang), Math.sin(ang), 0, 0, -Math.sin(ang), Math.cos(ang), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    try { veil.setCompositingFilter_("screen"); } catch (_) {}
    const pd = (PRIMES[i % PRIMES.length] * 0.72) * d, dx = (r() - 0.5) * W * 0.56, dy = (r() - 0.5) * H * 0.22;
    veil.addAnimation_forKey_(basic("position", ptVal(cx - dx / 2, cy - dy / 2), ptVal(cx + dx / 2, cy + dy / 2), pd, { rev: true, offset: r() * pd }), "p");
    veil.addAnimation_forKey_(basic("transform.scale.x", 0.84, 1.24, pd + 3, { rev: true, offset: r() * 9 }), "sx");
    veil.addAnimation_forKey_(basic("transform.scale.y", 0.80, 1.28, pd - 1.5, { rev: true, offset: r() * 7 }), "sy");
    veil.addAnimation_forKey_(basic("transform.rotation.z", ang - 0.32, ang + 0.32, pd + 5, { rev: true, offset: r() * 11 }), "rz");
    veil.addAnimation_forKey_(basic("opacity", 0.52, 1.0, pd * 0.68, { rev: true, offset: r() * 8 }), "op");
    fx.addSublayer_(veil);
  }
}

function buildStars(fx, W, H, c, pal) {
  const r = rng(2089), d = 1 / c.speed;
  // Two soft diagonal nebula clouds give depth behind the parallax star planes.
  for (let i = 0; i < 2; i++) {
    const vw = W * 1.55, vh = H * 0.68, cx = W * (i ? 0.68 : 0.30), cy = H * (i ? 0.66 : 0.34);
    const nb = radialLayer([cx - vw / 2, cy - vh / 2, vw, vh],
      [cgObj(pal.cols[i], 0.36), cgObj(pal.cols[i + 1], 0.16), cgObj(pal.cols[i], 0)], [0, 0.42, 0.95]);
    const ang = i ? 0.55 : -0.48;
    nb.setTransform_([Math.cos(ang), Math.sin(ang), 0, 0, -Math.sin(ang), Math.cos(ang), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    nb.addAnimation_forKey_(basic("opacity", 0.65, 1.0, (17 + i * 6) * d, { rev: true, offset: i * 4 }), "op");
    fx.addSublayer_(nb);
  }
  const fixed = 12, budget = LAYER_CAP - fixed;
  const tiers = [
    { n: 20, sz: 1.3, range: 0.9, dur: 44, op: 0.72, glow: false },
    { n: 16, sz: 2.1, range: 1.2, dur: 26, op: 0.92, glow: false },
    { n: 10, sz: 3.1, range: 1.7, dur: 16, op: 1.0,  glow: true },
  ];
  const rawTotal = tiers.reduce((a, t) => a + Math.max(4, Math.round(t.n * c.amount)), 0);
  const fit = rawTotal > budget ? budget / rawTotal : 1;
  for (let ti = 0; ti < tiers.length; ti++) {
    const t = tiers[ti], count = Math.max(4, Math.floor(Math.round(t.n * c.amount) * fit));
    const rep = cls("CAReplicatorLayer").layer();
    rep.setFrame_([0, 0, W, H]); rep.setInstanceCount_(2);
    rep.setInstanceTransform_([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -H, 0, 1]);
    const plane = cls("CALayer").layer(); plane.setFrame_([0, 0, W, H]);
    for (let i = 0; i < count; i++) {
      const sz = t.sz + r() * t.range, st = cls("CALayer").layer();
      st.setFrame_([r() * (W - sz), r() * (H - sz), sz, sz]); st.setCornerRadius_(sz / 2);
      const tint = i % 3 === 0 ? pal.cols[3] : (i % 5 === 0 ? pal.cols[2] : pal.head);
      st.setBackgroundColor_(cgPtr(tint, t.op));
      if (t.glow) { st.setShadowColor_(cgPtr(tint, 1)); st.setShadowOpacity_(0.95); st.setShadowRadius_(5); st.setShadowOffset_([0, 0]); }
      st.addAnimation_forKey_(basic("opacity", 0.35 + r() * 0.25, t.op, (2.1 + r() * 3.5) * d, { rev: true, offset: r() * 6 }), "tw");
      plane.addSublayer_(st);
    }
    plane.addAnimation_forKey_(basic("transform.translation.y", 0, H, t.dur * d, { tf: "linear", offset: ti * 5 }), "dr");
    rep.addSublayer_(plane); fx.addSublayer_(rep);
  }
  for (let i = 0; i < 2; i++) {
    const len = 120 + i * 35, meteor = cls("CAGradientLayer").layer();
    meteor.setBounds_([0, 0, len, 2.6]); meteor.setCornerRadius_(1.3);
    meteor.setStartPoint_([0, 0.5]); meteor.setEndPoint_([1, 0.5]);
    meteor.setColors_([cgObj(pal.head, 0), cgObj(pal.cols[i % 2], 0.65), cgObj(pal.head, 1)]);
    meteor.setShadowColor_(cgPtr(pal.head, 1)); meteor.setShadowOpacity_(0.9); meteor.setShadowRadius_(4); meteor.setShadowOffset_([0, 0]);
    const ang = 0.60 + i * 0.08;
    meteor.setTransform_([Math.cos(ang), Math.sin(ang), 0, 0, -Math.sin(ang), Math.cos(ang), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    meteor.setOpacity_(0);
    const sd = (i ? 7.3 : 5.1) * d, x0 = W * (i ? 0.10 : -0.12), y0 = H * (i ? 0.16 : 0.32);
    meteor.addAnimation_forKey_(kf("position", [ptVal(x0, y0), ptVal(x0 + W * 1.18, y0 + H * 0.50), ptVal(x0 + W * 1.18, y0 + H * 0.50)], [0, 0.18, 1], sd, { mode: "linear", tf: "linear", offset: i * 2.6 }), "mp");
    meteor.addAnimation_forKey_(kf("opacity", [0, 1, 0.95, 0, 0], [0, 0.02, 0.14, 0.19, 1], sd, { mode: "linear", tf: "linear", offset: i * 2.6 }), "mo");
    fx.addSublayer_(meteor);
  }
}

function buildMatrix(fx, W, H, c, pal) {
  const r = rng(3191), d = 1 / c.speed, scale = (device && device.scale) || 3;
  const maxCols = Math.floor((LAYER_CAP - 3) / 3);
  const cols = Math.min(maxCols, Math.max(9, Math.round(17 * c.amount)));
  const colW = W / cols, fontSize = Math.min(18, Math.max(13, colW * 0.72));
  const lineH = fontSize * 1.16, rows = Math.ceil(H / lineH) + 1;
  const font = cls("UIFont").fontWithName_size_("HiraginoSans-W6", fontSize) || cls("UIFont").fontWithName_size_("Menlo-Bold", fontSize);
  const tail = pal.cols[0], mid = pal.cols[1], bright = pal.cols[2], head = pal.head;
  fx.addSublayer_(radialLayer([-W * 0.1, 0, W * 1.2, H], [cgObj(mid, 0.22), cgObj(tail, 0.0)], [0, 0.94]));

  // Two pulse trains inside one 2*H gradient keep every column lively with zero extra layers.
  const pulseColors = [
    cgObj(tail, 0.05), cgObj(tail, 0.35), cgObj(mid, 0.90), cgObj(bright, 1.0), cgObj(head, 1.0), cgObj(head, 0.0),
    cgObj(tail, 0.12), cgObj(tail, 0.42), cgObj(mid, 0.92), cgObj(bright, 1.0), cgObj(head, 1.0), cgObj(head, 0.0),
  ];
  const pulseLocs = [0.0, 0.14, 0.30, 0.42, 0.46, 0.49, 0.50, 0.64, 0.80, 0.92, 0.96, 0.99];
  for (let i = 0; i < cols; i++) {
    let text = "";
    for (let j = 0; j < rows; j++) text += KATA[Math.floor(r() * KATA.length)] + (j + 1 < rows ? "\n" : "");
    const holder = cls("CALayer").layer();
    holder.setFrame_([i * colW, 0, colW, H]); holder.setMasksToBounds_(true);
    holder.setOpacity_(0.68 + r() * 0.32);
    const gH = H * 2.0, grad = cls("CAGradientLayer").layer();
    grad.setFrame_([0, -gH, colW, gH * 1.5]);
    grad.setStartPoint_([0.5, 0]); grad.setEndPoint_([0.5, 1]);
    grad.setColors_(pulseColors); grad.setLocations_(pulseLocs);
    const dur = (5.0 + r() * 4.8) * d;
    grad.addAnimation_forKey_(basic("transform.translation.y", 0, gH * 0.75, dur, { tf: "linear", offset: r() * dur }), "fall");
    const txt = cls("CATextLayer").layer();
    txt.setFrame_([0, 0, colW, H]); txt.setContentsScale_(scale);
    txt.setFont_(font); txt.setFontSize_(fontSize); txt.setAlignmentMode_("center");
    txt.setForegroundColor_(cgPtr([1, 1, 1], 1)); txt.setString_(text);
    holder.addSublayer_(grad); holder.setMask_(txt);
    fx.addSublayer_(holder);
  }
}

function buildLava(fx, W, H, c, pal) {
  const r = rng(4217), d = 1 / c.speed;
  const glow = radialLayer([-W * 0.25, H * 0.62, W * 1.5, H * 0.62],
    [cgObj(pal.cols[0], 0.46), cgObj(pal.cols[1], 0.24), cgObj(pal.cols[2], 0)], [0, 0.44, 0.94]);
  glow.addAnimation_forKey_(basic("opacity", 0.72, 1.0, 11 * d, { rev: true, offset: 2 }), "op");
  fx.addSublayer_(glow);

  // Soft bottom pool and top dome anchor the rising molten blobs.
  const pool = radialLayer([-W * 0.3, H * 0.78, W * 1.6, H * 0.40],
    [cgObj(pal.cols[0], 0.92), cgObj(pal.cols[1], 0.68), cgObj(pal.cols[1], 0)], [0, 0.42, 0.92]);
  pool.addAnimation_forKey_(basic("transform.scale.y", 0.90, 1.22, 9 * d, { rev: true, offset: 1 }), "sy");
  fx.addSublayer_(pool);
  const cap = radialLayer([-W * 0.08, -H * 0.14, W * 1.16, H * 0.36],
    [cgObj(pal.cols[2], 0.80), cgObj(pal.cols[3], 0.44), cgObj(pal.cols[3], 0)], [0, 0.44, 0.94]);
  cap.addAnimation_forKey_(basic("position", ptVal(W * 0.42, H * 0.04), ptVal(W * 0.58, H * 0.04), 13 * d, { rev: true, offset: 3 }), "px");
  fx.addSublayer_(cap);

  const count = Math.min(15, Math.max(5, Math.round(10 * c.amount)));
  for (let i = 0; i < count; i++) {
    // Analogous core-to-rim colors avoid bullseye rings and merge softly.
    const bw = W * (0.48 + r() * 0.40), bh = bw * (1.02 + r() * 0.38);
    const c1 = pal.cols[i % pal.cols.length], c2 = pal.cols[(i + 1) % pal.cols.length];
    const xBase = W * (0.14 + (i / Math.max(1, count - 1)) * 0.72), sway = (r() - 0.5) * W * 0.30;
    const topY = H * (0.12 + r() * 0.36), botY = H * (0.76 + r() * 0.22);
    const blob = radialLayer([0, 0, bw, bh],
      [cgObj(c1, 0.86), cgObj(c1, 0.68), cgObj(c2, 0.28), cgObj(c2, 0)], [0, 0.36, 0.68, 0.96]);
    blob.setPosition_([xBase, botY]);
    const dur = (PRIMES[i % PRIMES.length] + r() * 4) * d, off = r() * dur;
    blob.addAnimation_forKey_(kf("position",
      [ptVal(xBase, botY), ptVal(xBase + sway, (topY + botY) / 2), ptVal(xBase - sway * 0.6, topY), ptVal(xBase + sway * 0.5, (topY + botY) / 2), ptVal(xBase, botY)],
      [0, 0.26, 0.52, 0.78, 1], dur, { offset: off }), "p");
    blob.addAnimation_forKey_(kf("transform.scale.x", [1.14, 0.86, 1.12, 0.88, 1.14], [0, 0.26, 0.52, 0.78, 1], dur, { offset: off }), "sx");
    blob.addAnimation_forKey_(kf("transform.scale.y", [0.86, 1.16, 0.90, 1.14, 0.86], [0, 0.26, 0.52, 0.78, 1], dur, { offset: off }), "sy");
    fx.addSublayer_(blob);
  }
}

// ---- Host lifecycle & visibility ----
let host = null, fx = null, rootVC = null, rootView = null, on = true, homeVisible = true, lockMgr = null;
function isLocked() {
  if (!lockMgr) { const L = cls("SBLockScreenManager"); lockMgr = has(L, "sharedInstance") ? L.sharedInstance() : null; }
  return has(lockMgr, "isUILocked") && !!lockMgr.isUILocked();
}
function findHome() {
  const ws = cls("UIApplication").sharedApplication().windows();
  for (let i = 0; i < ws.length; i++) if (String(ws[i].class()) === "SBHomeScreenWindow") {
    const rvc = ws[i].rootViewController();
    return rvc ? { vc: rvc, view: rvc.view() } : null;
  }
  return null;
}
function syncVisibility() {
  if (!host) return;
  try {
    const iconsHidden = rootVC && has(rootVC, "isIconContentHidden") && !!rootVC.isIconContentHidden();
    host.setHidden_(!on || !homeVisible || iconsHidden || isLocked());
  } catch (e) { warn("vis", String(e)); }
}
function teardown() {
  if (fx) { try { fx.removeFromSuperlayer(); } catch (_) {} fx = null; }
  if (host) { try { host.removeFromSuperview(); } catch (_) {} host = null; }
  if (rootView) {
    try { const subs = rootView.subviews(); for (let i = 0; i < subs.length; i++) if (Number(subs[i].tag()) === TAG) subs[i].removeFromSuperview(); } catch (_) {}
  }
  rootVC = null; rootView = null;
}
function render() {
  if (!on) return teardown();
  try {
    const c = cfg(), pal = buildPalette(c.style, c.palette, c.color);
    if (!rootView || !rootVC) {
      const h = findHome();
      if (!h || !h.view) { warn("no-home", "SBHomeScreenViewController view not found"); return; }
      rootVC = h.vc; rootView = h.view;
    }
    const rv = rootView, b = rv.bounds(), W = Number(b[2]) || device.width, H = Number(b[3]) || device.height;
    if (!host) {
      host = cls("UIView").alloc().initWithFrame_([0, 0, W, H]);
      host.setTag_(TAG); host.setUserInteractionEnabled_(false);
      host.setClipsToBounds_(true); host.setAutoresizingMask_(18);
      host.layer().setAllowsHitTesting_(false);
      rv.insertSubview_atIndex_(host, 0);
      whenGone(host, "setHidden:", 1);
    }
    noImplicit(() => {
      host.setFrame_([0, 0, W, H]);
      host.layer().setOpacity_(1 - c.blend);
      if (fx) fx.removeFromSuperlayer();
      const base = cls("CAGradientLayer").layer();
      base.setFrame_([0, 0, W, H]); base.setStartPoint_([0.5, 0]); base.setEndPoint_([0.5, 1]);
      base.setColors_([cgObj(pal.bg, 1), cgObj(pal.bg2, 1)]);
      const wrap = cls("CALayer").layer(); wrap.setFrame_([0, 0, W, H]);
      wrap.addSublayer_(base);
      const inner = cls("CALayer").layer(); inner.setFrame_([0, 0, W, H]);
      inner.setOpacity_(c.brightness);
      if (c.style === "Aurora") buildAurora(inner, W, H, c, pal);
      else if (c.style === "Stars") buildStars(inner, W, H, c, pal);
      else if (c.style === "Matrix") buildMatrix(inner, W, H, c, pal);
      else buildLava(inner, W, H, c, pal);
      wrap.addSublayer_(inner);
      host.layer().addSublayer_(wrap);
      fx = wrap;
    });
    syncVisibility();
  } catch (e) { warn("render", String(e)); }
}

if (typeof cls === "function") {
  if (cls("SBLockScreenManager") && cls("SBLockScreenManager").instancesRespondToSelector_("_setUILocked:"))
    hook("SBLockScreenManager", "_setUILocked:", (self, orig) => { orig(); if (on) after(0.02, syncVisibility); });
  if (cls("SBHomeScreenViewController") && cls("SBHomeScreenViewController").instancesRespondToSelector_("viewWillAppear:"))
    hook("SBHomeScreenViewController", "viewWillAppear:", (self, orig, a) => { orig(a); homeVisible = true; if (on) syncVisibility(); });
  if (cls("SBHomeScreenViewController") && cls("SBHomeScreenViewController").instancesRespondToSelector_("viewDidDisappear:"))
    hook("SBHomeScreenViewController", "viewDidDisappear:", (self, orig, a) => { orig(a); homeVisible = false; if (on) syncVisibility(); });
  if (cls("SBHomeScreenViewController") && cls("SBHomeScreenViewController").instancesRespondToSelector_("setIconContentHidden:"))
    hook("SBHomeScreenViewController", "setIconContentHidden:", (self, orig, hidden) => { orig(hidden); if (on) syncVisibility(); });
  onPrefs(render);
  onSwitch(v => { on = !!v; if (!on) return teardown(); render(); });
  render();
  log("Livewall ready v" + VERSION);
}
