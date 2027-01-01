// Flurry for jinsb, iOS 27: render-server weather & ambient particles via CAEmitterLayer.
// Styles: Snow (3-depth soft flakes), Rain (slanted streaks), Sakura (fluttering petals),
// Fireflies (drifting blinking glows), Fireworks (nested rocket -> trail/burst -> sparks).
// Note: emitterShape "line" rotates emissionLongitude by -90 deg on iOS 27; use "rectangle" (h=1).
const VERSION = "0.1.0";
const FRONT_LEVEL = 99999900; // below Chroma edge glow (1e8), above SpringBoard UI
const STYLES = ["Snow", "Rain", "Sakura", "Fireflies", "Fireworks"];
const WHERE = ["Front", "Home"];
const TWO_PI = Math.PI * 2, HALF_PI = Math.PI / 2, REPEAT_FOREVER = 1e9;

// Compact grayscale+alpha white sprites so CAEmitterCell.color tints them cleanly.
const SPRITES = {
  flake: "iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAQAAABKfvVzAAABVklEQVR42p2UIW+DUBSFC4G01JE0NQRDsE2aIOrwiApEDbaiGlMzX4/qD6iqqpvqL8DxC3CTdcjl7GMb6dZVDHLMyTnn3nff4z1GGj2B8Y0n3t+opbEcTYEDsx7LfodtYq7m8uQDD+ai2D+L7nFTE2xPoRaKtAIRLERxcczHApMBZgq0VKxEqTYghcUoAY7TlXTDTBBDuibKtFOuPchhGcoKZ0bCuBfYLBtgrLUleFChIyhge5Q1TkDC7goMNuaxdIL5Quyki17BBVagbHGWJKbtGm2BRXXItBn9Cp11VakKlLAzyh4nJuGS/CwYc3wLuuwY4USoUq03UMOuKAechMSc5KgdyGG5iDPJ6Xahb62bGnCDlSgFTkrCI2l87cBnWxuWPjJ5Re9G76CBVShHnA0Jv93FoIKeI/Xe9IBj7f3hel+NAZev9/Ue8IAGPNEBP4F//WY+AIAGyq/7FRVxAAAAAElFTkSuQmCC",
  bokeh: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAQAAADZc7J/AAACLUlEQVR42rWVP4saURTFV12dWTfOin8jrGS1GRZBQWyCiI2dLIiwlZDKQkhpaWGbYhubVPZWfgK7lNv6AfJRTn7vzcgmQQnJTDjNnXvPuf/em5krXV1AAiRDGPsC77w0qZSuQTqEsVM20R8TBOK0MnLk6iaEy1MG75kkv8uN2EGS1Tt5ugvh8ZTF69gkiUsJkjSaodotgryKKquiKqhgFfF4RFwY1zDPJAjkN8pBLem97vVBDTVBA+seT4lIDsYvKd6aN/IsVQrUrCPz1VJbHdDG8vHUiRRgZG2KxM8JzOymukerNT1Ab6unjxpoCAZYPTw+kRoMz3YR7uLUfprpcuSv0fCjuuprpLEmmoIJ1ghPl0gDRgGmiyJ5SmDqOywoT4sPkHpUHetZnzTXAsyxnvEMiTzCqMK8RWF7ONU37ZeY0qfOUE+aIVxqpTVYYS3wPBHpwqjDNGPYHkyClF1fnj03mbRPrZk+I/uijb6CDdYKz4xIH0YTZt6uMmUSmP07XJQiR+XT5Ih2FwhetNVOe7DDesGzIDKC4cMsonDMWQQJXFoqc9ot9j1m4iU1t0gP+gYOWFs8SyJjGC2YZRRukCDYwB33rUF7A3Y+p9qGuge96ghesXZ4VkQmMNowKyjsFt4SVJmtw5qmtLpm8j21j/oOjlh7PGsiUxgdmNX/kOCfR4i8xMjHGPkixXCVI79MkV/nGD4okT9pMXxUY/isx/BjieHXFsPP9a9/7z8AQXyVRdqpuz4AAAAASUVORK5CYII=",
  rain: "iVBORw0KGgoAAAANSUhEUgAAAAQAAABICAQAAAB7YpziAAABVElEQVR42k3RvS9DYRiG8aeqrX5qtdVP1S/aJhKJQSIxSCQMBoPBYDAYLCIWg8ViMUjEYrJYDEwWk4HJJBETg7/ldj1HIs1vuYY355z3Pib7Y8MRQhAjGI6Qwgh5RBBEFEHEEPKjcYx4JBBECkRYGYQ9sghiAsSoChj1mAQRUQURjxqIqBqIejRBxNRBzGMWxJgGGPOYAxHXPOIeCyASWkTClNQSkh7LIFJaQcqU1irSHusgMtpAxjSuTYx7bIHIahtZU047yBl32sWEKa895D32QRR0gIKpqCMUjeseY9JU0glKprJOUfY4A1HROSqmqi5QNSa5Qs1U1zXqpindYMoY6RYN07TuMG2s9YCmqaVHtExtPaFt7PeMjqmrV3RNM3rDjLHoO2ZNPX2iZ+rrC31j4x8MPL4x8DMf6PlzXtD1l96j6Z96iZrf/RAFX3UN6f+//Atvr1rmS/rxgQAAAABJRU5ErkJggg==",
  petal: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAQAAADZc7J/AAACE0lEQVR42u2Vv4vTYBjHi4IouDi5iB0cBHcXhxvuBlcnwdnB2clF3ITbBEVEDkH/CBUX5RA8PfG4H9oz6Y/8apomMU2apslVkK/f901THZpri7iIfHghLf1+nud9kr6poPJnVP4L/qpgdHT05AD59febCwuyavYqQyoFGQ4wWlpIkF5Mt1MMkVAwWB1SlH3Ijs8tSFYSLWF4gD4irgGEIr03pyC+HLdjhmJGQ/S4hEIIh1fmEERL/WYfOSEC+FwRhJBsDk7OEITnw40QBQE8uFT05EYE8Z0ZguBZwFhPIqp34VARSF0kcKILhwj8G9/wC59Rm3TlNnIpRaulAu+099qDwJe46MAiHX4jhEGOElRLBN1rXVZzJzhoQ4fBHtyJ1Beq6yUC566DArF3m+EmNGocKfQKHpYI7DWx484Ym823UKfC5CehzKHquXtkqsB61MbvGGhAocKYaMf9rTunpgrMWyYElsRkfQU1qJyDRZ09hqIXnRNTBfolIzFQoLN+DZ/xlVMopOPeHpQ+B9qaxp/rElF/D7vY5xTEvTALflhXSwXNaktvIUfU3yY1XhVS2dvTQx/lxnKDFZsMqWx/i3zhGIVQy1nXzs34N9ZX6oyobH0HH/GJGhW5lLxsnZ3jPFDOKIHCylt4T8WevJV1Shq3FzjS9h/vMvwOm3KMCtT76rGFT+UN5S172HlTW/7H30w/AbGHIaPemekIAAAAAElFTkSuQmCC",
  glow: "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAQAAADZc7J/AAABiklEQVR42q2VPW7CQBCFIeCAHAxWsCUkC4QoUBrLUjpKNxwgJaVbDsBBOAMn8k24wMvnH2D5SYLi9WtmZ+a92Rnbuy21muGvhDb4l0D7AZ4WqNJfSnRAZf0g8ohcEbvAqVHYnbPMLwIVvVNSX9VTv0aPlVOL3Eg8ojsl1dVAnobAw3JLGede4pZe1C7Inny9K1AIAiwfTyFS7ONKwhSoqvf1ppHGmijSTHMww5rgGRHpn3dxI2DSfapGWuhDsRIQYy3whETuJEyBLl261Ak11RLiSqnWIMVK8EyJjMjo1W0YAkVPVX2PrUYkf0L7UqYtyLBSPEsiYzKqPdRzMOu/ou7T7YJ6qTbaaa8D2GNt8CREJmS4ZJ73cN3AgHlHdLyi5g5qriPIsXZ4VkQiMgZmExeBqoGAmcdUy6ib6/TkrDK8MdGgbsIQuExgyJjmbHVN5wdqn54jqy3ehGhIljEFKwKNW7A0xIavseGH1PhTtvAzNf6dLRwojY80C4eqhWPdwsVi5Wqzcrk+jW+jdlVZJLVMiQAAAABJRU5ErkJggg==",
  spark: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAQAAAC1+jfqAAAAfklEQVR42pWRUQ7AEBBEEYmIROICfp3FRdzH0ZxoOm0qfLSl3s/YnbUsAfHNvJETDwYJBX2jhmWkNQwcPHFUultG2iIgIpFIZbulH24YTMgoJFMFRq5Gvd6xLqOikUoVGdGzwbOqMHmuRpUY+WdYtFhccvnMjUFtjHrjs144AHzfFlQ8qBXhAAAAAElFTkSuQmCC",
};

const clamp = (v, lo, hi, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb; };
const has = (o, s) => !!o && !!o.respondsToSelector_(s);
const ask = (o, s) => has(o, s) ? o[s]() : null;
const classHas = (n, s) => { const c = cls(n); return !!c && !!c.instancesRespondToSelector_(s); };
const warned = new Set();
const warnOnce = (k, m) => { if (!warned.has(k)) { warned.add(k); log("Flurry:", m); } };

function parseHex(text) {
  let s = String(text || "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
  const n = parseInt(s, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const cfg = () => {
  const st = String(pref("style") || "Snow"), wh = String(pref("where") || "Front");
  return {
    style: STYLES.indexOf(st) >= 0 ? st : "Snow",
    where: WHERE.indexOf(wh) >= 0 ? wh : "Front",
    amount: clamp(pref("amount"), 10, 200, 100) / 100,
    size: clamp(pref("size"), 50, 200, 100) / 100,
    speed: clamp(pref("speed"), 30, 200, 100) / 100,
    wind: clamp(pref("wind"), -100, 100, 15) / 100,
    opacity: clamp(pref("opacity"), 20, 100, 85) / 100,
    color: parseHex(pref("color")),
    lock: pref("lock") !== false,
    apps: !!pref("apps"),
  };
};

// Keep UIImage / UIColor alive so CGImage and CGColor pointers remain valid across calls.
const spriteCache = new Map(), colorCache = new Map();
function spriteCG(name) {
  let e = spriteCache.get(name);
  if (e) return e.cg;
  const data = SPRITES[name] ? cls("NSData").alloc().initWithBase64EncodedString_options_(SPRITES[name], 0) : null;
  const ui = data ? cls("UIImage").imageWithData_scale_(data, 2) : null;
  if (!ui) { warnOnce("sprite-" + name, "failed to decode sprite " + name); return null; }
  return (spriteCache.set(name, e = { ui, cg: ui.performSelector_("CGImage") }), e.cg);
}
function colorPtr(rgb, a) {
  const alpha = a == null ? 1 : a, key = `${rgb[0].toFixed(3)},${rgb[1].toFixed(3)},${rgb[2].toFixed(3)},${alpha.toFixed(2)}`;
  let e = colorCache.get(key);
  if (!e) {
    if (colorCache.size >= 64) colorCache.delete(colorCache.keys().next().value);
    const ui = cls("UIColor").colorWithRed_green_blue_alpha_(rgb[0], rgb[1], rgb[2], alpha);
    colorCache.set(key, e = { ui, ptr: ui.CGColor() });
  }
  return e.ptr;
}
function cell(name, sprite, o) {
  const c = cls("CAEmitterCell").emitterCell();
  c.setName_(name);
  if (sprite) c.setContents_(spriteCG(sprite));
  const map = { birthRate: "setBirthRate_", lifetime: "setLifetime_", lifetimeRange: "setLifetimeRange_",
    velocity: "setVelocity_", velocityRange: "setVelocityRange_", xAcc: "setXAcceleration_", yAcc: "setYAcceleration_",
    lon: "setEmissionLongitude_", range: "setEmissionRange_", scale: "setScale_", scaleRange: "setScaleRange_",
    scaleSpeed: "setScaleSpeed_", spin: "setSpin_", spinRange: "setSpinRange_", alphaSpeed: "setAlphaSpeed_",
    alphaRange: "setAlphaRange_", redRange: "setRedRange_", greenRange: "setGreenRange_", blueRange: "setBlueRange_",
    beginTime: "setBeginTime_", duration: "setDuration_", cells: "setEmitterCells_" };
  for (const k in map) if (o[k] != null) c[map[k]](o[k]);
  if (o.color) c.setColor_(colorPtr(o.color, o.alpha));
  return c;
}
function sway(keyPath, base, amp, period) {
  const a = cls("CABasicAnimation").animationWithKeyPath_(keyPath);
  a.setFromValue_(base - amp); a.setToValue_(base + amp);
  a.setDuration_(period); a.setAutoreverses_(true); a.setRepeatCount_(REPEAT_FOREVER);
  a.setRemovedOnCompletion_(false);
  const tf = cls("CAMediaTimingFunction");
  if (tf) a.setTimingFunction_(tf.functionWithName_("easeInEaseOut"));
  return a;
}
function noImplicit(fn) {
  const CAT = cls("CATransaction"); CAT.begin(); CAT.setDisableActions_(true);
  try { fn(); } finally { CAT.commit(); }
}

function buildStyle(c, W, H) {
  const em = cls("CAEmitterLayer").layer(), { amount: A, size: S, speed: V, wind: wd, color: custom } = c;
  em.setFrame_([0, 0, W, H]); em.setOpacity_(c.opacity);
  em.setEmitterShape_("rectangle"); em.setEmitterMode_("surface"); em.setRenderMode_("unordered");
  const anims = []; let offset = 0;

  if (c.style === "Snow") {
    const col = custom || [0.96, 0.98, 1.0];
    em.setEmitterPosition_([W / 2 - wd * 110, -28]); em.setEmitterSize_([W + 260, 1]);
    // Faint cool shadow keeps white flakes legible over bright wallpapers/widgets.
    em.setShadowColor_(colorPtr([0.08, 0.14, 0.25], 1)); em.setShadowOpacity_(0.22);
    em.setShadowRadius_(2.0); em.setShadowOffset_([0, 1]);
    const far = cell("far", "flake", { birthRate: 6.4 * A, lifetime: 22 / V, lifetimeRange: 4 / V,
      velocity: 44 * V, velocityRange: 10 * V, xAcc: wd * 24, yAcc: 3 * V, lon: HALF_PI, range: 0.30,
      scale: 0.30 * S, scaleRange: 0.10 * S, color: col, alpha: 0.56, alphaRange: 0.18, spinRange: 0.6 });
    const mid = cell("mid", "flake", { birthRate: 4.6 * A, lifetime: 14 / V, lifetimeRange: 2.5 / V,
      velocity: 68 * V, velocityRange: 14 * V, xAcc: wd * 38, yAcc: 5 * V, lon: HALF_PI, range: 0.26,
      scale: 0.54 * S, scaleRange: 0.16 * S, color: col, alpha: 0.86, alphaRange: 0.14, spinRange: 1.0 });
    const near = cell("near", "bokeh", { birthRate: 1.4 * A, lifetime: 10 / V, lifetimeRange: 1.5 / V,
      velocity: 96 * V, velocityRange: 20 * V, xAcc: wd * 56, yAcc: 8 * V, lon: HALF_PI, range: 0.20,
      scale: 0.95 * S, scaleRange: 0.26 * S, color: col, alpha: 0.62, alphaRange: 0.16 });
    em.setEmitterCells_([far, mid, near]);
    anims.push(["swF", sway("emitterCells.far.xAcceleration", wd * 24, 12, 4.7)],
               ["swM", sway("emitterCells.mid.xAcceleration", wd * 38, 18, 3.6)],
               ["swN", sway("emitterCells.near.xAcceleration", wd * 56, 24, 2.9)]);
    offset = 24 / V;
  } else if (c.style === "Rain") {
    const col = custom || [0.86, 0.93, 1.0], slant = Math.atan2(wd * 240, 620);
    const span = W * Math.abs(Math.cos(slant)) + H * Math.abs(Math.sin(slant)) + 140;
    const dropH = W * Math.abs(Math.sin(slant)) + H * Math.abs(Math.cos(slant));
    // Rotate layer so streaks align with velocity while emitting straight along +y.
    em.setBounds_([0, 0, span, dropH + 120]); em.setPosition_([W / 2, H / 2]);
    em.setAffineTransform_([Math.cos(-slant), Math.sin(-slant), -Math.sin(-slant), Math.cos(-slant), 0, 0]);
    em.setEmitterPosition_([span / 2, -24]); em.setEmitterSize_([span + 40, 1]);
    const back = cell("back", "rain", { birthRate: 92 * A, lifetime: 1.15 / V, lifetimeRange: 0.2 / V,
      velocity: 800 * V, velocityRange: 140 * V, yAcc: 160 * V, lon: HALF_PI, range: 0.012,
      scale: 0.85 * S, scaleRange: 0.22 * S, color: col, alpha: 0.34, alphaRange: 0.12 });
    const front = cell("front", "rain", { birthRate: 56 * A, lifetime: 0.9 / V, lifetimeRange: 0.15 / V,
      velocity: 1060 * V, velocityRange: 160 * V, yAcc: 200 * V, lon: HALF_PI, range: 0.012,
      scale: 1.25 * S, scaleRange: 0.26 * S, color: col, alpha: 0.56, alphaRange: 0.14 });
    em.setEmitterCells_([back, front]);
    offset = 2.5 / V;
  } else if (c.style === "Sakura") {
    const colA = custom || [1.0, 0.72, 0.80], colB = custom || [1.0, 0.58, 0.69];
    em.setEmitterPosition_([W / 2 - wd * 130, -30]); em.setEmitterSize_([W + 280, 1]);
    const back = cell("back", "petal", { birthRate: 5.5 * A, lifetime: 17 / V, lifetimeRange: 3 / V,
      velocity: 58 * V, velocityRange: 16 * V, xAcc: wd * 34, yAcc: 4 * V, lon: HALF_PI, range: 0.40,
      scale: 0.56 * S, scaleRange: 0.18 * S, spin: 0.9, spinRange: 2.6, color: colA, alpha: 0.80, alphaRange: 0.14,
      redRange: custom ? 0 : 0.06, greenRange: custom ? 0 : 0.16, blueRange: custom ? 0 : 0.12 });
    const front = cell("front", "petal", { birthRate: 4.0 * A, lifetime: 12.5 / V, lifetimeRange: 2 / V,
      velocity: 84 * V, velocityRange: 20 * V, xAcc: wd * 52, yAcc: 6 * V, lon: HALF_PI, range: 0.36,
      scale: 0.94 * S, scaleRange: 0.24 * S, spin: -1.3, spinRange: 3.4, color: colB, alpha: 0.92, alphaRange: 0.08,
      redRange: custom ? 0 : 0.05, greenRange: custom ? 0 : 0.14, blueRange: custom ? 0 : 0.10 });
    em.setEmitterCells_([back, front]);
    anims.push(["guB", sway("emitterCells.back.xAcceleration", wd * 34, 20, 3.8)],
               ["guF", sway("emitterCells.front.xAcceleration", wd * 52, 30, 2.7)]);
    offset = 20 / V;
  } else if (c.style === "Fireflies") {
    em.setEmitterPosition_([W / 2, H / 2]); em.setEmitterSize_([W * 0.94, H * 0.9]);
    em.setRenderMode_("additive");
    const flash = cell("flash", "glow", { birthRate: 0.62, lifetime: 1.35, lifetimeRange: 0.35,
      velocity: 0, scale: 1.35, scaleSpeed: -0.25, color: [1, 1, 1], alpha: 1.0, alphaSpeed: -0.74 });
    const bugs = cell("bugs", "glow", { birthRate: 4.4 * A, lifetime: 9.5 / V, lifetimeRange: 3 / V,
      velocity: 18 * V, velocityRange: 12 * V, xAcc: wd * 10, yAcc: -2, lon: 0, range: TWO_PI,
      scale: 0.80 * S, scaleRange: 0.28 * S, color: custom || [1.0, 0.92, 0.36], alpha: 0.38, alphaRange: 0.18,
      redRange: custom ? 0 : 0.16, greenRange: custom ? 0 : 0.24, blueRange: custom ? 0 : 0.08, cells: [flash] });
    em.setEmitterCells_([bugs]);
    anims.push(["dr", sway("emitterCells.bugs.xAcceleration", wd * 10, 10, 4.2)]);
    offset = 12 / V;
  } else { // Fireworks: nested rocket -> trail + apex burst -> sparks (no timers)
    em.setEmitterPosition_([W / 2, H * 0.94]); em.setEmitterSize_([W * 0.66, 1]);
    em.setRenderMode_("unordered");
    em.setShadowColor_(colorPtr([0.05, 0.04, 0.10], 1)); em.setShadowOpacity_(0.35);
    em.setShadowRadius_(2.5); em.setShadowOffset_([0, 0]);
    const sV = Math.sqrt(V), rLife = 1.48 / sV;
    const trail = cell("trail", "spark", { birthRate: 40, lifetime: 0.50, lifetimeRange: 0.12,
      velocity: 20, velocityRange: 12, lon: HALF_PI, range: 0.25, scale: 0.46 * S, scaleSpeed: -0.75 * S,
      alpha: 0.82, alphaSpeed: -1.65, color: custom ? [1, 1, 1] : [1.0, 0.90, 0.60] });
    const sparks = cell("sparks", "spark", { birthRate: 2100, duration: 0.04, lifetime: 1.85, lifetimeRange: 0.38,
      velocity: 160 * sV, velocityRange: 50 * sV, xAcc: wd * 32, yAcc: 115, lon: 0, range: TWO_PI,
      scale: 1.12 * S, scaleRange: 0.34 * S, scaleSpeed: -0.32 * S, color: [1, 1, 1], alpha: 1.0, alphaSpeed: -0.54 });
    const burst = cell("burst", null, { birthRate: 1, beginTime: rLife - 0.06, duration: 0.05,
      lifetime: 2.0, velocity: 0, cells: [sparks] });
    const rocket = cell("rocket", "spark", { birthRate: 1.05 * A, lifetime: rLife, lifetimeRange: 0.18 / sV,
      velocity: 480 * sV, velocityRange: 90 * sV, xAcc: wd * 16, yAcc: 165 * sV, lon: -HALF_PI, range: 0.14,
      scale: 0.64 * S, color: custom || [1.0, 0.84, 0.78], alpha: 1.0,
      redRange: custom ? 0 : 0.70, greenRange: custom ? 0 : 0.90, blueRange: custom ? 0 : 0.95,
      cells: [trail, burst] });
    em.setEmitterCells_([rocket]);
    offset = 5.5;
  }
  return { em, anims, offset };
}

// ---- Window & visibility management ----
let on = true, state = null, lockMgr = null, backlight = null;

function findScene() {
  const app = cls("UIApplication").sharedApplication();
  if (has(app, "windowSceneManager")) {
    const s = ask(app.windowSceneManager(), "embeddedDisplayWindowScene");
    if (s) return s;
  }
  const scenes = app.connectedScenes(); let best = null, score = -1;
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i]; if (!s.isKindOfClass_(cls("UIWindowScene"))) continue;
    const sc = (Number(s.activationState()) === 0 ? 1 : 0) + (String(s.session().role()) === "UIWindowSceneSessionRoleApplication" ? 2 : 0);
    if (sc > score) { score = sc; best = s; }
  }
  return best;
}
function targetLevel(where, scene) {
  if (where !== "Home") return FRONT_LEVEL;
  const ctx = scene ? ask(ask(scene, "delegate"), "_sbWindowSceneContext") : null;
  const wp = ctx && ask(ctx, "wallpaperController");
  const wpLvl = wp && has(wp, "windowLevel") ? Number(wp.windowLevel()) : null;
  let hsLvl = null;
  const wins = cls("UIApplication").sharedApplication().windows();
  for (let i = 0; i < wins.length; i++) {
    if (String(wins[i].class()) === "SBHomeScreenWindow") { hsLvl = Number(wins[i].windowLevel()); break; }
  }
  if (wpLvl != null && hsLvl != null && hsLvl > wpLvl) return (wpLvl + hsLvl) / 2;
  if (hsLvl != null) return hsLvl - 1;
  warnOnce("home-level", "cannot find wallpaper/home window levels; using front");
  return FRONT_LEVEL;
}
function isLocked() {
  if (!lockMgr) { const c = cls("SBLockScreenManager"); lockMgr = has(c, "sharedInstance") ? c.sharedInstance() : null; }
  return has(lockMgr, "isUILocked") && !!lockMgr.isUILocked();
}
function isScreenOn() {
  if (!backlight) { const c = cls("SBBacklightController"); backlight = has(c, "sharedInstanceForMainDisplayIfExists") ? c.sharedInstanceForMainDisplayIfExists() : null; }
  return !has(backlight, "screenIsOn") || !!backlight.screenIsOn();
}
function isInApp() {
  const app = cls("UIApplication").sharedApplication();
  if (has(app, "_accessibilityFrontMostApplication") && app._accessibilityFrontMostApplication()) return true;
  if (state && state.scene) {
    const swc = ask(ask(ask(state.scene, "delegate"), "_sbWindowSceneContext"), "switcherController");
    if (swc && has(swc, "unlockedEnvironmentMode") && Number(swc.unlockedEnvironmentMode()) === 3) return true;
  }
  return false;
}
function shouldShow(c) {
  if (!on || !isScreenOn()) return false;
  if (!c.lock && isLocked()) return false;
  if (c.where === "Home") return true; // apps cover the home window naturally
  return c.apps || isLocked() || !isInApp();
}
function ensureWindow() {
  if (state) return state;
  const scene = findScene();
  if (!scene) { warnOnce("no-scene", "no window scene"); return null; }
  const b = scene.screen().bounds(), W = Number(b[2]), H = Number(b[3]), Pass = cls("SBFTouchPassThroughWindow");
  const win = Pass && classHas("SBFTouchPassThroughWindow", "initWithWindowScene:role:debugName:")
    ? Pass.alloc().initWithWindowScene_role_debugName_(scene, null, "Flurry")
    : cls("UIWindow").alloc().initWithWindowScene_(scene);
  win.setFrame_([0, 0, W, H]); win.setWindowLevel_(FRONT_LEVEL);
  win.setBackgroundColor_(cls("UIColor").clearColor()); win.setUserInteractionEnabled_(false);
  win.setClipsToBounds_(true); win.layer().setAllowsHitTesting_(false);
  const vc = cls("UIViewController").alloc().init();
  vc.view().setBackgroundColor_(cls("UIColor").clearColor()); vc.view().setUserInteractionEnabled_(false);
  win.setRootViewController_(vc); whenGone(win, "setHidden:", 1);
  return (state = { win, vc, scene, W, H, em: null, anims: [], key: "" });
}
function clearEmitter() {
  if (!state || !state.em) return;
  try {
    state.em.setBirthRate_(0);
    for (let i = 0; i < state.anims.length; i++) state.em.removeAnimationForKey_(state.anims[i][0]);
    state.em.removeFromSuperlayer();
  } catch (_) {}
  state.em = null; state.anims = []; state.key = "";
}
function destroyAll() {
  if (!state) return;
  clearEmitter();
  try { state.win.setHidden_(true); state.win.setRootViewController_(null); } catch (_) {}
  state = null;
}
function applyAll() {
  try {
    if (!on) { destroyAll(); return; }
    const c = cfg();
    if (!shouldShow(c)) { if (state) { clearEmitter(); state.win.setHidden_(true); } return; }
    const s = ensureWindow(); if (!s) return;
    const key = [c.style, c.where, c.amount, c.size, c.speed, c.wind, c.opacity, c.color ? c.color.join(",") : ""].join("|");
    if (s.em && s.key === key) { s.win.setHidden_(false); return; }
    noImplicit(() => {
      clearEmitter();
      s.win.setWindowLevel_(targetLevel(c.where, s.scene));
      s.win.setHidden_(false);
      const { em, anims, offset } = buildStyle(c, s.W, s.H);
      s.em = em; s.anims = anims; s.key = key;
      s.vc.view().layer().addSublayer_(em);
      // Pre-fill screen immediately by shifting emitter clock into the past.
      if (offset > 0) em.setTimeOffset_(offset);
      for (let i = 0; i < anims.length; i++) em.addAnimation_forKey_(anims[i][1], anims[i][0]);
    });
  } catch (e) { warnOnce("apply", String(e)); }
}
let refreshQueued = false;
const queueRefresh = () => { if (!refreshQueued) { refreshQueued = true; after(0.08, () => { refreshQueued = false; applyAll(); }); } };

if (typeof cls === "function") {
  if (classHas("SBLockScreenManager", "_setUILocked:"))
    hook("SBLockScreenManager", "_setUILocked:", (self, orig) => { orig(); if (on) queueRefresh(); });
  if (classHas("SBSwitcherController", "layoutStateTransitionCoordinator:transitionDidBeginWithTransitionContext:"))
    hook("SBSwitcherController", "layoutStateTransitionCoordinator:transitionDidBeginWithTransitionContext:", (self, orig, coord, ctx) => { orig(coord, ctx); if (on) queueRefresh(); });
  if (classHas("SBSwitcherController", "layoutStateTransitionCoordinator:transitionDidEndWithTransitionContext:"))
    hook("SBSwitcherController", "layoutStateTransitionCoordinator:transitionDidEndWithTransitionContext:", (self, orig, coord, ctx) => { orig(coord, ctx); if (on) queueRefresh(); });
  if (classHas("SpringBoard", "frontDisplayDidChange:"))
    hook("SpringBoard", "frontDisplayDidChange:", (self, orig, disp) => { orig(disp); if (on) queueRefresh(); });
  if (classHas("SBBacklightController", "_notifyObserversDidTransitionToBacklightState:source:"))
    hook("SBBacklightController", "_notifyObserversDidTransitionToBacklightState:source:", (self, orig, st, src) => { orig(st, src); if (on) queueRefresh(); });
  onPrefs(applyAll);
  onSwitch(v => { on = !!v; if (!on) destroyAll(); else applyAll(); });
  applyAll();
  log("Flurry ready v" + VERSION);
}
