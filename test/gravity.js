// Mocked jinsb runtime test for Gravity lifecycle, guards, and z-order (does not replace simulator verification).
const fs = require("fs"), assert = require("assert");
const src = fs.readFileSync(process.argv[2] || "source/tweaks/Gravity/tweak.js", "utf8");

let P = { tilt: true, bounce: 45, strength: 100, limit: 5 };
let prefsFn, switchFn, hookFn, hookOrigCalled = 0;
let lock = false, envMode = 1, swVis = false, openFolder = null, overlayVis = false, editing = false, page = 101;
let listHidden = false, timers = [], afterQueue = [], goneCalls = [], addedRecs = [], addedBeh = [];
let winObj = null, lastOverlay = null;

function wrapView(id, frame, extra = {}) {
  const subs = [];
  const v = {
    _id: id, _frame: frame, _hidden: false, _alpha: 1, _center: [frame[0] + frame[2] / 2, frame[1] + frame[3] / 2], _tr: [1, 0, 0, 1, 0, 0],
    respondsToSelector_: s => s.replace(/:/g, "_") in v,
    isEqual_: o => !!o && o._id === id,
    frame: () => v._frame, setFrame_: f => { v._frame = f; },
    bounds: () => [0, 0, v._frame[2], v._frame[3]],
    center: () => v._center, setCenter_: c => { v._center = c; },
    transform: () => v._tr, setTransform_: t => { v._tr = t; },
    isHidden: () => v._hidden, setHidden_: h => { v._hidden = !!h; },
    alpha: () => v._alpha, setUserInteractionEnabled_: () => {}, setClipsToBounds_: () => {}, setOpaque_: () => {},
    subviews: () => subs.slice(),
    addSubview_: c => subs.push(c),
    bringSubviewToFront_: () => {},
    removeFromSuperview: () => { if (v._parent) { const i = v._parent.indexOf(v); if (i >= 0) v._parent.splice(i, 1); } },
    convertRect_toView_: r => r,
    layer: () => ({ addAnimation_forKey_: () => {} }),
    snapshotViewAfterScreenUpdates_: () => wrapView("snap-" + id, frame.slice()),
    gestureRecognizers: () => addedRecs.slice(),
    addGestureRecognizer_: r => addedRecs.push(r),
    removeGestureRecognizer_: r => { const i = addedRecs.indexOf(r); if (i >= 0) addedRecs.splice(i, 1); },
    ...extra,
  };
  return v;
}

const widget = wrapView("widget", [24, 80, 160, 170]);
const icon = wrapView("icon", [28, 280, 64, 78]);
const list = wrapView("list", [0, 0, 393, 852], { setHidden_: h => { listHidden = !!h; }, isHidden: () => listHidden });
list.addSubview_(icon); list.addSubview_(widget); // icon first to verify sorting puts widget behind

const dock = wrapView("dock", [12, 730, 369, 109]);
const dockList = wrapView("dockList", [0, 0, 369, 109], { superview: () => dock });
const rf = {
  respondsToSelector_: s => s in rf,
  currentIconListView: () => list,
  dockListView: () => dockList,
  currentPageIndex: () => page,
  leadingCustomViewPageIndex: () => 100,
  trailingCustomViewPageIndex: () => 103,
  innerFolderController: () => null,
  isPageManagementUIVisible: () => false,
};
const ctx = {
  respondsToSelector_: s => s in ctx,
  switcherController: () => ({ respondsToSelector_: () => true, unlockedEnvironmentMode: () => envMode }),
  homeScreenController: () => ({ respondsToSelector_: () => true, _openFolderController: () => openFolder, isShowingHomeScreenOverlay: () => overlayVis }),
  floatingDockController: () => null,
};
const mkWinProxy = () => wrapView("SBHomeScreenWindow", [0, 0, 393, 852], {
  class: () => "SBHomeScreenWindow",
  windowScene: () => ({ respondsToSelector_: () => true, delegate: () => ({ respondsToSelector_: () => true, _sbWindowSceneContext: () => ctx }) }),
  safeAreaInsets: () => [59, 0, 34, 0],
});
winObj = mkWinProxy();

const classes = {
  UIApplication: { sharedApplication: () => ({ windows: () => [mkWinProxy()] }) }, // new proxy wrapper each call
  SBLockScreenManager: { sharedInstance: () => ({ respondsToSelector_: () => true, isUILocked: () => lock }) },
  SBMainSwitcherControllerCoordinator: { sharedInstance: () => ({ respondsToSelector_: () => true, isAnySwitcherVisible: () => swVis }) },
  SBIconController: { sharedInstance: () => ({ respondsToSelector_: () => true, iconManager: () => ({ respondsToSelector_: () => true, rootFolderController: () => rf, isEditing: () => editing }) }) },
  SBReachabilityTestRecipe: { alloc: () => ({ init: () => ({}) }) },
  UITapGestureRecognizer: { alloc: () => ({ initWithTarget_action_: () => { const r = { setNumberOfTouchesRequired_: n => r.touches = n, setNumberOfTapsRequired_: n => r.taps = n, setCancelsTouchesInView_: b => r.cancels = b, setDelaysTouchesBegan_: b => r.dBegan = b, setDelaysTouchesEnded_: b => r.dEnded = b }; return r; } }) },
  UIView: { alloc: () => ({ initWithFrame_: f => { const ov = wrapView("overlay-" + goneCalls.length, f); ov.addSubview_ = c => { c._parent = ov._subs = ov._subs || []; ov._subs.push(c); }; ov.subviews = () => (ov._subs || []).slice(); lastOverlay = ov; return ov; } }) },
  UIDynamicAnimator: { alloc: () => ({ initWithReferenceView_: () => ({ addBehavior_: b => addedBeh.push(b), removeAllBehaviors: () => {} }) }) },
  UIGravityBehavior: { alloc: () => ({ initWithItems_: () => ({ setGravityDirection_: () => {} }) }) },
  UICollisionBehavior: { alloc: () => ({ initWithItems_: () => ({ setTranslatesReferenceBoundsIntoBoundaryWithInsets_: () => {} }) }) },
  UIDynamicItemBehavior: { alloc: () => ({ initWithItems_: () => ({ setElasticity_: () => {}, setFriction_: () => {}, setResistance_: () => {}, setAngularResistance_: () => {}, setAllowsRotation_: () => {}, addLinearVelocity_forItem_: () => {}, addAngularVelocity_forItem_: () => {} }) }) },
  CASpringAnimation: { animationWithKeyPath_: () => ({ setFromValue_: () => {}, setToValue_: () => {}, setMass_: () => {}, setStiffness_: () => {}, setDamping_: () => {}, setRemovedOnCompletion_: () => {}, settlingDuration: () => 0.5, setDuration_: () => {}, duration: () => 0.5 }) },
  NSValue: { valueWithCGPoint_: p => p },
  CMMotionManager: null,
};

const api = {
  cls: n => classes[n] || null,
  hook: (c, s, fn) => { hookFn = fn; return c === "SBReachabilityTestRecipe" && s === "handleVolumeIncrease"; },
  after: (s, fn) => afterQueue.push(fn),
  every: (s, fn) => { const t = { fn, stopped: false }; timers.push(t); return () => { t.stopped = true; }; },
  pref: k => P[k],
  onPrefs: fn => { prefsFn = fn; },
  onSwitch: fn => { switchFn = fn; },
  whenGone: (o, s, a) => goneCalls.push([o._id, s, a]),
  log: () => {},
};
new Function(...Object.keys(api), src)(...Object.values(api));
while (afterQueue.length) afterQueue.shift()();

// Recognizer attached with non-blocking flags, no orig call on trigger
assert.equal(addedRecs.length, 1);
assert.equal(addedRecs[0].touches, 2);
assert.equal(addedRecs[0].taps, 2);
assert.equal(addedRecs[0].cancels, false);
assert.equal(addedRecs[0].dBegan, false);
assert.equal(addedRecs[0].dEnded, false);

// Start via hook, verify orig NOT called and list hidden
hookFn({}, () => { hookOrigCalled++; });
assert.equal(hookOrigCalled, 0);
assert.equal(listHidden, true);
assert.equal(goneCalls.filter(g => g[0].startsWith("overlay-")).length, 1);

// Verify widget added before icon (lower z-order)
assert.deepStrictEqual(lastOverlay.subviews().map(v => v._id), ["snap-widget", "snap-icon"]);

// Prefs change ends immediately and restores real list, no duplicate recognizer (sameObj via isEqual_)
P.bounce = 70; prefsFn();
assert.equal(listHidden, false);
assert.equal(addedRecs.length, 1);

// Second run reuses the exact same overlay (no extra whenGone retain)
hookFn({}, () => { hookOrigCalled++; });
assert.equal(listHidden, true);
assert.equal(goneCalls.filter(g => g[0].startsWith("overlay-")).length, 1);

// App opening stops gravity on next poll tick
envMode = 3;
for (let i = 0; i < 4; i++) timers[timers.length - 1].fn();
assert.equal(listHidden, false);
envMode = 1;

// Switch off/on twice never duplicates recognizer
switchFn(false); assert.equal(addedRecs.length, 0);
switchFn(true); assert.equal(addedRecs.length, 1);
switchFn(false); assert.equal(addedRecs.length, 0);
switchFn(true); assert.equal(addedRecs.length, 1);

// Guard rejects locked / switcher / folder / overlay / edit / Today / App Library
for (const [set, reset] of [
  [() => { lock = true; }, () => { lock = false; }],
  [() => { swVis = true; }, () => { swVis = false; }],
  [() => { openFolder = {}; }, () => { openFolder = null; }],
  [() => { overlayVis = true; }, () => { overlayVis = false; }],
  [() => { editing = true; }, () => { editing = false; }],
  [() => { page = 100; }, () => { page = 101; }],
  [() => { page = 103; }, () => { page = 101; }],
]) {
  set(); hookFn({}, () => { hookOrigCalled++; });
  assert.equal(listHidden, false);
  reset();
}
assert.equal(hookOrigCalled, 0);
console.log("ok");
