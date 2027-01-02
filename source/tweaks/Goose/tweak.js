// Goose for jinsb, iOS 27: small, flat, outline-free 360-degree cartoon geese above Home Screen and apps.
// In apps (default mode), geese walk off random screen edges after appsecs, peek occasionally, and walk back in on Home.
// The overlay window stays portrait-fixed via SBSystemApertureCaptureVisibilityShimViewController and rotates
// a single container CALayer to match activeInterfaceOrientation in landscape.
// Power-friendly design: every animation (including explicit turn transitions) carries preferredFrameRateRange,
// no repeating timers or kept finished animations, shared active/rest cycles idle at 0%, and hooks stop work
// when the display is off/dimmed, locked (unless enabled), hidden or gone in apps, or in Low Power Mode.
// Passive tap recognition on SBHomeScreenWindow and page-scroll callbacks on SBRootFolderController drive reactions & pranks.
const VERSION = "0.3.0", BOX = 42, MAX_MUD = 32, MAX_NOTES = 4, MAX_CRUMBS = 3, COLOR_MAX = 64;
const TOP_SAFE = 62, BOTTOM_SAFE = 26, EDGE_X = 18, NOTE_W = 92, NOTE_H = 44;
const TURN_DUR = 0.22, REST_FADE_DUR = 0.35, EXIT_STAGGER = 0.8, MAX_WALK_DUR = 5.0;
const EDGE_OUT_X = 28, EDGE_OUT_TOP = 28, EDGE_OUT_BOT = 38;
const LINGER_SEC = 2.0, DOUBLE_TAP_WINDOW = 0.35, CRUMB_FADE_SEC = 6.0, BADGE_CARRY_SEC = 3.5;
const STARTLE_RADIUS = 34, BADGE_CHASE_RADIUS = 60, STARTLE_WINDOW_MS = 6000, STARTLE_CROSS_COUNT = 3;
const TARGET_CLS = "SBSystemApertureTestRecipe", TARGET_SEL = "handleVolumeDecrease";
const HOME_BLOCK_RE = /SBIconView|SBDock|SBFloatingDock|SBFolderScrollAccessory|SBFolderView|SBIconListPageControl|SBIconPageIndicator|UIPageControl|SBHSearch|SBSearch|SPUI|UISearch|SBHWidget|CHUISWidget|SBWidget|UIControl|UIButton|UICollectionViewCell|UITableViewCell|MTMaterial/;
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
const BADGE_RED = [1, 0.231, 0.188];
const CRUMB_TAN = [0.80, 0.62, 0.36];
const CRUMB_DARK = [0.62, 0.44, 0.22];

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
  react: pref("react") !== false,
  crumb: pref("crumb") !== false,
  peck: pref("peck") !== false,
  badge: pref("badge") !== false,
  mischief: Math.round(prefNum("mischief", 0, 10, 6)),
  peek: pref("peek") !== false,
  peeksecs: prefNum("peeksecs", 10, 180, 40),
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

// Pure reaction, mischief, hit-test, gap-spot & peek helpers (exercised by test/goose.js).
const inRect = (pt, r, pad = 0) => !!r && pt[0] >= r[0] - pad && pt[0] <= r[0] + r[2] + pad && pt[1] >= r[1] - pad && pt[1] <= r[1] + r[3] + pad;
function mischiefAvgPause(level) {
  const m = clamp(Math.round(Number(level) || 0), 0, 10);
  if (m <= 0) return 0;
  // Smooth log curve hitting 45 s at 1, 10 s at 6, and 4 s at 10.
  if (m <= 6) return 45 * Math.pow(10 / 45, (m - 1) / 5);
  return 10 * Math.pow(4 / 10, (m - 6) / 4);
}
function mischiefPause(level, r = Math.random) {
  const avg = mischiefAvgPause(level);
  return avg <= 0 ? 0 : avg * (0.5 + clamp(r(), 0, 1) * 1.1);
}
function peekPause(peeksecs, first, r = Math.random) {
  const avg = clamp(Number(peeksecs) || 40, 10, 180);
  const d = avg * (0.5 + clamp(r(), 0, 1) * 1.2);
  return first ? Math.max(10, d) : d;
}
function choosePrank(opts, r = Math.random) {
  const pool = [];
  if (opts && opts.peck && opts.canPeck) pool.push("peck");
  if (opts && opts.badge && opts.canBadge) pool.push("badge");
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(clamp(r(), 0, 0.999999) * pool.length))];
}
function pickPrankIcon(items, opts, r = Math.random) {
  if (!Array.isArray(items) || !items.length) return null;
  const forBadge = !!(opts && opts.forBadge);
  const lastKey = opts && opts.lastKey;
  const lastUsedBid = opts && opts.lastUsedBid;
  let pool = items.filter(it => it && it.frame && (!it.isWidget || false) && (!forBadge || (it.badgeText && String(it.badgeText).length > 0)));
  if (!pool.length) return null;
  if (!forBadge && lastUsedBid) {
    const preferred = pool.filter(it => it.bundleId === lastUsedBid);
    if (preferred.length && (preferred.some(it => it.key !== lastKey) || pool.length === 1)) {
      const fresh = preferred.filter(it => it.key !== lastKey);
      const src = fresh.length ? fresh : preferred;
      return src[Math.min(src.length - 1, Math.floor(clamp(r(), 0, 0.999999) * src.length))];
    }
  }
  const fresh = pool.filter(it => it.key !== lastKey);
  if (fresh.length) pool = fresh;
  return pool[Math.min(pool.length - 1, Math.floor(clamp(r(), 0, 0.999999) * pool.length))];
}
function hitTestGoose(pt, positions, scale = 1, radius = STARTLE_RADIUS) {
  if (!pt || !Array.isArray(positions)) return null;
  const maxD = radius * Math.max(0.8, Number(scale) || 1);
  let best = null;
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    if (!p) continue;
    const d = Math.hypot(pt[0] - p[0], pt[1] - p[1]);
    if (d <= maxD && (!best || d < best.dist)) best = { index: i, dist: d };
  }
  return best;
}
function isBadgeChaseTap(pt, goosePos, isEmpty, chaseRadius = BADGE_CHASE_RADIUS, gooseRadius = STARTLE_RADIUS, scale = 1) {
  if (!pt || !goosePos) return false;
  const d = Math.hypot(pt[0] - goosePos[0], pt[1] - goosePos[1]);
  if (d <= gooseRadius * Math.max(0.8, Number(scale) || 1)) return true;
  return !!isEmpty && d <= chaseRadius;
}
function recordStartle(timestamps, nowMs, windowMs = STARTLE_WINDOW_MS, threshold = STARTLE_CROSS_COUNT) {
  const kept = (Array.isArray(timestamps) ? timestamps : []).filter(t => nowMs - t <= windowMs);
  kept.push(nowMs);
  return { timestamps: kept, cross: kept.length >= threshold };
}
function skidOffset(dir, r = Math.random) {
  const sign = dir < 0 ? -1 : 1;
  return sign * (30 + clamp(r(), 0, 1) * 20);
}
function nearestIndices(positions, target, limit = 2) {
  const ranked = [];
  for (let i = 0; i < positions.length; i++) {
    if (!positions[i]) continue;
    ranked.push({ index: i, dist: Math.hypot(target[0] - positions[i][0], target[1] - positions[i][1]) });
  }
  ranked.sort((a, b) => a.dist - b.dist);
  return ranked.slice(0, limit).map(x => x.index);
}
function findGapSpots(frames, sw, sh, scale = 1) {
  const padX = EDGE_X * Math.max(0.8, scale), minY = TOP_SAFE + 26 * scale, maxY = Math.max(minY + 20, sh - BOTTOM_SAFE);
  const cands = [];
  const valid = (Array.isArray(frames) ? frames : []).filter(r => Array.isArray(r) && r[2] > 20 && r[3] > 20);
  const pad = 4 * Math.max(0.8, scale);
  const add = (x, y) => {
    const p = clampOnScreen([x, y], scale, sw, sh);
    if (p[1] < minY || p[1] > maxY || p[0] < padX || p[0] > sw - padX) return;
    for (const r of valid) if (inRect(p, r, pad)) return;
    for (const q of cands) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 24) return;
    cands.push(p);
  };
  for (let i = 0; i < valid.length; i++) {
    const a = valid[i];
    // Widget/icon edges.
    add(a[0] - 14, a[1] + a[3] / 2);
    add(a[0] + a[2] + 14, a[1] + a[3] / 2);
    add(a[0] + a[2] / 2, a[1] - 12);
    add(a[0] + a[2] / 2, a[1] + a[3] + 14);
    for (let j = i + 1; j < valid.length; j++) {
      const b = valid[j];
      const sameRow = Math.abs((a[1] + a[3] / 2) - (b[1] + b[3] / 2)) < 48;
      if (sameRow) {
        const left = a[0] < b[0] ? a : b, right = a[0] < b[0] ? b : a;
        const gap = right[0] - (left[0] + left[2]);
        if (gap >= 14 && gap <= 120) add(left[0] + left[2] + gap / 2, (left[1] + right[1] + left[3] / 2 + right[3] / 2) / 2);
      }
      const sameCol = Math.abs((a[0] + a[2] / 2) - (b[0] + b[2] / 2)) < 48;
      if (sameCol) {
        const top = a[1] < b[1] ? a : b, bot = a[1] < b[1] ? b : a;
        const gap = bot[1] - (top[1] + top[3]);
        if (gap >= 14 && gap <= 140) add((top[0] + bot[0] + top[2] / 2 + bot[2] / 2) / 2, top[1] + top[3] + gap / 2);
      }
    }
  }
  // Empty wallpaper fallback grid below icons.
  for (let gx = 0.2; gx <= 0.85; gx += 0.3) {
    for (let gy = 0.55; gy <= 0.82; gy += 0.13) add(sw * gx, sh * gy);
  }
  return cands;
}
function pickRestSpot(from, frames, sw, sh, scale, r = Math.random) {
  const spots = findGapSpots(frames, sw, sh, scale);
  const far = spots.filter(p => Math.hypot(p[0] - from[0], p[1] - from[1]) >= 55);
  const pool = far.length ? far : spots;
  if (!pool.length) return pickTarget(from, sw, sh, scale, r);
  return pool[Math.min(pool.length - 1, Math.floor(clamp(r(), 0, 0.999999) * pool.length))];
}
function isCornerSafeForPeek(x, edge, sw) {
  if (edge !== "top" && edge !== "bottom") return true;
  // Keep status bar / Dynamic Island / home bar middle 56% clear.
  return x <= sw * 0.22 || x >= sw * 0.78;
}
function pickPeekSpot(sw, sh, scale, prevEdge, prevPos, r = Math.random) {
  const edges = ["left", "left", "left", "right", "right", "right", "top", "bottom"];
  let edge = edges[Math.min(edges.length - 1, Math.floor(clamp(r(), 0, 0.999999) * edges.length))];
  if (prevEdge && edge === prevEdge) {
    const alts = edges.filter(e => e !== prevEdge);
    edge = alts[Math.min(alts.length - 1, Math.floor(clamp(r(), 0, 0.999999) * alts.length))];
  }
  const peekIn = 2 * scale; // about half body at most (tail clipped off edge)
  const hiddenOut = 28 * scale;
  let pos = null;
  for (let i = 0; i < 8; i++) {
    const u = clamp(r(), 0, 1);
    if (edge === "left" || edge === "right") {
      const minY = Math.max(TOP_SAFE + 44, sh * 0.16);
      const maxY = Math.max(minY + 20, sh - Math.max(BOTTOM_SAFE + 44, sh * 0.16));
      const y = minY + u * (maxY - minY);
      const hx = edge === "left" ? -hiddenOut : sw + hiddenOut;
      const px = edge === "left" ? peekIn : sw - peekIn;
      const cand = { edge, hiddenPos: [hx, y], peekPos: [px, y], lookAngle: edge === "left" ? 0 : Math.PI };
      pos = cand;
    } else {
      const leftCorner = r() < 0.5;
      const xMin = leftCorner ? Math.min(34, sw * 0.08) : Math.max(sw * 0.80, sw - Math.max(88, sw * 0.18));
      const xMax = leftCorner ? Math.min(Math.max(xMin + 10, sw * 0.20), sw * 0.22) : Math.max(xMin + 10, sw - Math.min(34, sw * 0.08));
      const x = clamp(xMin + u * Math.max(1, xMax - xMin), 26, Math.max(26, sw - 26));
      const safeX = leftCorner ? Math.min(x, sw * 0.22) : Math.max(x, sw * 0.78);
      const hy = edge === "top" ? -hiddenOut : sh + hiddenOut + 8 * scale;
      const py = edge === "top" ? Math.max(14 * scale, peekIn + 14) : sh + 4 * scale;
      // Face diagonally inward on bottom corners so eyes & beak stay visible.
      const ang = edge === "top" ? (leftCorner ? 1.15 : Math.PI - 1.15) : (leftCorner ? -0.45 : Math.PI + 0.45);
      pos = { edge, hiddenPos: [safeX, hy], peekPos: [safeX, py], lookAngle: ang };
    }
    if (!prevPos || Math.hypot(pos.peekPos[0] - prevPos[0], pos.peekPos[1] - prevPos[1]) >= 80) break;
  }
  return pos;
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
let sbCtx = null, homeCtrl = null, iconMgr = null, rootFolderCtrl = null, switcherCoord = null;
let canScreenOn = false, canScreenDim = false, canBlsState = false, canLocked = false, canLpm = false, canEnvMode = false;
let hasFpsRange = null, curFps = 30;

const has = (o, sel) => !!o && typeof o.respondsToSelector_ === "function" && !!o.respondsToSelector_(sel);
const ask = (o, sel) => has(o, sel) ? o[sel]() : null;
const same = (a, b) => !!a && !!b && (a === b || (has(a, "isEqual:") && !!a.isEqual_(b)));
const clsName = o => (o && has(o, "class")) ? String(o.class()) : "";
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
  for (const a of [A.pos, A.z, A.honkPop, A.honkOp, A.noteFade, A.lookX, A.blink, A.hop, A.wiggle, A.crumbFade, A.bangPop,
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
    UITapGestureRecognizer: cls("UITapGestureRecognizer"),
    ShimVC: cls("SBSystemApertureCaptureVisibilityShimViewController"),
    NSProcessInfo: cls("NSProcessInfo"),
  };
  const bc = cls("SBBacklightController"), lm = cls("SBLockScreenManager"), blsCls = cls("BLSBacklight");
  backlight = bc && bc.respondsToSelector_("sharedInstanceForMainDisplayIfExists") ? bc.sharedInstanceForMainDisplayIfExists() : null;
  blsBacklight = blsCls && blsCls.respondsToSelector_("sharedBacklight") ? blsCls.sharedBacklight() : null;
  lockMgr = lm && lm.respondsToSelector_("sharedInstance") ? lm.sharedInstance() : null;
  procInfo = K.NSProcessInfo && K.NSProcessInfo.respondsToSelector_("processInfo") ? K.NSProcessInfo.processInfo() : null;
  const swCls = cls("SBMainSwitcherControllerCoordinator");
  switcherCoord = swCls && has(swCls, "sharedInstance") ? swCls.sharedInstance() : null;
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
    crumbMain: mkOval(9.5, 7.2), crumbBit: mkDot(3.4),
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
  const blink = K.CAKeyframeAnimation.animationWithKeyPath_("transform.scale.y"); blink.setValues_([1, 0.12, 1]); blink.setKeyTimes_([0, 0.45, 1]); blink.setDuration_(0.18);
  const hop = K.CAKeyframeAnimation.animationWithKeyPath_("transform.translation.y"); hop.setValues_([0, -14, 0, -4, 0]); hop.setKeyTimes_([0, 0.35, 0.65, 0.82, 1]); hop.setDuration_(0.32);
  const wiggle = K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z"); wiggle.setValues_([0, -0.22, 0.22, -0.18, 0.18, -0.1, 0]); wiggle.setDuration_(0.55);
  const crumbFade = K.CAKeyframeAnimation.animationWithKeyPath_("opacity"); crumbFade.setValues_([1, 1, 0]); crumbFade.setKeyTimes_([0, 0.82, 1]); crumbFade.setDuration_(CRUMB_FADE_SEC);
  const bangPop = K.CAKeyframeAnimation.animationWithKeyPath_("transform.scale"); bangPop.setValues_([0.2, 1.25, 1, 1, 0.4]); bangPop.setKeyTimes_([0, 0.18, 0.3, 0.78, 1]); bangPop.setDuration_(0.75);
  A = {
    pos, z,
    walk: { roll: mkRoll(0.085, 0.42), bob: mkBob(1.5, 0.42), fl: mkStep(1.6, 0.42, 1), fr: mkStep(1.6, 0.42, -1) },
    run: { roll: mkRoll(0.14, 0.22), bob: mkBob(2.1, 0.22), fl: mkStep(2.3, 0.22, 1), fr: mkStep(2.3, 0.22, -1) },
    honkPop, honkOp, noteFade, lookX, blink, hop, wiggle, crumbFade, bangPop,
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
const lpmPaused = (s = settings()) => !!s.lowpower && isLowPower();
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
    legTok: 0, act: null, startles: [],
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

let ui = null, winHidden = true, geese = [], muds = [], notes = [], honks = [], fxTemps = [];
let on = true, legGen = 0, phaseTok = 0, fadeTok = 0, actTok = 0;
let baseW = 393, baseH = 852, curOri = 1, sw = 393, sh = 852;
// One visit to apps: after appsecs the geese walk off random edges and stay away until Home is back.
let vanished = false, visiting = false, visitTok = 0, needWalkIn = false;
let phase = "stopped", lastActiveSec = 20, lastRestDur = 20, envQueued = false;

// Interactive / mischief / peek state.
let hooksInstalled = false, tapTarget = null, homeRec = null, homeHost = null;
let lastTouchAt = Date.now(), lastEmptyTapAt = 0, crumbPendingTok = 0, crumbWaiting = false, scrollStartPage = null, lastPageDot = null, skidFiredForScroll = false;
let mischiefTok = 0, lastPrankKey = null, lastUsedBid = null;
let iconCache = { page: null, items: [], frames: [] };
let crumbs = [], activeBadgeTheft = null;
let peekTok = 0, peekScheduled = false, peekActive = false, peekGoose = null, peekPrevEdge = null, peekPrevPos = null, peekPrevIdx = -1, appEnteredAt = 0;

const showWin = show => { if (ui && winHidden === show) { winHidden = !show; ui.win.setHidden_(!show); } };

function findWindow(name) {
  const app = K && K.UIApplication ? K.UIApplication.sharedApplication() : null;
  const wins = ask(app, "windows");
  if (!wins) return null;
  for (let i = 0; i < wins.length; i++) if (clsName(wins[i]) === name) return wins[i];
  return null;
}
function findScene() {
  const app = K.UIApplication.sharedApplication();
  if (app.respondsToSelector_("windowSceneManager")) {
    const sm = app.windowSceneManager();
    if (sm && sm.respondsToSelector_("embeddedDisplayWindowScene")) { const s = sm.embeddedDisplayWindowScene(); if (s) return s; }
  }
  for (const w of app.windows()) if (clsName(w) === "SBHomeScreenWindow" && w.windowScene()) return w.windowScene();
  return null;
}
function refreshControllers(scene) {
  const del = has(scene, "delegate") ? scene.delegate() : null;
  sbCtx = has(del, "_sbWindowSceneContext") ? del._sbWindowSceneContext() : null;
  switcherCtrl = has(sbCtx, "switcherController") ? sbCtx.switcherController() : null;
  homeCtrl = has(sbCtx, "homeScreenController") ? sbCtx.homeScreenController() : null;
  const ic = cls("SBIconController");
  const icInst = ic && has(ic, "sharedInstance") ? ic.sharedInstance() : null;
  iconMgr = ask(icInst, "iconManager");
  rootFolderCtrl = ask(iconMgr, "rootFolderController");
  canEnvMode = has(switcherCtrl, "unlockedEnvironmentMode");
  if (!canEnvMode) log("Goose: SBSwitcherController unlockedEnvironmentMode unavailable");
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
  refreshControllers(scene);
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

// Home Screen eligibility & icon cache (cached per page; refreshed only on page/Home/layout change).
function isHomeEligible(win) {
  const hw = win || homeHost || findWindow("SBHomeScreenWindow");
  if (!hw || ask(hw, "isHidden") || isLocked()) return false;
  if (envMode() !== 1) return false;
  if (switcherCoord && ask(switcherCoord, "isAnySwitcherVisible")) return false;
  if (sbCtx) {
    const cc = ask(sbCtx, "controlCenterController");
    if (cc && ask(cc, "isVisible")) return false;
    const cspm = ask(sbCtx, "coverSheetPresentationManager");
    if (cspm && (ask(cspm, "isPresented") || ask(cspm, "isVisible"))) return false;
    const to = ask(sbCtx, "transientOverlayPresenter");
    if (to && ask(to, "hasActivePresentation")) return false;
  }
  if (homeCtrl && (ask(homeCtrl, "_openFolderController") || ask(homeCtrl, "isShowingHomeScreenOverlay") || ask(homeCtrl, "isTodayOverlaySpotlightVisible"))) return false;
  if (iconMgr && (ask(iconMgr, "isEditing") || ask(iconMgr, "isIconDragging"))) return false;
  if (!rootFolderCtrl || ask(rootFolderCtrl, "innerFolderController") || ask(rootFolderCtrl, "isPageManagementUIVisible")) return false;
  const page = ask(rootFolderCtrl, "currentPageIndex");
  const lead = ask(rootFolderCtrl, "leadingCustomViewPageIndex");
  const trail = ask(rootFolderCtrl, "trailingCustomViewPageIndex");
  if (page != null && ((lead != null && page <= lead) || (trail != null && page >= trail))) return false;
  return true;
}

function isEmptyPoint(win, pt) {
  if (!win || !pt) return false;
  const topInset = has(win, "safeAreaInsets") ? Math.max(0, Number(win.safeAreaInsets()[0])) : 54;
  if (pt[1] < topInset) return false;
  if (!has(win, "hitTest:withEvent:")) return false;
  const hit = win.hitTest_withEvent_(pt, null);
  if (!hit) return true;
  for (let v = hit, i = 0; v && i < 16; v = ask(v, "superview"), i++) {
    if (same(v, win)) break;
    if (HOME_BLOCK_RE.test(clsName(v))) return false;
  }
  if (clsName(hit) === "SBIconListView") {
    const subs = ask(hit, "subviews");
    if (subs) for (let i = 0; i < subs.length; i++) {
      const sv = subs[i];
      if (clsName(sv) !== "SBIconView" || ask(sv, "isHidden")) continue;
      const lbl = ask(sv, "labelView");
      if (lbl && !ask(lbl, "isHidden") && inRect(pt, lbl.convertRect_toView_(lbl.bounds(), win))) return false;
    }
  }
  return true;
}

function invalidateIconCache() { iconCache = { page: null, items: [], frames: [] }; }
function readIconEntry(v, win, isDock, idx) {
  if (!v || clsName(v) !== "SBIconView" || ask(v, "isHidden")) return null;
  const icon = ask(v, "icon");
  const bid = icon && has(icon, "applicationBundleID") ? String(icon.applicationBundleID() || "") : "";
  const leaf = icon && has(icon, "leafIdentifier") ? String(icon.leafIdentifier() || "") : "";
  const isWidget = icon && has(icon, "isWidgetIcon") ? !!icon.isWidgetIcon() : false;
  const frame = v.convertRect_toView_(v.bounds(), win);
  if (!frame || frame[2] < 20 || frame[3] < 20 || frame[0] > sw || frame[0] + frame[2] < 0) return null;
  const imgView = ask(v, "iconImageView");
  const imgFrame = imgView ? imgView.convertRect_toView_(imgView.bounds(), win) : frame;
  const bv = ask(v, "accessoryView");
  let badgeView = null, badgeText = "", badgeFrame = null;
  if (bv && clsName(bv) === "SBIconBadgeView" && !ask(bv, "isHidden")) {
    const txt = has(bv, "text") ? String(bv.text() || "") : "";
    if (txt.length > 0 && txt !== "0") {
      badgeView = bv; badgeText = txt;
      badgeFrame = bv.convertRect_toView_(bv.bounds(), win);
    }
  }
  return {
    key: (isDock ? "dock:" : "page:") + (bid || leaf || idx),
    bundleId: bid && bid !== "null" ? bid : "",
    isWidget, isDock, iconView: v, frame, imgFrame, badgeView, badgeText, badgeFrame,
  };
}
function getIconCache(force) {
  if (!rootFolderCtrl || !isHomeEligible()) return { page: null, items: [], frames: [] };
  const page = Number(ask(rootFolderCtrl, "currentPageIndex"));
  if (!force && iconCache.page === page && iconCache.items.length > 0) return iconCache;
  const win = homeHost || findWindow("SBHomeScreenWindow");
  if (!win) return { page: null, items: [], frames: [] };
  const items = [], frames = [];
  const list = ask(rootFolderCtrl, "currentIconListView");
  const lsubs = ask(list, "subviews");
  if (lsubs) for (let i = 0; i < lsubs.length; i++) {
    const e = readIconEntry(lsubs[i], win, false, i);
    if (e) { items.push(e); frames.push(e.frame); }
  }
  const dock = ask(iconMgr, "dockListView");
  const dsubs = ask(dock, "subviews");
  if (dsubs) for (let i = 0; i < dsubs.length; i++) {
    const e = readIconEntry(dsubs[i], win, true, i);
    if (e) { items.push(e); frames.push(e.frame); }
  }
  iconCache = { page, items, frames };
  return iconCache;
}
function refreshLiveBadgeForEntry(entry) {
  const win = homeHost || findWindow("SBHomeScreenWindow");
  if (!entry || !entry.iconView || !win) return null;
  const bv = ask(entry.iconView, "accessoryView");
  if (!bv || clsName(bv) !== "SBIconBadgeView" || ask(bv, "isHidden") || !ask(bv, "superview")) return null;
  const txt = has(bv, "text") ? String(bv.text() || "") : "";
  if (!txt.length || txt === "0") return null;
  const frame = bv.convertRect_toView_(bv.bounds(), win);
  return { badgeView: bv, badgeText: txt, badgeFrame: frame };
}

// Layer & FX helpers.
const dropLayers = arr => { if (!arr.length) return; noAnim(() => { for (const l of arr) l.removeFromSuperlayer(); }); arr.length = 0; };
function removeFxTemp(l) {
  noAnim(() => l.removeFromSuperlayer());
  const i = fxTemps.indexOf(l); if (i >= 0) fxTemps.splice(i, 1);
}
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
  if (!ui) return;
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

function showBang(g, scale) {
  if (!ui) return;
  const p = currentPos(g);
  const b = K.CALayer.layer();
  b.setBounds_([0, 0, 18, 18]); b.setPosition_([clamp(p[0], 14, sw - 14), clamp(p[1] - 32 * scale, TOP_SAFE + 10, sh - 20)]);
  b.setBackgroundColor_(cg([1, 0.92, 0.25], 0.98)); b.setBorderColor_(cg([0.18, 0.14, 0.08], 0.9)); b.setBorderWidth_(1.2); b.setCornerRadius_(9);
  const txt = K.CATextLayer.layer(); txt.setFrame_([0, 1, 18, 16]); txt.setContentsScale_(device.scale || 3);
  txt.setString_("!"); txt.setFont_("Helvetica-Bold"); txt.setFontSize_(12.5); txt.setAlignmentMode_("center"); txt.setForegroundColor_(cg([0.15, 0.12, 0.08]));
  b.addSublayer_(txt); b.setOpacity_(0);
  noAnim(() => ui.fxLayer.addSublayer_(b)); fxTemps.push(b);
  const op = K.CAKeyframeAnimation.animationWithKeyPath_("opacity");
  op.setValues_([0, 1, 1, 0]); op.setKeyTimes_([0, 0.15, 0.72, 1]); op.setDuration_(0.75); capAnim(op, curFps);
  b.addAnimation_forKey_(A.bangPop, "pop"); b.addAnimation_forKey_(op, "op");
  after(0.8, () => removeFxTemp(b));
}

function makeBadgeCopy(text, size) {
  const h = Math.max(20, Math.round(size[1] || 24));
  const w = Math.max(h, Math.round(size[0] || (text.length > 1 ? h + (text.length - 1) * 7 : h)));
  const l = K.CALayer.layer();
  l.setBounds_([0, 0, w, h]); l.setCornerRadius_(h / 2);
  l.setBackgroundColor_(cg(BADGE_RED, 1));
  const t = K.CATextLayer.layer();
  t.setFrame_([0, Math.round((h - 14) / 2), w, 16]); t.setContentsScale_(device.scale || 3);
  t.setString_(text); t.setFont_("Helvetica-Bold"); t.setFontSize_(12.5); t.setAlignmentMode_("center"); t.setForegroundColor_(cg([1, 1, 1]));
  l.addSublayer_(t);
  return l;
}

function makeCrumbLayer(pt) {
  const l = K.CALayer.layer();
  l.setBounds_([0, 0, 16, 12]); l.setPosition_(pt);
  const main = dot(l, P.crumbMain, cg(CRUMB_TAN)); main.setPosition_([8, 6]);
  const b1 = dot(l, P.crumbBit, cg(CRUMB_DARK)); b1.setPosition_([4.5, 4.5]);
  const b2 = dot(l, P.crumbBit, cg(CRUMB_DARK)); b2.setPosition_([11.8, 7.6]);
  return l;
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

function playBlink(g) {
  g.eyeL.addAnimation_forKey_(A.blink, "blink");
  g.eyeR.addAnimation_forKey_(A.blink, "blink");
}
function playHop(g) { g.wobble.addAnimation_forKey_(A.hop, "hop"); }
function playWiggle(g) { g.wobble.addAnimation_forKey_(A.wiggle, "wiggle"); }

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

// Act layer: one active interactive/prank/peek act per goose with deterministic cleanup and single-chain leg tokens.
const bumpLeg = g => (g ? ++g.legTok : 0);
function scheduleLeg(g, delay, myGen, fn) {
  const lt = bumpLeg(g);
  after(delay, () => {
    if (!on || !g || g.dead || g.act || myGen !== legGen || lt !== g.legTok || phase !== "active" || g.walkState !== "idle") return;
    fn();
  });
}
function queueResume(g) {
  if (!on || !g || g.dead || g.act || phase !== "active" || g.walkState !== "idle") return;
  scheduleLeg(g, 0.01, legGen, () => nextLeg(g, legGen));
}
const NO_RESUME_REASONS = { replace: 1, stop: 1, clear: 1, leave: 1, count: 1, orient: 1, lock: 1, done: 1 };
function startAct(g, type, cancelFn, meta) {
  cancelAct(g, "replace");
  bumpLeg(g);
  const tok = ++actTok;
  const act = Object.assign({ type, tok, cancel: cancelFn || (() => {}), startedAt: Date.now() }, meta || {});
  g.act = act;
  return act;
}
function isActLive(g, tok) { return !!g && !g.dead && !!g.act && g.act.tok === tok; }
function cancelAct(g, reason) {
  const act = g && g.act;
  if (!act) return;
  g.act = null;
  bumpLeg(g);
  try { act.cancel(reason || "cancel"); } catch (e) { log("Goose: act cancel", String(e)); }
  if (!NO_RESUME_REASONS[reason]) queueResume(g);
}
function cancelBadgeTheft(reason) {
  const bt = activeBadgeTheft;
  if (!bt) return;
  const g = bt.goose;
  if (g && g.act && g.act.type === "badge") cancelAct(g, reason || "cancel");
  else restoreBadgeTheft(bt, reason || "cancel");
}
function cancelAllActs(reason) {
  for (const g of geese) cancelAct(g, reason);
  clearAllCrumbs();
  cancelBadgeTheft(reason);
  endPeek(reason);
}
function finishActAndResume(g, tok) {
  if (!isActLive(g, tok)) return;
  const act = g.act; g.act = null;
  bumpLeg(g);
  try { act.cancel("done"); } catch (_) {}
  if (!on || g.dead || !ui) return;
  if (phase === "active" && g.walkState === "idle") nextLeg(g, legGen);
  else if (phase === "resting") { setGait(g, "stand"); applyPose(g, g.angle, 0, true, settings().fps); }
}

function canReactOnHome(s = settings()) {
  if (!on || !ui || winHidden || !displayActive() || isLocked() || envMode() !== 1 || lpmPaused(s)) return false;
  if (phase !== "active" && phase !== "resting") return false;
  if (geese.some(g => g.walkState === "walkingOut" || g.walkState === "outside")) return false;
  return true;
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
  if (!on || myGen !== legGen || g.dead || !ui || g.act) return;
  bumpLeg(g);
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
    if (noteEnd) { g.justDropped = true; g.droppedAt = noteEnd; return scheduleLeg(g, dur + 0.06, myGen, () => nextLeg(g, myGen)); }
    return scheduleLeg(g, dur + 0.25, myGen, () => nextLeg(g, myGen));
  }
  if (g.justDropped) {
    g.justDropped = false;
    const to = pickTarget(g.pos, sw, sh, s.scale, Math.random, g.droppedAt, 110); g.droppedAt = null;
    const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 12), to) / (118 * s.speed), 0.9, 4.5);
    moveLeg(g, to, dur, true, s.mud && Math.random() < 0.5, s.scale, s.fps, null, null);
    return scheduleLeg(g, dur + rand(0.2, 0.6), myGen, () => nextLeg(g, myGen));
  }
  const act = pickAction(s);
  if (act === "stand") {
    const cache = env.atHome && isHomeEligible() ? getIconCache(false) : null;
    if (cache && cache.frames.length && Math.random() < 0.7) {
      const p = currentPos(g);
      const insideAny = cache.frames.some(r => inRect(p, r, 0));
      if (insideAny) {
        const spot = pickRestSpot(p, cache.frames, sw, sh, s.scale);
        const dur = clamp(Math.hypot(spot[0] - p[0], spot[1] - p[1]) / (66 * s.speed), 0.45, 2.2);
        moveLeg(g, spot, dur, false, false, s.scale, s.fps, null, null);
        return scheduleLeg(g, dur + 0.05, myGen, () => {
          setGait(g, "stand");
          if (g.stretch !== 0) applyPose(g, g.angle, 0, true, s.fps);
          g.eyeL.addAnimation_forKey_(A.lookX, "look"); g.eyeR.addAnimation_forKey_(A.lookX, "look"); g.beak.addAnimation_forKey_(A.lookX, "look");
          scheduleLeg(g, rand(1.6, 3.0), myGen, () => nextLeg(g, myGen));
        });
      }
    }
    setGait(g, "stand");
    if (g.stretch !== 0) applyPose(g, g.angle, 0, true, s.fps);
    g.eyeL.addAnimation_forKey_(A.lookX, "look"); g.eyeR.addAnimation_forKey_(A.lookX, "look"); g.beak.addAnimation_forKey_(A.lookX, "look");
    return scheduleLeg(g, rand(1.6, 3.0), myGen, () => nextLeg(g, myGen));
  }
  if (act === "honk") {
    setGait(g, "honk"); applyPose(g, g.angle, 1, true, s.fps);
    showHonk(g, s.scale); return scheduleLeg(g, 1.25, myGen, () => nextLeg(g, myGen));
  }
  if (act === "note") {
    const to = exitPoint(g.pos, sw, sh, s.scale), dur = clamp(Math.hypot(to[0] - g.pos[0], to[1] - g.pos[1]) / (105 * s.speed), 1.0, 4.0);
    g.carrying = true; moveLeg(g, to, dur, true, s.mud && Math.random() < 0.5, s.scale, s.fps, null, null);
    return scheduleLeg(g, dur + 0.3, myGen, () => nextLeg(g, myGen));
  }
  const fast = act === "run", to = pickTarget(g.pos, sw, sh, s.scale);
  const dur = clamp(curveLen(g.pos, makeCurve(g.pos, to, 10), to) / ((fast ? 148 : 66) * s.speed), 0.9, 6.5);
  moveLeg(g, to, dur, fast, s.mud && Math.random() < (fast ? 0.85 : 0.45), s.scale, s.fps, null, null);
  scheduleLeg(g, dur + (fast ? rand(0.1, 0.4) : rand(0.25, 0.9)), myGen, () => nextLeg(g, myGen));
}

// ==========================================
// Reactions: Look, Skid, Startle & Cross
// ==========================================
function runLookAct(g, pt, isGlance) {
  if (!g || g.dead || g.walkState !== "idle") return;
  const s = settings();
  const pos = stopGooseMotion(g);
  const ang = Math.atan2(pt[1] - pos[1], pt[0] - pos[0]);
  const a = startAct(g, "look", () => {
    g.eyeL.removeAnimationForKey_("blink"); g.eyeR.removeAnimationForKey_("blink");
  });
  setGait(g, "stand");
  const stretch = !isGlance && Math.random() < 0.5 ? 0.65 : 0;
  applyPose(g, ang, stretch, true, s.fps);
  if (Math.random() < 0.65) after(0.25, () => { if (isActLive(g, a.tok)) playBlink(g); });
  const hold = isGlance ? rand(0.55, 0.85) : rand(0.8, 1.2);
  after(hold, () => finishActAndResume(g, a.tok));
}

function runStartleAct(g, pt) {
  if (!g || g.dead || g.walkState !== "idle") return;
  const s = settings(), now = Date.now();
  const rec = recordStartle(g.startles, now);
  g.startles = rec.timestamps;
  const pos = stopGooseMotion(g);
  if (rec.cross) {
    g.startles = [];
    runCrossAct(g, pt);
    return;
  }
  const a = startAct(g, "startle", () => { g.wobble.removeAnimationForKey_("hop"); });
  playHop(g);
  if (s.honk && Math.random() < 0.55) showHonk(g, s.scale);
  let dx = pos[0] - pt[0], dy = pos[1] - pt[1], len = Math.hypot(dx, dy);
  if (len < 1) { const ang = rand(0, Math.PI * 2); dx = Math.cos(ang); dy = Math.sin(ang); len = 1; }
  const dist = rand(95, 145);
  const rawTo = [pos[0] + (dx / len) * dist, pos[1] + (dy / len) * dist];
  const to = clampOnScreen(rawTo, s.scale, sw, sh);
  const dur = clamp(Math.hypot(to[0] - pos[0], to[1] - pos[1]) / (190 * s.speed), 0.35, 0.9);
  moveLeg(g, to, dur, true, false, s.scale, s.fps, null, null);
  after(dur + rand(0.15, 0.3), () => finishActAndResume(g, a.tok));
}

function runCrossAct(g, pt) {
  const s = settings();
  const pos = stopGooseMotion(g);
  const a = startAct(g, "cross", () => { g.wobble.removeAnimationForKey_("peck"); });
  const ang = Math.atan2(pt[1] - pos[1], pt[0] - pos[0]);
  const approach = clampOnScreen([pt[0] - Math.cos(ang) * 20 * s.scale, pt[1] - Math.sin(ang) * 20 * s.scale], s.scale, sw, sh);
  const dur = clamp(Math.hypot(approach[0] - pos[0], approach[1] - pos[1]) / (145 * s.speed), 0.25, 0.85);
  moveLeg(g, approach, dur, true, false, s.scale, s.fps, null, null);
  after(dur + 0.04, () => {
    if (!isActLive(g, a.tok)) return;
    setGait(g, "stand");
    applyPose(g, Math.atan2(pt[1] - g.pos[1], pt[0] - g.pos[0]), 1.15, true, s.fps);
    const jab = K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z");
    jab.setValues_([0, 0.25, -0.06, 0]); jab.setDuration_(0.28); capAnim(jab, s.fps);
    g.wobble.addAnimation_forKey_(jab, "peck");
    if (s.honk) showHonk(g, s.scale);
    after(0.55, () => {
      if (!isActLive(g, a.tok)) return;
      const flee = pickTarget(g.pos, sw, sh, s.scale, Math.random, pt, 100);
      const fd = clamp(Math.hypot(flee[0] - g.pos[0], flee[1] - g.pos[1]) / (130 * s.speed), 0.45, 1.4);
      moveLeg(g, flee, fd, false, false, s.scale, s.fps, null, null);
      after(fd + 0.1, () => finishActAndResume(g, a.tok));
    });
  });
}

function triggerSkid(dir) {
  const s = settings();
  if (!s.react || !canReactOnHome()) return;
  for (const g of geese) {
    if (g.dead || g.walkState !== "idle") continue;
    const pos = stopGooseMotion(g);
    const a = startAct(g, "skid", () => { g.wobble.removeAnimationForKey_("skid"); });
    const dx = skidOffset(dir);
    const to = clampOnScreen([pos[0] + dx, pos[1]], s.scale, sw, sh);
    const dur = rand(0.28, 0.38);
    applyPose(g, g.angle, 0.25, true, s.fps);
    noAnim(() => { g.root.setPosition_(to); g.root.setZPosition_(to[1]); });
    const slide = K.CABasicAnimation.animationWithKeyPath_("position");
    slide.setFromValue_(pos); slide.setToValue_(to); slide.setDuration_(dur);
    const tf = cls("CAMediaTimingFunction") ? cls("CAMediaTimingFunction").functionWithName_("easeOut") : null;
    if (tf) slide.setTimingFunction_(tf);
    capAnim(slide, s.fps);
    g.root.addAnimation_forKey_(slide, "pos");
    g.pos = to;
    setGait(g, "run");
    const lean = K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z");
    lean.setValues_([0, dir * -0.18, dir * 0.1, 0]); lean.setKeyTimes_([0, 0.35, 0.78, 1]); lean.setDuration_(dur + 0.18);
    capAnim(lean, s.fps);
    g.wobble.addAnimation_forKey_(lean, "skid");
    after(dur + 0.22, () => finishActAndResume(g, a.tok));
  }
}

// ==========================================
// Mischief: Peck & Badge Theft
// ==========================================
function cancelMischiefTimer() { mischiefTok++; }
function cancelRunningPranks(reason) {
  let any = false;
  for (const g of geese) {
    if (g.act && (g.act.type === "peck" || g.act.type === "badge" || g.act.type === "crumb")) {
      cancelAct(g, reason); any = true;
    }
  }
  if (activeBadgeTheft) { cancelBadgeTheft(reason); any = true; }
  return any;
}
function isMischiefEligible(s) {
  if (!on || !ui || winHidden || phase !== "active" || s.mischief <= 0) return false;
  if (!s.peck && !s.badge) return false;
  if (!displayActive() || isLocked() || envMode() !== 1 || lpmPaused(s) || vanished) return false;
  if (Date.now() - lastTouchAt < LINGER_SEC * 1000) return false;
  if (activeBadgeTheft) return false;
  if (geese.some(g => g.act && (g.act.type === "peck" || g.act.type === "badge" || g.act.type === "crumb"))) return false;
  if (!isHomeEligible()) return false;
  return true;
}
function scheduleMischief(afterDelaySec) {
  cancelMischiefTimer();
  const s = settings();
  if (s.mischief <= 0 || (!s.peck && !s.badge) || !on || phase !== "active" || envMode() !== 1 || isLocked() || lpmPaused(s)) return;
  const tok = mischiefTok;
  const wait = afterDelaySec != null ? afterDelaySec : mischiefPause(s.mischief);
  if (wait <= 0) return;
  after(wait, () => {
    if (tok !== mischiefTok) return;
    const cs = settings();
    if (!isMischiefEligible(cs)) {
      const sinceTouch = (Date.now() - lastTouchAt) / 1000;
      if (on && phase === "active" && cs.mischief > 0 && (cs.peck || cs.badge) && envMode() === 1 && !isLocked() && !lpmPaused(cs) && displayActive()) {
        scheduleMischief(sinceTouch < LINGER_SEC ? Math.max(0.5, LINGER_SEC - sinceTouch + 0.15) : Math.max(1.5, mischiefPause(cs.mischief) * 0.5));
      }
      return;
    }
    const launched = tryStartMischief(cs);
    if (!launched) scheduleMischief(Math.max(2.0, mischiefPause(cs.mischief) * 0.7));
  });
}

function tryStartMischief(s) {
  const free = geese.filter(g => !g.dead && g.walkState === "idle" && !g.act);
  if (!free.length) return false;
  const cache = getIconCache(false);
  const badgeItems = cache.items.filter(it => !it.isWidget && it.badgeView && it.badgeText);
  const peckItems = cache.items.filter(it => !it.isWidget);
  const choice = choosePrank({ peck: s.peck, badge: s.badge, canPeck: peckItems.length > 0, canBadge: badgeItems.length > 0 });
  if (!choice) return false;
  const g = free[Math.min(free.length - 1, Math.floor(Math.random() * free.length))];
  if (choice === "badge") {
    const target = pickPrankIcon(badgeItems, { forBadge: true, lastKey: lastPrankKey });
    if (target && startBadgeTheft(g, target)) { lastPrankKey = target.key; return true; }
  }
  if (s.peck && peckItems.length > 0) {
    const target = pickPrankIcon(peckItems, { forBadge: false, lastUsedBid, lastKey: lastPrankKey });
    if (target && startPeckAct(g, target)) { lastPrankKey = target.key; return true; }
  }
  return false;
}

function wobbleIconLayer(iconLayer, fps) {
  if (!iconLayer) return;
  const rot = K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z");
  const amp = 4.0 * Math.PI / 180;
  rot.setValues_([0, -amp, amp, -amp * 0.6, 0]); rot.setKeyTimes_([0, 0.25, 0.55, 0.8, 1]); rot.setDuration_(0.24);
  capAnim(rot, fps);
  const sc = K.CAKeyframeAnimation.animationWithKeyPath_("transform.scale");
  sc.setValues_([1, 0.94, 1]); sc.setKeyTimes_([0, 0.35, 1]); sc.setDuration_(0.24);
  capAnim(sc, fps);
  iconLayer.addAnimation_forKey_(rot, "goose.peckRot");
  iconLayer.addAnimation_forKey_(sc, "goose.peckScale");
}
function clearIconWobble(iconLayer) {
  if (!iconLayer) return;
  try {
    iconLayer.removeAnimationForKey_("goose.peckRot");
    iconLayer.removeAnimationForKey_("goose.peckScale");
  } catch (_) {}
}

function startPeckAct(g, entry) {
  if (!g || !entry || !entry.iconView || !entry.frame) return false;
  const s = settings();
  const pos = stopGooseMotion(g);
  const iconLayer = ask(entry.iconView, "layer");
  const r = entry.imgFrame || entry.frame;
  const cx = r[0] + r[2] / 2, cy = r[1] + r[3] / 2;
  const fromLeft = pos[0] <= cx;
  const standX = clamp(fromLeft ? r[0] - 18 * s.scale : r[0] + r[2] + 18 * s.scale, EDGE_X, sw - EDGE_X);
  const standY = clamp(cy + 14 * s.scale, TOP_SAFE + 26 * s.scale, sh - BOTTOM_SAFE);
  const stand = [standX, standY];
  const a = startAct(g, "peck", reason => {
    clearIconWobble(iconLayer);
    g.wobble.removeAnimationForKey_("peck");
    if (reason === "done") scheduleMischief();
  });
  const dur = clamp(Math.hypot(stand[0] - pos[0], stand[1] - pos[1]) / (88 * s.speed), 0.35, 3.2);
  moveLeg(g, stand, dur, false, s.mud && Math.random() < 0.35, s.scale, s.fps, null, null);
  const pecks = 1 + Math.floor(Math.random() * 3);
  after(dur + 0.06, () => {
    if (!isActLive(g, a.tok)) return;
    if (!isHomeEligible()) { cancelAct(g, "home"); return; }
    setGait(g, "stand");
    const face = Math.atan2(cy - g.pos[1], cx - g.pos[0]);
    applyPose(g, face, 0.9, true, s.fps);
    for (let i = 0; i < pecks; i++) {
      after(i * 0.34, () => {
        if (!isActLive(g, a.tok)) return;
        const jab = K.CAKeyframeAnimation.animationWithKeyPath_("transform.rotation.z");
        jab.setValues_([0, fromLeft ? 0.24 : -0.24, 0]); jab.setDuration_(0.22); capAnim(jab, s.fps);
        g.wobble.addAnimation_forKey_(jab, "peck");
        wobbleIconLayer(iconLayer, s.fps);
      });
    }
    after(pecks * 0.34 + 0.2, () => {
      if (!isActLive(g, a.tok)) return;
      // Look "at the user" (front pose) before trotting off.
      applyPose(g, Math.PI / 2, 0.15, true, s.fps);
      playBlink(g);
      if (s.honk && Math.random() < 0.45) showHonk(g, s.scale);
      after(0.65, () => {
        if (!isActLive(g, a.tok)) return;
        const away = pickTarget(g.pos, sw, sh, s.scale, Math.random, [cx, cy], 100);
        const fd = clamp(Math.hypot(away[0] - g.pos[0], away[1] - g.pos[1]) / (125 * s.speed), 0.45, 1.5);
        moveLeg(g, away, fd, false, false, s.scale, s.fps, null, null);
        after(fd + 0.08, () => finishActAndResume(g, a.tok));
      });
    });
  });
  return true;
}

function hideRealBadge(bt) {
  if (!bt || !bt.badgeLayer || bt.hidden) return;
  bt.hidden = true;
  // Use a short finite opacity animation so model opacity stays untouched and auto-expires if unloaded.
  const anim = K.CABasicAnimation.animationWithKeyPath_("opacity");
  anim.setFromValue_(0); anim.setToValue_(0); anim.setDuration_(6.0);
  capAnim(anim, curFps);
  noAnim(() => bt.badgeLayer.addAnimation_forKey_(anim, "goose.badgeHide"));
}
function unhideRealBadge(bt) {
  if (!bt || !bt.hidden) return;
  bt.hidden = false;
  try { if (bt.badgeLayer) bt.badgeLayer.removeAnimationForKey_("goose.badgeHide"); } catch (_) {}
}
function restoreBadgeTheft(bt, reason) {
  if (!bt) return;
  if (activeBadgeTheft === bt) activeBadgeTheft = null;
  unhideRealBadge(bt);
  if (bt.copyLayer) { removeFxTemp(bt.copyLayer); bt.copyLayer = null; }
  bt.dropped = true;
  if (reason === "done") scheduleMischief();
}
function isBadgeStillValid(bt) {
  if (!bt || !bt.badgeView || !bt.iconView) return false;
  if (!ask(bt.badgeView, "superview")) return false;
  const curAv = ask(bt.iconView, "accessoryView");
  if (!same(curAv, bt.badgeView)) return false;
  const txt = has(bt.badgeView, "text") ? String(bt.badgeView.text() || "") : "";
  return txt === bt.origText;
}

function dropAndReturnBadge(bt, chasePt) {
  if (!bt || bt.dropped || activeBadgeTheft !== bt) return;
  bt.dropped = true;
  const g = bt.goose, s = settings();
  const act = g && g.act && g.act.type === "badge" ? g.act : null;
  if (!isBadgeStillValid(bt)) {
    restoreBadgeTheft(bt, "changed");
    if (act) finishActAndResume(g, act.tok);
    return;
  }
  const copy = bt.copyLayer;
  if (copy) {
    const pres = has(copy, "presentationLayer") ? copy.presentationLayer() : null;
    const startPt = pres && has(pres, "position") ? pres.position() : copy.position();
    const targetPt = [bt.badgeFrame[0] + bt.badgeFrame[2] / 2, bt.badgeFrame[1] + bt.badgeFrame[3] / 2];
    const cp = [(startPt[0] + targetPt[0]) / 2, Math.min(startPt[1], targetPt[1]) - 42];
    const arc = mkCurve(startPt, cp, targetPt);
    bt.returnCurveObj = arc;
    noAnim(() => { copy.removeAnimationForKey_("pos"); copy.setPosition_(targetPt); });
    const fly = K.CAKeyframeAnimation.animationWithKeyPath_("position");
    fly.setCalculationMode_("paced"); fly.setDuration_(0.42); fly.setPath_(arc.cg); capAnim(fly, s.fps);
    const bounce = K.CAKeyframeAnimation.animationWithKeyPath_("transform.scale");
    bounce.setValues_([1.05, 1.25, 0.88, 1.0]); bounce.setKeyTimes_([0, 0.55, 0.8, 1]); bounce.setDuration_(0.5); capAnim(bounce, s.fps);
    copy.addAnimation_forKey_(fly, "return"); copy.addAnimation_forKey_(bounce, "bounce");
    after(0.46, () => {
      if (bt.copyLayer === copy) { removeFxTemp(copy); bt.copyLayer = null; }
      unhideRealBadge(bt);
      if (activeBadgeTheft === bt) activeBadgeTheft = null;
    });
  } else {
    restoreBadgeTheft(bt, "done");
  }
  if (g && act) {
    const from = stopGooseMotion(g);
    if (chasePt && s.honk) showHonk(g, s.scale);
    const flee = pickTarget(from, sw, sh, s.scale, Math.random, chasePt || from, chasePt ? 120 : 80);
    const fd = clamp(Math.hypot(flee[0] - from[0], flee[1] - from[1]) / (185 * s.speed), 0.45, 1.2);
    moveLeg(g, flee, fd, true, false, s.scale, s.fps, null, null);
    after(fd + 0.08, () => {
      if (activeBadgeTheft === bt) restoreBadgeTheft(bt, "done");
      else if (g.act && g.act.tok === act.tok) scheduleMischief();
      finishActAndResume(g, act.tok);
    });
  }
}

function startBadgeTheft(g, entry) {
  if (!g || !entry || activeBadgeTheft) return false;
  const live = refreshLiveBadgeForEntry(entry);
  if (!live || !live.badgeView || !live.badgeFrame) return false;
  const bv = live.badgeView, bl = ask(bv, "layer");
  if (!bl) return false;
  const s = settings(), pos = stopGooseMotion(g);
  const bf = live.badgeFrame;
  const grabPt = clampOnScreen([bf[0] + bf[2] / 2 - 12 * s.scale, bf[1] + bf[3] / 2 + 16 * s.scale], s.scale, sw, sh);
  const bt = {
    goose: g, iconView: entry.iconView, badgeView: bv, badgeLayer: bl,
    origText: live.badgeText, badgeFrame: bf, hidden: false, dropped: false, copyLayer: null,
  };
  activeBadgeTheft = bt;
  const a = startAct(g, "badge", reason => {
    if (activeBadgeTheft === bt || bt.hidden || bt.copyLayer) restoreBadgeTheft(bt, reason);
  });
  const walkDur = clamp(Math.hypot(grabPt[0] - pos[0], grabPt[1] - pos[1]) / (95 * s.speed), 0.35, 3.0);
  moveLeg(g, grabPt, walkDur, false, false, s.scale, s.fps, null, null);
  after(walkDur + 0.06, () => {
    if (!isActLive(g, a.tok) || activeBadgeTheft !== bt) return;
    if (!isHomeEligible() || !isBadgeStillValid(bt)) { restoreBadgeTheft(bt, "invalid"); finishActAndResume(g, a.tok); return; }
    hideRealBadge(bt);
    const copy = makeBadgeCopy(bt.origText, [bf[2], bf[3]]);
    noAnim(() => { copy.setPosition_([bf[0] + bf[2] / 2, bf[1] + bf[3] / 2]); ui.fxLayer.addSublayer_(copy); });
    fxTemps.push(copy); bt.copyLayer = copy;
    if (s.honk) showHonk(g, s.scale);
    const runLeg = (remaining, stepNum) => {
      if (!isActLive(g, a.tok) || bt.dropped || activeBadgeTheft !== bt) return;
      if (!isHomeEligible() || !isBadgeStillValid(bt)) { restoreBadgeTheft(bt, "changed"); finishActAndResume(g, a.tok); return; }
      if (remaining <= 0.15) { dropAndReturnBadge(bt, null); return; }
      const to = pickTarget(g.pos, sw, sh, s.scale, Math.random, [bf[0], bf[1]], stepNum === 0 ? 110 : 60);
      const d = Math.min(remaining, clamp(Math.hypot(to[0] - g.pos[0], to[1] - g.pos[1]) / (155 * s.speed), 0.65, 1.45));
      const fromPos = g.pos;
      const oldAng = Math.atan2(to[1] - fromPos[1], to[0] - fromPos[0]);
      const ox = Math.cos(oldAng) * 14 * s.scale, oy = Math.sin(oldAng) * 8 * s.scale - 14 * s.scale;
      const endPt = [to[0] + ox, to[1] + oy];
      const startPt = [fromPos[0] + ox, fromPos[1] + oy];
      moveLeg(g, to, d, true, s.mud && Math.random() < 0.35, s.scale, s.fps, null, null);
      if (bt.copyLayer) {
        const cp = makeCurve(startPt, endPt, rand(-10, 10));
        const cObj = mkCurve(startPt, cp, endPt); bt.copyCurveObj = cObj;
        noAnim(() => bt.copyLayer.setPosition_(endPt));
        const ca = K.CAKeyframeAnimation.animationWithKeyPath_("position");
        ca.setCalculationMode_("paced"); ca.setDuration_(d); ca.setPath_(cObj.cg); capAnim(ca, s.fps);
        bt.copyLayer.addAnimation_forKey_(ca, "pos");
      }
      after(d + 0.03, () => runLeg(remaining - d, stepNum + 1));
    };
    runLeg(BADGE_CARRY_SEC, 0);
  });
  return true;
}

// ==========================================
// Bread Crumbs
// ==========================================
function removeCrumb(c, reason) {
  if (!c) return;
  c.removed = true;
  if (c.layer) { removeFxTemp(c.layer); c.layer = null; }
  const i = crumbs.indexOf(c); if (i >= 0) crumbs.splice(i, 1);
  if (reason !== "eaten") {
    for (const g of geese) {
      if (g.act && g.act.type === "crumb" && g.act.crumbId === c.id) cancelAct(g, reason || "crumbGone");
    }
  }
}
function clearAllCrumbs() {
  crumbPendingTok++;
  crumbWaiting = false;
  while (crumbs.length) removeCrumb(crumbs[0], "clear");
}
function spawnCrumb(pt) {
  if (!on || !ui || !settings().crumb || !canReactOnHome() || !isHomeEligible()) return;
  while (crumbs.length >= MAX_CRUMBS) removeCrumb(crumbs[0], "evict");
  const layer = makeCrumbLayer(pt);
  noAnim(() => ui.fxLayer.addSublayer_(layer));
  fxTemps.push(layer);
  const c = { pt: [pt[0], pt[1]], layer, eaten: false, removed: false, id: ++actTok, runners: [], state: { done: false, squabbling: false } };
  crumbs.push(c);
  // Schedule fade if nobody reaches it within ~6 s.
  noAnim(() => layer.setOpacity_(0));
  layer.addAnimation_forKey_(A.crumbFade, "fade");
  after(CRUMB_FADE_SEC + 0.05, () => { if (!c.eaten && !c.removed && crumbs.indexOf(c) >= 0) removeCrumb(c, "fade"); });
  dispatchCrumbRunners(c);
}

function dispatchCrumbRunners(c) {
  const s = settings();
  const eligible = geese.filter(g => !g.dead && g.walkState === "idle" && (!g.act || g.act.type !== "badge"));
  if (!eligible.length) return;
  const pickIdx = nearestIndices(eligible.map(g => currentPos(g)), c.pt, 2);
  const picked = pickIdx.map(i => eligible[i]);
  const winnerIdx = picked.length > 1 ? Math.floor(Math.random() * picked.length) : 0;

  const resolveEat = () => {
    if (c.state.done || c.eaten || c.removed) return;
    const live = c.runners.filter(r => isActLive(r.g, r.tok));
    if (!live.length) return;
    c.state.done = true; c.eaten = true;
    removeCrumb(c, "eaten");
    const winObj = live.find(r => r.isWinner) || live[0];
    for (const r of live) {
      if (r === winObj) {
        setGait(r.g, "stand");
        applyPose(r.g, Math.PI / 2, 0, true, s.fps);
        playWiggle(r.g);
        after(0.7, () => finishActAndResume(r.g, r.tok));
      } else {
        if (s.honk) showHonk(r.g, s.scale);
        const away = pickTarget(r.g.pos, sw, sh, s.scale, Math.random, c.pt, 95);
        const fd = clamp(Math.hypot(away[0] - r.g.pos[0], away[1] - r.g.pos[1]) / (135 * s.speed), 0.4, 1.2);
        moveLeg(r.g, away, fd, true, false, s.scale, s.fps, null, null);
        after(fd + 0.08, () => finishActAndResume(r.g, r.tok));
      }
    }
  };
  const checkReady = () => {
    if (c.state.done || c.eaten || c.removed || c.state.squabbling) return;
    const live = c.runners.filter(r => isActLive(r.g, r.tok));
    if (!live.length) return;
    if (live.some(r => !r.arrived)) return;
    if (live.length > 1) {
      c.state.squabbling = true;
      for (let j = 0; j < live.length; j++) {
        const r = live[j];
        setGait(r.g, "run");
        const push = K.CAKeyframeAnimation.animationWithKeyPath_("transform.translation.x");
        const sgn = j === 0 ? 1 : -1;
        push.setValues_([0, sgn * 7, -sgn * 4, sgn * 8, 0]); push.setDuration_(0.95); capAnim(push, s.fps);
        r.g.wobble.addAnimation_forKey_(push, "squab");
      }
      after(0.98, resolveEat);
    } else {
      resolveEat();
    }
  };

  for (let i = 0; i < picked.length; i++) {
    const g = picked[i];
    const pos = stopGooseMotion(g);
    let rec = null;
    const a = startAct(g, "crumb", () => {
      g.wobble.removeAnimationForKey_("wiggle");
      g.wobble.removeAnimationForKey_("squab");
      const idx = rec ? c.runners.indexOf(rec) : -1;
      if (idx >= 0) c.runners.splice(idx, 1);
      // If partner dropped out while the other is already waiting, let the survivor eat immediately.
      if (!c.state.done && !c.eaten && !c.removed) after(0.01, checkReady);
    }, { crumbId: c.id });
    rec = { g, tok: a.tok, isWinner: i === winnerIdx, arrived: false };
    c.runners.push(rec);
    showBang(g, s.scale);
    const side = picked.length > 1 ? (i === 0 ? -16 : 16) * s.scale : (pos[0] < c.pt[0] ? -14 : 14) * s.scale;
    const target = clampOnScreen([c.pt[0] + side, c.pt[1] + 6 * s.scale], s.scale, sw, sh);
    const dur = clamp(Math.hypot(target[0] - pos[0], target[1] - pos[1]) / (165 * s.speed), 0.3, 1.4);
    moveLeg(g, target, dur, true, false, s.scale, s.fps, null, null);
    after(dur + 0.04, () => {
      if (!isActLive(g, a.tok) || c.eaten || c.removed || c.state.done || crumbs.indexOf(c) < 0) { finishActAndResume(g, a.tok); return; }
      rec.arrived = true;
      setGait(g, "stand");
      applyPose(g, Math.atan2(c.pt[1] - g.pos[1], c.pt[0] - g.pos[0]), 0.4, true, s.fps);
      checkReady();
    });
  }
}

// ==========================================
// Passive Home Tap Handler
// ==========================================
function handleHomeTap(rec) {
  if (!on || !rec || !homeHost) return;
  if (!displayActive() || isLocked() || envMode() !== 1) return;
  if (!isHomeEligible(homeHost)) return;
  const pt = rec.locationInView_(homeHost);
  if (!Array.isArray(pt) || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return;
  const s = settings(), now = Date.now();
  lastTouchAt = now;
  const isEmpty = isEmptyPoint(homeHost, pt);

  // 1. Check badge theft chase first (empty within 60 pt, or directly on goose).
  if (activeBadgeTheft && !activeBadgeTheft.dropped && activeBadgeTheft.goose) {
    const bp = currentPos(activeBadgeTheft.goose);
    if (isBadgeChaseTap(pt, bp, isEmpty, BADGE_CHASE_RADIUS, STARTLE_RADIUS, s.scale)) {
      crumbPendingTok++; crumbWaiting = false;
      dropAndReturnBadge(activeBadgeTheft, pt);
      return;
    }
  }

  // 2. Cancel any running peck prank immediately; then react normally.
  for (const g of geese) {
    if (g.act && g.act.type === "peck") cancelAct(g, "tap");
  }
  cancelMischiefTimer();
  scheduleMischief();

  if (!canReactOnHome()) return;

  // 3. Check startle hit on a goose.
  const hit = s.react ? hitTestGoose(pt, geese.map(g => (!g.dead && g.walkState === "idle" ? currentPos(g) : null)), s.scale, STARTLE_RADIUS) : null;
  if (hit) {
    crumbPendingTok++; crumbWaiting = false;
    const g = geese[hit.index];
    if (g && (!g.act || g.act.type !== "badge")) runStartleAct(g, pt);
    return;
  }

  // 4. Look reaction for nearest idle goose (and sometimes a second goose glances).
  if (s.react) {
    const candidates = geese.filter(g => !g.dead && g.walkState === "idle" && (!g.act || g.act.type === "look"));
    if (candidates.length) {
      const idx = nearestIndices(candidates.map(g => currentPos(g)), pt, 2);
      runLookAct(candidates[idx[0]], pt, false);
      if (idx.length > 1 && Math.random() < 0.35) runLookAct(candidates[idx[1]], pt, true);
    }
  }

  // 5. Empty wallpaper crumb with 0.35 s double-tap suppression.
  if (s.crumb && isEmpty) {
    if (crumbWaiting || now - lastEmptyTapAt < DOUBLE_TAP_WINDOW * 1000) {
      crumbPendingTok++; crumbWaiting = false;
      lastEmptyTapAt = now;
      return;
    }
    lastEmptyTapAt = now;
    crumbWaiting = true;
    const tok = ++crumbPendingTok;
    const dropPt = [pt[0], pt[1]];
    after(DOUBLE_TAP_WINDOW, () => {
      if (tok !== crumbPendingTok) return;
      crumbWaiting = false;
      spawnCrumb(dropPt);
    });
  }
}

// ==========================================
// In-app Peeking
// ==========================================
function cancelPeekTimer() { peekTok++; peekScheduled = false; }
function endPeek(reason) {
  peekTok++; peekScheduled = false;
  if (!peekActive) return;
  peekActive = false;
  if (peekGoose) {
    const g = peekGoose; peekGoose = null;
    noAnim(() => { g.root.removeAllAnimations(); g.wobble.removeAllAnimations(); });
    g.act = null;
  }
  noAnim(() => { for (const g of geese) g.root.setHidden_(false); });
  if (reason !== "walkIn" && (vanished || !displayActive() || isLocked())) showWin(false);
}
function isPeekEligible(s) {
  if (!on || !ui || !s.peek || s.inapp !== INAPP_FADE) return false;
  if (!vanished || !displayActive() || isLocked() || envMode() !== 3 || lpmPaused(s)) return false;
  if (switcherCoord && ask(switcherCoord, "isAnySwitcherVisible")) return false;
  return geese.length > 0;
}
function schedulePeek(first) {
  cancelPeekTimer();
  const s = settings();
  if (!on || !s.peek || s.inapp !== INAPP_FADE || !vanished || !displayActive() || isLocked() || envMode() !== 3 || lpmPaused(s)) return;
  const elapsed = appEnteredAt > 0 ? (Date.now() - appEnteredAt) / 1000 : 0;
  let wait = peekPause(s.peeksecs, !!first);
  if (first && elapsed < 10) wait = Math.max(wait, 10 - elapsed);
  const tok = peekTok;
  peekScheduled = true;
  after(wait, () => {
    if (tok !== peekTok) return;
    peekScheduled = false;
    const cs = settings();
    if (!isPeekEligible(cs)) {
      if (on && cs.peek && cs.inapp === INAPP_FADE && vanished && displayActive() && !isLocked() && envMode() === 3 && !lpmPaused(cs)) schedulePeek(false);
      return;
    }
    startPeek(cs, tok);
  });
}
function startPeek(s, tok) {
  if (!isPeekEligible(s) || peekActive) return;
  const pool = geese.filter(g => !g.dead);
  if (!pool.length) return;
  let g = pool[Math.min(pool.length - 1, Math.floor(Math.random() * pool.length))];
  if (pool.length > 1 && g.index === peekPrevIdx) g = pool[(pool.indexOf(g) + 1) % pool.length];
  peekPrevIdx = g.index;
  const spot = pickPeekSpot(sw, sh, s.scale, peekPrevEdge, peekPrevPos);
  peekPrevEdge = spot.edge; peekPrevPos = spot.peekPos;

  peekActive = true; peekGoose = g;
  noAnim(() => {
    for (const o of geese) o.root.setHidden_(o !== g);
    g.root.setPosition_(spot.hiddenPos); g.root.setZPosition_(1000);
    setScaleIfChanged(g, s.scale);
  });
  g.pos = spot.hiddenPos;
  applyPose(g, spot.lookAngle, 0.4, false, s.fps);
  showWin(true);

  const slideIn = K.CABasicAnimation.animationWithKeyPath_("position");
  slideIn.setFromValue_(spot.hiddenPos); slideIn.setToValue_(spot.peekPos); slideIn.setDuration_(0.45);
  capAnim(slideIn, s.fps);
  noAnim(() => g.root.setPosition_(spot.peekPos));
  g.root.addAnimation_forKey_(slideIn, "pos");
  g.pos = spot.peekPos;

  const hold = rand(1.5, 3.0);
  after(0.5, () => {
    if (tok !== peekTok || !peekActive) return;
    playBlink(g);
    g.eyeL.addAnimation_forKey_(A.lookX, "look"); g.eyeR.addAnimation_forKey_(A.lookX, "look");
    if (Math.random() < 0.5) after(hold * 0.45, () => {
      if (tok !== peekTok || !peekActive) return;
      applyPose(g, Math.PI / 2, 0.35, true, s.fps);
      playBlink(g);
    });
  });
  after(0.45 + hold, () => {
    if (tok !== peekTok || !peekActive) return;
    const out = K.CABasicAnimation.animationWithKeyPath_("position");
    out.setFromValue_(g.pos); out.setToValue_(spot.hiddenPos); out.setDuration_(0.35);
    capAnim(out, s.fps);
    noAnim(() => g.root.setPosition_(spot.hiddenPos));
    g.root.addAnimation_forKey_(out, "pos");
    g.pos = spot.hiddenPos;
    after(0.4, () => {
      if (tok !== peekTok || !peekActive) return;
      endPeek("done");
      schedulePeek(false);
    });
  });
}

// ==========================================
// Phase & Lifecycle
// ==========================================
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
  cancelAllActs("stop");
  cancelMischiefTimer();
  legGen++; phaseTok++; fadeTok++;
  dropLayers(honks);
  if (fade) {
    fadeOutAndDrop(muds, s.fps);
    fadeOutAndDrop(notes, s.fps);
  } else {
    dropLayers(muds);
    dropLayers(notes);
  }
  for (const g of geese) { g.walkState = "idle"; freezeGoose(g, s.scale, shouldClamp); g.root.setHidden_(false); }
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
  noAnim(() => { for (const g of geese) g.root.setHidden_(false); });
  const myGen = legGen;
  for (let i = 0; i < geese.length; i++) {
    const g = geese[i];
    if (g.dead) continue;
    g.walkState = "idle";
    if (i === 0) nextLeg(g, myGen);
    else scheduleLeg(g, i * 0.25 + rand(0, 0.15), myGen, () => nextLeg(g, myGen));
  }
  const restDur = restDurationForState(s.rest, s.inapp, env.inAppNow);
  lastRestDur = restDur;
  if (restDur > 0) scheduleActiveEnd(s.active);
  if (env.atHome && !env.locked) scheduleMischief();
}

function checkAllOutside(tok) {
  if (tok !== visitTok || phase !== "leaving" || !on) return;
  if (geese.some(g => !g.dead && g.walkState !== "outside")) return;
  endVisit();
  vanished = true;
  stopAllAnimations(settings(), false, false);
  phase = "stopped";
  showWin(false);
  schedulePeek(true);
}

function walkOutGoose(g, s, myGen, tok) {
  if (tok !== visitTok || myGen !== legGen || phase !== "leaving" || !on || g.dead) return;
  if (g.walkState === "walkingOut" || g.walkState === "outside") return;
  cancelAct(g, "leave");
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
  const lt = bumpLeg(g);
  g.pos = [from[0], from[1]];
  g.walkState = "walkingIn";
  const to = pickTarget(from, sw, sh, s.scale);
  const dur = walkDuration(curveLen(from, makeCurve(from, to, 0), to), s.speed, 0.6, MAX_WALK_DUR);
  moveLeg(g, to, dur, false, false, s.scale, s.fps, null, null);
  after(dur + 0.05, () => {
    if (myGen !== legGen || lt !== g.legTok || phase !== "active" || !on || g.dead || g.act) return;
    g.walkState = "idle";
    nextLeg(g, myGen);
  });
}

function enterWalkingIn(s, env) {
  endPeek("walkIn");
  phase = "active";
  legGen++; phaseTok++;
  showWin(true);
  const myGen = legGen;
  for (let i = 0; i < geese.length; i++) {
    const g = geese[i];
    if (g.dead) continue;
    freezeGoose(g, s.scale, false);
    g.root.setHidden_(false);
    const startPos = pickEdgePoint(sw, sh, s.scale);
    noAnim(() => {
      g.root.setPosition_(startPos);
      g.root.setZPosition_(startPos[1]);
      setScaleIfChanged(g, s.scale);
    });
    g.pos = startPos;
    g.walkState = "waitingIn";
    const lt = bumpLeg(g);
    const delay = i === 0 ? rand(0, 0.15) : rand(0.1, EXIT_STAGGER);
    after(delay, () => {
      if (myGen !== legGen || lt !== g.legTok || phase !== "active" || !on || g.dead || g.walkState !== "waitingIn") return;
      walkInGoose(g, settings(), myGen, g.pos);
    });
  }
  const restDur = restDurationForState(s.rest, s.inapp, env.inAppNow);
  lastRestDur = restDur;
  if (restDur > 0) scheduleActiveEnd(s.active);
  if (env.atHome && !env.locked) { invalidateIconCache(); scheduleMischief(); }
}

function turnBackIn(s, env) {
  phase = "active";
  legGen++; phaseTok++;
  showWin(true);
  const myGen = legGen;
  for (let i = 0; i < geese.length; i++) {
    const g = geese[i];
    if (g.dead) continue;
    g.root.setHidden_(false);
    if (g.walkState === "outside" || g.walkState === "waitingIn") {
      const startPos = g.walkState === "outside" ? pickEdgePoint(sw, sh, s.scale) : g.pos;
      freezeGoose(g, s.scale, false);
      noAnim(() => { g.root.setPosition_(startPos); g.root.setZPosition_(startPos[1]); });
      g.pos = startPos;
      g.walkState = "waitingIn";
      const lt = bumpLeg(g);
      const delay = i === 0 ? rand(0, 0.15) : rand(0.1, EXIT_STAGGER);
      after(delay, () => {
        if (myGen !== legGen || lt !== g.legTok || phase !== "active" || !on || g.dead || g.walkState !== "waitingIn") return;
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
  if (env.atHome && !env.locked) { invalidateIconCache(); scheduleMischief(); }
}

function beginLeaving(s, tok) {
  cancelAllActs("leave");
  cancelMischiefTimer();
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
  cancelAllActs("orient");
  invalidateIconCache();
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
      const lt = bumpLeg(g);
      const delay = rand(0, EXIT_STAGGER);
      after(delay, () => {
        if (myGen !== legGen || lt !== g.legTok || phase !== "active" || !on || g.dead || g.walkState !== "waitingIn") return;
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
  if (!s.crumb) clearAllCrumbs();
  if (!s.badge && activeBadgeTheft) cancelBadgeTheft("pref");
  if (!s.peck) for (const g of geese) if (g.act && g.act.type === "peck") cancelAct(g, "pref");
  if (!s.react) for (const g of geese) if (g.act && (g.act.type === "look" || g.act.type === "startle" || g.act.type === "cross" || g.act.type === "skid")) cancelAct(g, "pref");
  const prevFps = curFps;
  if (s.fps !== prevFps) applyFpsTemplates(s.fps);
  noAnim(() => {
    while (geese.length > s.count) {
      const g = geese.pop();
      cancelAct(g, "count");
      g.dead = true; g.root.removeFromSuperlayer();
    }
  });
  while (geese.length < s.count) {
    const g = buildGoose(geese.length); g.pos = [rand(48, Math.max(49, sw - 48)), rand(TOP_SAFE + 60, Math.max(TOP_SAFE + 61, sh - 100))];
    applyPose(g, rand(0, Math.PI * 2), 0, false, s.fps);
    noAnim(() => { g.root.setPosition_(g.pos); g.root.setZPosition_(g.pos[1]); setScaleIfChanged(g, s.scale); });
    paintGoose(g, s.colors); noAnim(() => ui.gooseLayer.addSublayer_(g.root)); geese.push(g);
    if (!deferStart && phase === "active") scheduleLeg(g, rand(0.15, 0.9), legGen, () => nextLeg(g, legGen));
  }
  for (const g of geese) {
    paintGoose(g, s.colors);
    if (g.lastScale !== s.scale) noAnim(() => setScaleIfChanged(g, s.scale));
    if (s.fps !== prevFps && (g.gait === "walk" || g.gait === "run")) setGait(g, g.gait, true);
  }
}

function clearAll() {
  cancelAllActs("clear");
  cancelMischiefTimer();
  legGen++; phaseTok++; fadeTok++; phase = "stopped";
  noAnim(() => {
    for (const g of geese) { g.dead = true; g.root.removeFromSuperlayer(); }
  });
  geese = []; dropLayers(muds); dropLayers(notes); dropLayers(honks); dropLayers(fxTemps);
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

function detachTapRec() {
  if (homeRec && homeHost) try { homeHost.removeGestureRecognizer_(homeRec); } catch (_) {}
  homeRec = null; homeHost = null;
}
function syncTapRec(want) {
  if (!want || !hooksInstalled || !K || !K.UITapGestureRecognizer || !cls(TARGET_CLS)) { detachTapRec(); return; }
  const win = findWindow("SBHomeScreenWindow");
  if (!win) { detachTapRec(); return; }
  if (homeRec && same(homeHost, win)) return;
  detachTapRec();
  if (!tapTarget) tapTarget = cls(TARGET_CLS).alloc().init();
  const tap = K.UITapGestureRecognizer.alloc().initWithTarget_action_(tapTarget, TARGET_SEL);
  tap.setNumberOfTouchesRequired_(1); tap.setNumberOfTapsRequired_(1);
  tap.setCancelsTouchesInView_(false); tap.setDelaysTouchesBegan_(false); tap.setDelaysTouchesEnded_(false);
  win.addGestureRecognizer_(tap);
  homeRec = tap; homeHost = win;
}

function evaluate(reason) {
  try {
    if (!on) { detachTapRec(); endVisit(); vanished = false; needWalkIn = false; clearAll(); showWin(false); return; }
    if (!ensureOverlay()) return;
    const s = settings();
    syncTapRec(true);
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
    if (reason === "app" && env0.atHome) invalidateIconCache();
    if (env0.inAppNow && appEnteredAt === 0) appEnteredAt = Date.now();
    if (!env0.inAppNow) appEnteredAt = 0;
    if (vanished && env0.atHome && !env0.locked) { vanished = false; needWalkIn = true; }
    const env = readEnv(), mode = computeMode(s, env);
    if (mode === "hidden") {
      if (vanished && env.inAppNow && s.inapp === INAPP_FADE && s.peek && env.screenActive && !env.locked && !lpmPaused(s)) {
        if (!peekActive && !peekScheduled) schedulePeek(true);
      } else {
        endPeek("hidden");
      }
      if (!env.inAppNow || env.locked || !env.screenActive || lpmPaused(s)) endPeek("hidden");
      const wasEnteringOrLeaving = phase === "leaving" || geese.some(g => g.walkState === "waitingIn" || g.walkState === "walkingIn" || g.walkState === "outside");
      if (s.inapp === INAPP_HIDE && env.inAppNow && !env.locked && env.screenActive) needWalkIn = true;
      else if (!vanished && wasEnteringOrLeaving) needWalkIn = true;
      endVisit();
      if (phase !== "stopped" || (!winHidden && !peekActive)) { stopAllAnimations(s, false, true); phase = "stopped"; if (!peekActive) showWin(false); }
      return;
    }
    if (peekActive && (env.atHome || env.locked || !env.screenActive || lpmPaused(s) || !s.peek || s.inapp !== INAPP_FADE)) {
      endPeek("state");
    }
    if (reason === "pref" && activeBadgeTheft) cancelBadgeTheft("pref");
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
      cancelMischiefTimer();
      cancelRunningPranks("app");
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
      if (s.mischief <= 0 || (!s.peck && !s.badge)) { cancelMischiefTimer(); cancelRunningPranks("pref"); }
      else if (env.atHome && !env.locked) scheduleMischief();
      if (!s.peek || s.inapp !== INAPP_FADE) endPeek("pref");
    } else if (reason === "app" && env.atHome && !env.locked) {
      scheduleMischief();
    }
  } catch (e) { log("Goose:", String(e)); }
}

const queueEnv = reason => {
  if (!on || envQueued) return;
  envQueued = true;
  after(0.05, () => { envQueued = false; evaluate(reason); });
};

function recordLastAppFromTransition(ctx) {
  try {
    const fromState = ask(ctx, "fromLayoutState");
    const toState = ask(ctx, "toLayoutState");
    const fromMode = fromState && has(fromState, "unlockedEnvironmentMode") ? Number(fromState.unlockedEnvironmentMode()) : 0;
    const toMode = toState && has(toState, "unlockedEnvironmentMode") ? Number(toState.unlockedEnvironmentMode()) : 0;
    if (toMode === 3 && fromMode !== 3) appEnteredAt = Date.now();
    if (toMode === 1) appEnteredAt = 0;
    if (fromMode === 3 && has(fromState, "elementWithRole:")) {
      const el = fromState.elementWithRole_(1);
      const ent = ask(el, "workspaceEntity");
      const ase = ask(ent, "applicationSceneEntity");
      const appObj = ask(ase, "application");
      const bid = appObj && has(appObj, "bundleIdentifier") ? String(appObj.bundleIdentifier() || "") : "";
      if (bid && bid !== "null") lastUsedBid = bid;
    }
  } catch (_) {}
}

function installHooks() {
  if (typeof hook !== "function" || hooksInstalled) return;
  hooksInstalled = true;
  if (classHas("SBBacklightController", "_notifyObserversDidTransitionToBacklightState:source:")) {
    hook("SBBacklightController", "_notifyObserversDidTransitionToBacklightState:source:", (self, orig, st, src) => {
      orig(st, src);
      try { if (on) queueEnv("backlight"); } catch (_) {}
    });
  } else log("Goose: SBBacklightController backlight hook unavailable");
  if (classHas("SBLockScreenManager", "_setUILocked:")) {
    hook("SBLockScreenManager", "_setUILocked:", (self, orig, locked) => {
      orig(locked);
      try {
        if (locked) { cancelAllActs("lock"); cancelMischiefTimer(); endPeek("lock"); }
        if (on) queueEnv("lock");
      } catch (_) {}
    });
  } else log("Goose: SBLockScreenManager lock hook unavailable");
  if (classHas("SBSwitcherController", "layoutStateTransitionCoordinator:transitionDidEndWithTransitionContext:")) {
    hook("SBSwitcherController", "layoutStateTransitionCoordinator:transitionDidEndWithTransitionContext:", (self, orig, coord, ctx) => {
      orig(coord, ctx);
      try {
        recordLastAppFromTransition(ctx);
        if (activeBadgeTheft) cancelBadgeTheft("app");
        if (on) queueEnv("app");
      } catch (_) {}
    });
  } else log("Goose: SBSwitcherController transition hook unavailable");
  if (classHas("SBSwitcherController", "_updateContentViewInterfaceOrientation:")) {
    hook("SBSwitcherController", "_updateContentViewInterfaceOrientation:", (self, orig, ori) => {
      orig(ori);
      try { if (on) queueEnv("orient"); } catch (_) {}
    });
  } else log("Goose: SBSwitcherController orientation hook unavailable");

  // Passive tap gesture target (distinct from TapLock and Gravity).
  if (classHas(TARGET_CLS, TARGET_SEL)) {
    hook(TARGET_CLS, TARGET_SEL, (self, orig) => {
      if (tapTarget && same(self, tapTarget)) {
        try { if (on && homeRec) handleHomeTap(homeRec); } catch (e) { log("Goose: tap", String(e)); }
        return;
      }
      orig();
    });
  } else log("Goose: gesture target unavailable:", TARGET_CLS, TARGET_SEL);

  // Page-change begin/end callbacks (no per-frame scroll ticks).
  // SBIconListPageControl setCurrentPage: fires mid-slide once the target page dot changes (earlier than DidEndScrolling).
  if (classHas("SBIconListPageControl", "setCurrentPage:")) {
    hook("SBIconListPageControl", "setCurrentPage:", (self, orig, pageIdx) => {
      const idx = Number(pageIdx);
      orig(pageIdx);
      try {
        if (!on || !rootFolderCtrl) return;
        const rfv = ask(rootFolderCtrl, "rootFolderView");
        const pc = ask(rfv, "pageControl");
        if (!pc || !same(self, pc)) return;
        const prev = lastPageDot;
        lastPageDot = idx;
        if (prev === null || !Number.isFinite(prev) || !Number.isFinite(idx) || idx === prev) return;
        if (!isHomeEligible()) return;
        skidFiredForScroll = true;
        cancelRunningPranks("page");
        invalidateIconCache();
        const dir = idx > prev ? -1 : 1;
        after(0.01, () => {
          try { if (on) triggerSkid(dir); } catch (e) { log("Goose: skid", String(e)); }
        });
      } catch (e) { log("Goose: pageDot", String(e)); }
    });
  } else log("Goose: SBIconListPageControl setCurrentPage: unavailable");
  if (classHas("SBRootFolderController", "folderViewWillBeginScrolling:")) {
    hook("SBRootFolderController", "folderViewWillBeginScrolling:", (self, orig, fv) => {
      orig(fv);
      try {
        if (!on) return;
        scrollStartPage = Number(ask(self, "currentPageIndex"));
        const rfv = ask(self, "rootFolderView");
        const pc = ask(rfv, "pageControl");
        if (pc && has(pc, "currentPage")) lastPageDot = Number(pc.currentPage());
        skidFiredForScroll = false;
        lastTouchAt = Date.now();
        crumbPendingTok++;
        crumbWaiting = false;
        cancelRunningPranks("page");
        cancelMischiefTimer();
      } catch (e) { log("Goose: pageBegin", String(e)); }
    });
  } else log("Goose: SBRootFolderController folderViewWillBeginScrolling: unavailable");
  if (classHas("SBRootFolderController", "folderViewDidEndScrolling:")) {
    hook("SBRootFolderController", "folderViewDidEndScrolling:", (self, orig, fv) => {
      orig(fv);
      try {
        if (!on) return;
        const start = scrollStartPage;
        const alreadySkidded = skidFiredForScroll;
        scrollStartPage = null;
        skidFiredForScroll = false;
        const newPage = Number(ask(self, "currentPageIndex"));
        const rfv = ask(self, "rootFolderView");
        const pc = ask(rfv, "pageControl");
        if (pc && has(pc, "currentPage")) lastPageDot = Number(pc.currentPage());
        invalidateIconCache();
        if (!alreadySkidded && Number.isFinite(start) && Number.isFinite(newPage) && newPage !== start) {
          cancelRunningPranks("page");
          const dir = newPage > start ? -1 : 1;
          after(0.02, () => {
            try { if (on) triggerSkid(dir); } catch (e) { log("Goose: skid", String(e)); }
          });
        }
        scheduleMischief();
      } catch (e) { log("Goose: pageEnd", String(e)); }
    });
  } else log("Goose: SBRootFolderController folderViewDidEndScrolling: unavailable");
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
