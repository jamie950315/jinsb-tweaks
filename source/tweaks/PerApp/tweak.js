// PerApp for jinsb, iOS 27: per-app auto-lock disable, orientation lock, and media volume.
// Everything acquired is restored on exit, lock, switch off, or error.
const VERSION = "0.1.0", TAG = "PerApp:", WINDOW_LEVEL = 100000000, VOL_TOL = 0.02;
const HUD_ANIM = "perapp.hud", HUD_HOLD = 1.2, HUD_H = 36;
const has = (o, sel) => !!o && !!o.respondsToSelector_(sel);
const classHas = (n, sel) => { const c = cls(n); return !!c && !!c.instancesRespondToSelector_(sel); };
const clamp = (v, lo, hi, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb; };
const warned = new Set();
const warnOnce = (k, msg) => { if (!warned.has(k)) { warned.add(k); log(TAG, msg); } };

// ---- Pure parsing, matching, and HUD helpers (tested in test/perapp.js) ----
function splitList(text) { return String(text || "").split(/[,，、]/).map(s => s.trim()).filter(Boolean); }
function parseAppList(text) {
  const seen = new Set(), out = [];
  for (const raw of splitList(text)) {
    const key = raw.toLowerCase();
    if (!seen.has(key)) { seen.add(key); out.push({ key, raw }); }
  }
  return out;
}
function parseVolumeMap(text) {
  const byKey = new Map(), invalid = [];
  for (const raw of splitList(text)) {
    const idx = raw.search(/[=＝]/);
    if (idx <= 0) { invalid.push(raw); continue; }
    const name = raw.slice(0, idx).trim();
    const numStr = raw.slice(idx + 1).trim().replace(/[%％]\s*$/, "").trim();
    const num = numStr === "" ? NaN : Number(numStr);
    if (!name || !Number.isFinite(num)) { invalid.push(raw); continue; }
    byKey.set(name.toLowerCase(), { key: name.toLowerCase(), raw: name, volume: Math.round(clamp(num, 0, 100, 0)) });
  }
  return { entries: Array.from(byKey.values()), invalid };
}
function matchApp(queryKey, apps) {
  if (!queryKey || !apps || !apps.length) return null;
  let hiddenHit = null;
  for (let i = 0; i < apps.length; i++) if (apps[i].idLower === queryKey) return apps[i].id;
  for (let i = 0; i < apps.length; i++) {
    if (apps[i].nameLower !== queryKey) continue;
    if (!apps[i].hidden) return apps[i].id; // Prefer real user apps over hidden view services (e.g. SafariViewService).
    if (!hiddenHit) hiddenHit = apps[i].id;
  }
  return hiddenHit;
}
function resolveRules(prefs, apps) {
  const awake = new Set(), portrait = new Set(), landscape = new Set(), volumes = new Map(), unmatched = [];
  const fill = (text, target) => {
    for (const item of parseAppList(text)) {
      const id = matchApp(item.key, apps);
      if (id) target.add(id); else unmatched.push(item.raw);
    }
  };
  fill(prefs.awake, awake); fill(prefs.portrait, portrait); fill(prefs.landscape, landscape);
  const vm = parseVolumeMap(prefs.volume);
  for (const item of vm.entries) {
    const id = matchApp(item.key, apps);
    if (id) volumes.set(id, item.volume); else unmatched.push(item.raw);
  }
  for (const bad of vm.invalid) unmatched.push(bad);
  return { awake, portrait, landscape, volumes, unmatched };
}
function hudSpec(a) {
  const parts = []; let symbol = null, color = null;
  if (a.awake) { parts.push("保持亮著"); symbol = "sun.max.fill"; color = [1, 0.84, 0.04, 1]; }
  if (a.lock === "portrait") { parts.push("鎖定直向"); if (!symbol) { symbol = "lock.rotation"; color = [0.39, 0.82, 1, 1]; } }
  else if (a.lock === "landscape") { parts.push("允許旋轉"); if (!symbol) { symbol = "lock.open.rotation"; color = [0.39, 0.82, 1, 1]; } }
  if (a.volume !== null && a.volume !== undefined) {
    parts.push("音量 " + a.volume + "%");
    if (!symbol) { symbol = "speaker.wave.2.fill"; color = [0.19, 0.82, 0.35, 1]; }
  }
  return parts.length ? { symbol, color, text: parts.join(" · ") } : null;
}
function shouldKeepAwake(isAwakeApp, chargingOnly, charging, timedOut, locked) { return !!isAwakeApp && !locked && !timedOut && (!chargingOnly || !!charging); }

// ---- Runtime ----
const cfg = () => ({
  awake: String(pref("awake") || ""), portrait: String(pref("portrait") || ""),
  landscape: String(pref("landscape") || ""), volume: String(pref("volume") || ""),
  charging: !!pref("charging"), minutes: clamp(pref("minutes"), 0, 120, 0), hud: pref("hud") !== false,
});
let on = true, rules = { awake: new Set(), portrait: new Set(), landscape: new Set(), volumes: new Map(), unmatched: [] };
let appCatalog = [], catalogReady = false, rulesDirty = true, frontBundle = null;
let awakeAssertion = null, awakeTimerTok = 0, awakeTimedOut = false, awakeLimitMin = 0;
let lockOverride = null, applyingLock = false, volOverride = null, hudObj = null, hudTok = 0;
let lockMgr = null, idleCoord = null, appObj = null, orientMgr = null, chargeCtrl = null, volCtrl = null;
const colorCache = new Map();
function color(key, r, g, b, a) {
  let e = colorCache.get(key);
  if (!e) { const ui = cls("UIColor").colorWithRed_green_blue_alpha_(r, g, b, a); e = { ui, ptr: ui.CGColor() }; colorCache.set(key, e); }
  return e;
}
const sbApp = () => appObj || (appObj = cls("UIApplication").sharedApplication());
const getLockMgr = () => lockMgr || (lockMgr = has(cls("SBLockScreenManager"), "sharedInstance") ? cls("SBLockScreenManager").sharedInstance() : null);
const getOrientMgr = () => orientMgr || (orientMgr = has(cls("SBOrientationLockManager"), "sharedInstance") ? cls("SBOrientationLockManager").sharedInstance() : null);
const getChargeCtrl = () => chargeCtrl || (chargeCtrl = has(sbApp(), "chargingController") ? sbApp().chargingController() : null);
const getVolCtrl = () => volCtrl || (volCtrl = has(sbApp(), "volumeControl") ? sbApp().volumeControl() : null);
const isLocked = () => { const m = getLockMgr(); return has(m, "isUILocked") && !!m.isUILocked(); };
const isScreenOn = () => { const c = cls("SBBacklightController"), b = has(c, "sharedInstanceForMainDisplayIfExists") ? c.sharedInstanceForMainDisplayIfExists() : null; return !has(b, "screenIsOn") || !!b.screenIsOn(); };
const isCharging = () => { const cc = getChargeCtrl(); return (has(cc, "isOnAC") && !!cc.isOnAC()) || (has(cc, "isBatteryCharging") && !!cc.isBatteryCharging()); };
function getIdleCoord() {
  if (idleCoord) return idleCoord;
  const m = getLockMgr(), ws = cls("SBMainWorkspace");
  if (has(m, "idleTimerGlobalCoordinator")) idleCoord = m.idleTimerGlobalCoordinator();
  if (!idleCoord && has(ws, "sharedInstance")) { const inst = ws.sharedInstance(); if (has(inst, "idleTimerCoordinator")) idleCoord = inst.idleTimerCoordinator(); }
  return idleCoord;
}
function readVolume() {
  const vc = getVolCtrl(); if (!has(vc, "_getMediaVolumeForIAP")) return null;
  const v = Number(vc._getMediaVolumeForIAP()); return Number.isFinite(v) && v >= 0 && v <= 1 ? v : null;
}
function writeVolume(v) {
  const vc = getVolCtrl(); if (!has(vc, "setVolume:forCategory:")) return false;
  vc.setVolume_forCategory_(clamp(v, 0, 1, 0), "Audio/Video"); return true;
}
function loadCatalog() {
  const out = [], ac = cls("SBApplicationController");
  const inst = has(ac, "sharedInstanceIfExists") ? ac.sharedInstanceIfExists() : (has(ac, "sharedInstance") ? ac.sharedInstance() : null);
  const all = has(inst, "allApplications") ? inst.allApplications() : null;
  if (all && all.length) for (let i = 0; i < all.length; i++) {
    const a = all[i], id = has(a, "bundleIdentifier") ? String(a.bundleIdentifier() || "") : "";
    if (!id) continue;
    const nm = has(a, "displayName") ? String(a.displayName() || "").trim() : "";
    const info = has(a, "info") ? a.info() : null;
    out.push({ id, idLower: id.toLowerCase(), nameLower: nm.toLowerCase(), hidden: !!(info && has(info, "hasHiddenTag") && info.hasHiddenTag()) });
  }
  appCatalog = out; catalogReady = out.length > 0;
}
function refreshRules(forceCatalog) {
  const c = cfg();
  if (!(c.awake.trim() || c.portrait.trim() || c.landscape.trim() || c.volume.trim())) {
    rules = { awake: new Set(), portrait: new Set(), landscape: new Set(), volumes: new Map(), unmatched: [] };
    rulesDirty = false; return c;
  }
  if (!catalogReady || forceCatalog) loadCatalog();
  rules = resolveRules(c, appCatalog); rulesDirty = false;
  for (const name of rules.unmatched) warnOnce("unmatched:" + name.toLowerCase(), "no app matched '" + name + "'");
  return c;
}

// ---- Safety-first acquire / restore ----
function armAwakeTimer(minutes) {
  awakeLimitMin = minutes; awakeTimerTok++;
  if (minutes > 0) { const t = awakeTimerTok; after(minutes * 60, () => { if (t === awakeTimerTok) { awakeTimedOut = true; releaseAwake(); } }); }
}
function releaseAwake() {
  awakeTimerTok++; if (!awakeAssertion) return;
  const a = awakeAssertion; awakeAssertion = null;
  try { if (has(a, "invalidate")) a.invalidate(); } catch (e) { warnOnce("awake-rel", String(e)); }
}
function acquireAwake(minutes) {
  if (awakeAssertion) { if (awakeLimitMin !== minutes) armAwakeTimer(minutes); return false; }
  const coord = getIdleCoord();
  if (!has(coord, "acquireIdleTimerDisableAssertionForReason:")) { warnOnce("idle-api", "idle timer assertion unavailable"); return false; }
  const a = coord.acquireIdleTimerDisableAssertionForReason_("PerApp");
  if (!a) return false;
  awakeAssertion = a; armAwakeTimer(minutes); return true;
}
function restoreLock() {
  if (!lockOverride) return;
  const s = lockOverride; lockOverride = null;
  const mgr = getOrientMgr(); if (!mgr) return;
  applyingLock = true;
  try { if (s.savedLocked) { if (has(mgr, "lock:")) mgr.lock_(s.savedOrientation || 1); } else if (has(mgr, "unlock")) mgr.unlock(); }
  catch (e) { warnOnce("lock-res", String(e)); } finally { applyingLock = false; }
}
function applyLockMode(mode) {
  const mgr = getOrientMgr();
  if (!mgr || !has(mgr, "isUserLocked")) { warnOnce("orient-api", "SBOrientationLockManager unavailable"); return false; }
  const curLocked = !!mgr.isUserLocked(), curOri = has(mgr, "userLockOrientation") ? Number(mgr.userLockOrientation()) || 1 : 1;
  if (!mode) { restoreLock(); return false; }
  const wantLocked = mode === "portrait";
  if (wantLocked ? (curLocked && curOri === 1) : !curLocked) {
    if (lockOverride && lockOverride.mode !== mode) lockOverride.mode = mode;
    return false;
  }
  if (!lockOverride) lockOverride = { mode, savedLocked: curLocked, savedOrientation: curOri };
  else lockOverride.mode = mode;
  applyingLock = true;
  try { if (wantLocked) mgr.lock_(1); else mgr.unlock(); return true; }
  catch (e) { warnOnce("lock-set", String(e)); lockOverride = null; return false; } finally { applyingLock = false; }
}
function restoreVolume() {
  if (!volOverride) return;
  const s = volOverride; volOverride = null;
  try { const cur = readVolume(); if (cur !== null && Math.abs(cur - s.applied) <= VOL_TOL) writeVolume(s.saved); }
  catch (e) { warnOnce("vol-res", String(e)); }
}
function applyVolume(pct) {
  if (pct === null || pct === undefined) { restoreVolume(); return false; }
  const target = clamp(pct / 100, 0, 1, 0);
  try {
    const cur = readVolume(); if (cur === null) { warnOnce("vol-api", "media volume unavailable"); return false; }
    if (!volOverride) volOverride = { saved: cur, applied: target }; else volOverride.applied = target;
    if (Math.abs(cur - target) > VOL_TOL) { writeVolume(target); return true; }
    return false;
  } catch (e) { warnOnce("vol-set", String(e)); volOverride = null; return false; }
}
function releaseAll() { releaseAwake(); restoreLock(); restoreVolume(); hideHud(); }

// ---- Pass-through HUD pill below Dynamic Island ----
function findScene() {
  const a = sbApp();
  if (has(a, "windowSceneManager")) { const s = a.windowSceneManager().embeddedDisplayWindowScene(); if (s) return s; }
  const raw = a.connectedScenes(), scenes = has(raw, "allObjects") ? raw.allObjects() : raw;
  let best = null, score = -1;
  if (scenes) for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i]; if (!s.isKindOfClass_(cls("UIWindowScene"))) continue;
    const sc = (Number(s.activationState()) === 0 ? 1 : 0) + (String(s.session().role()) === "UIWindowSceneSessionRoleApplication" ? 2 : 0);
    if (sc > score) { score = sc; best = s; }
  }
  return best;
}
function ensureHud() {
  if (hudObj) return hudObj;
  const scene = findScene(); if (!scene) return null;
  const b = scene.screen().bounds(), W = Number(b[2]), H = Number(b[3]);
  const PassWin = cls("SBFTouchPassThroughWindow");
  const win = PassWin && classHas("SBFTouchPassThroughWindow", "initWithWindowScene:role:debugName:")
    ? PassWin.alloc().initWithWindowScene_role_debugName_(scene, null, "PerApp")
    : cls("UIWindow").alloc().initWithWindowScene_(scene);
  win.setFrame_([0, 0, W, H]); win.setWindowLevel_(WINDOW_LEVEL);
  win.setBackgroundColor_(cls("UIColor").clearColor());
  win.setUserInteractionEnabled_(false); win.layer().setAllowsHitTesting_(false);
  const vc = cls("UIViewController").alloc().init();
  vc.view().setBackgroundColor_(cls("UIColor").clearColor()); vc.view().setUserInteractionEnabled_(false);
  win.setRootViewController_(vc); win.setHidden_(true); whenGone(win, "setHidden:", 1);
  const pill = cls("UIView").alloc().initWithFrame_([0, 0, 120, HUD_H]);
  pill.setUserInteractionEnabled_(false);
  const pl = pill.layer();
  pl.setCornerRadius_(HUD_H / 2); pl.setCornerCurve_("continuous");
  pl.setBorderWidth_(0.75); pl.setBorderColor_(color("bd", 1, 1, 1, 0.22).ptr);
  pl.setShadowColor_(color("sh", 0, 0, 0, 1).ptr);
  pl.setShadowOpacity_(0.35); pl.setShadowOffset_([0, 6]); pl.setShadowRadius_(14);
  const blur = cls("UIVisualEffectView").alloc().initWithEffect_(cls("UIBlurEffect").effectWithStyle_(2));
  blur.setClipsToBounds_(true); blur.layer().setCornerRadius_(HUD_H / 2); blur.layer().setCornerCurve_("continuous");
  blur.setBackgroundColor_(color("tint", 0.08, 0.08, 0.1, 0.44).ui);
  const icon = cls("UIImageView").alloc().initWithFrame_([14, 9, 18, 18]); icon.setContentMode_(1);
  const label = cls("UILabel").alloc().initWithFrame_([38, 0, 80, HUD_H]);
  label.setFont_(cls("UIFont").systemFontOfSize_weight_(13, 0.23));
  label.setTextColor_(color("fg", 1, 1, 1, 0.96).ui); label.setNumberOfLines_(1);
  pill.addSubview_(blur); pill.addSubview_(icon); pill.addSubview_(label); vc.view().addSubview_(pill);
  return (hudObj = { win, vc, pill, blur, icon, label, W, H });
}
function hideHud() {
  hudTok++; if (!hudObj) return;
  try { hudObj.pill.layer().removeAnimationForKey_(HUD_ANIM); hudObj.win.setHidden_(true); } catch (_) {}
}
function showHud(spec) {
  if (!spec || !isScreenOn() || isLocked()) return;
  const h = ensureHud(); if (!h) return;
  const UIImg = cls("UIImage"), Cfg = cls("UIImageSymbolConfiguration");
  const scfg = Cfg && has(Cfg, "configurationWithPointSize:weight:") ? Cfg.configurationWithPointSize_weight_(14, 6) : null;
  h.icon.setImage_(scfg && has(UIImg, "systemImageNamed:withConfiguration:") ? UIImg.systemImageNamed_withConfiguration_(spec.symbol, scfg) : UIImg.systemImageNamed_(spec.symbol));
  h.icon.setTintColor_(color("ic:" + spec.symbol, ...spec.color).ui);
  h.label.setText_(spec.text); h.label.sizeToFit();
  const lb = h.label.bounds(), tw = Math.ceil(Number(lb[2]) || 40), th = Math.ceil(Number(lb[3]) || 16);
  const pw = tw + 53, px = Math.round((h.W - pw) / 2); // 14 + 18 icon + 6 gap + text + 15.
  const py = Math.max(59, has(h.win, "safeAreaInsets") ? Number(h.win.safeAreaInsets()[0]) || 0 : 0) + 8;
  h.pill.setFrame_([px, py, pw, HUD_H]); h.blur.setFrame_([0, 0, pw, HUD_H]);
  h.icon.setFrame_([14, Math.round((HUD_H - 18) / 2), 18, 18]);
  h.label.setFrame_([38, Math.round((HUD_H - th) / 2), tw, th]);
  const pl = h.pill.layer(); pl.removeAnimationForKey_(HUD_ANIM);
  const kf = (k, vals, times) => { const a = cls("CAKeyframeAnimation").animationWithKeyPath_(k); a.setValues_(vals); a.setKeyTimes_(times); return a; };
  const grp = cls("CAAnimationGroup").animation();
  grp.setAnimations_([kf("opacity", [0, 1, 1, 0], [0, 0.14, 0.80, 1]), kf("transform.translation.y", [-10, 0, 0, -8], [0, 0.16, 0.80, 1]), kf("transform.scale", [0.93, 1, 1, 0.96], [0, 0.16, 0.80, 1])]);
  grp.setDuration_(HUD_HOLD); grp.setFillMode_("forwards"); grp.setRemovedOnCompletion_(false);
  h.win.setHidden_(false); pl.addAnimation_forKey_(grp, HUD_ANIM);
  const tok = ++hudTok;
  after(HUD_HOLD + 0.12, () => { if (tok === hudTok && hudObj) hudObj.win.setHidden_(true); });
}

// ---- Frontmost app transitions ----
function readFrontBundle(ctx) {
  const ls = ctx && has(ctx, "toLayoutState") ? ctx.toLayoutState() : null;
  if (!ls || (has(ls, "unlockedEnvironmentMode") && Number(ls.unlockedEnvironmentMode()) !== 3)) return null;
  const el = has(ls, "elementWithRole:") ? ls.elementWithRole_(1) : null;
  const ent = el && has(el, "workspaceEntity") ? el.workspaceEntity() : null;
  const appEnt = ent && has(ent, "applicationSceneEntity") ? ent.applicationSceneEntity() : null;
  const app = appEnt && has(appEnt, "application") ? appEnt.application() : null;
  return app && has(app, "bundleIdentifier") ? String(app.bundleIdentifier() || "") : null;
}
function evaluate(showBanner) {
  try {
    if (!on) return releaseAll();
    const c = rulesDirty ? refreshRules(false) : cfg(), locked = isLocked();
    if (locked || !frontBundle) return releaseAll();
    const id = frontBundle, awakeRule = rules.awake.has(id);
    const lockMode = rules.portrait.has(id) ? "portrait" : (rules.landscape.has(id) ? "landscape" : null);
    const volPct = rules.volumes.has(id) ? rules.volumes.get(id) : null;
    const wantAwake = shouldKeepAwake(awakeRule, c.charging, isCharging(), awakeTimedOut, locked);
    if (wantAwake) acquireAwake(c.minutes); else releaseAwake();
    if (lockMode) applyLockMode(lockMode); else restoreLock();
    if (volPct !== null) applyVolume(volPct); else restoreVolume();
    if (showBanner && c.hud) { const spec = hudSpec({ awake: wantAwake, lock: lockMode, volume: volPct }); if (spec) showHud(spec); }
  } catch (e) { warnOnce("eval", String(e)); releaseAll(); }
}
function onFrontChanged(bundle) {
  if (bundle === frontBundle) return;
  frontBundle = bundle || null; awakeTimedOut = false; evaluate(true);
}
if (typeof cls === "function" && cls("UIApplication")) {
  if (classHas("SBLayoutStateTransitionCoordinator", "endTransitionWithError:")) {
    hook("SBLayoutStateTransitionCoordinator", "endTransitionWithError:", (self, orig, err) => {
      let next;
      if (on) try { if (self.isTransitioning() && !err) next = readFrontBundle(self.transitionContext()); } catch (e) { warnOnce("trans", String(e)); }
      const r = orig(err);
      if (on && next !== undefined) after(0, () => onFrontChanged(next));
      return r;
    });
  } else warnOnce("hook-trans", "SBLayoutStateTransitionCoordinator endTransitionWithError: unavailable");
  if (classHas("SBLockScreenManager", "_setUILocked:")) hook("SBLockScreenManager", "_setUILocked:", (self, orig, v) => { orig(v); if (on) after(0.02, () => evaluate(false)); });
  if (classHas("SBOrientationLockManager", "lock:")) hook("SBOrientationLockManager", "lock:", (self, orig, ori) => { if (on && !applyingLock && lockOverride) lockOverride = null; return orig(ori); });
  if (classHas("SBOrientationLockManager", "unlock")) hook("SBOrientationLockManager", "unlock", (self, orig) => { if (on && !applyingLock && lockOverride) lockOverride = null; return orig(); });
  if (classHas("SBChargingController", "connectedDevicesDidChange:")) hook("SBChargingController", "connectedDevicesDidChange:", (self, orig, d) => { orig(d); if (on && frontBundle) after(0.05, () => evaluate(false)); });
  onPrefs(() => { rulesDirty = true; awakeTimedOut = false; if (on) { refreshRules(true); evaluate(false); } });
  onSwitch(v => { on = !!v; if (!on) return releaseAll(); rulesDirty = true; awakeTimedOut = false; refreshRules(true); evaluate(false); });
  refreshRules(false); log("PerApp ready v" + VERSION);
}
