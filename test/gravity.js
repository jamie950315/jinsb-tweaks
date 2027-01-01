// Mocked jinsb runtime test for Gravity lifecycle, guards, deferred trigger, and recovery (does not replace simulator verification).
const fs = require("fs"), assert = require("assert");
const src = fs.readFileSync(process.argv[2] || "source/tweaks/Gravity/tweak.js", "utf8");
const pkg = JSON.parse(fs.readFileSync("source/tweaks/Gravity/package.json", "utf8"));

// package.json note has only kind and title, no key
const note = pkg.prefs.find(p => p.kind === "note");
assert.ok(note && note.title && !("key" in note));

let P = { tilt: true, bounce: 45, strength: 100, limit: 5 };
let prefsFn, switchFn, hookFn, hookOrigCalled = 0;
let lock = false, envMode = 1, swVis = false, openFolder = null, overlayVis = false, editing = false, page = 101;
let timers = [], afterQueue = [], goneCalls = [], addedRecs = [], throwOnAdd = false, logs = [];
let frameCalls = {}, lastOverlay = null;

function flushAfter() {
  while (afterQueue.length) { const fn = afterQueue.shift(); fn(); }
}
function wrapView(id, frame, extra = {}) {
  const subs = [];
  frameCalls[id] = 0;
  const v = {
    _id: id, _frame: frame, _hidden: false, _alpha: 1, _center: [frame[0] + frame[2] / 2, frame[1] + frame[3] / 2], _tr: [1, 0, 0, 1, 0, 0],
    respondsToSelector_: s => s.replace(/:/g, "_") in v,
    isEqual_: o => !!o && o._id === id,
    frame: () => { frameCalls[id] = (frameCalls[id] || 0) + 1; return v._frame; },
    setFrame_: f => { v._frame = f; },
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

const widget = wrapView("widget", [24, 80, 160, 170], {
  icon: () => ({ respondsToSelector_: s => s === "isWidgetIcon", isWidgetIcon: () => true }),
});
const iconImg = wrapView("icon-img", [0, 0, 60, 60]);
const icon = wrapView("icon", [28, 280, 64, 78], {
  icon: () => ({ respondsToSelector_: s => s === "isWidgetIcon", isWidgetIcon: () => false }),
  iconImageView: () => iconImg,
});
const list = wrapView("list", [0, 0, 393, 852]);
list.addSubview_(icon); list.addSubview_(widget);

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

const classes = {
  UIApplication: { sharedApplication: () => ({ windows: () => [mkWinProxy()] }) },
  SBLockScreenManager: { sharedInstance: () => ({ respondsToSelector_: () => true, isUILocked: () => lock }) },
  SBMainSwitcherControllerCoordinator: { sharedInstance: () => ({ respondsToSelector_: () => true, isAnySwitcherVisible: () => swVis }) },
  SBIconController: { sharedInstance: () => ({ respondsToSelector_: () => true, iconManager: () => ({ respondsToSelector_: () => true, rootFolderController: () => rf, isEditing: () => editing }) }) },
  SBReachabilityTestRecipe: { alloc: () => ({ init: () => ({}) }) },
  UITapGestureRecognizer: { alloc: () => ({ initWithTarget_action_: () => { const r = { setNumberOfTouchesRequired_: n => r.touches = n, setNumberOfTapsRequired_: n => r.taps = n, setCancelsTouchesInView_: b => r.cancels = b, setDelaysTouchesBegan_: b => r.dBegan = b, setDelaysTouchesEnded_: b => r.dEnded = b }; return r; } }) },
  UIView: { alloc: () => ({ initWithFrame_: f => { const ov = wrapView("overlay-" + goneCalls.length, f); ov.addSubview_ = c => { c._parent = ov._subs = ov._subs || []; ov._subs.push(c); }; ov.subviews = () => (ov._subs || []).slice(); lastOverlay = ov; return ov; } }) },
  UIDynamicAnimator: { alloc: () => ({ initWithReferenceView_: () => ({ addBehavior_: () => { if (throwOnAdd) throw new Error("boom"); }, removeAllBehaviors: () => {} }) }) },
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
  log: (...a) => logs.push(a.join(" ")),
};
new Function(...Object.keys(api), src)(...Object.values(api));
flushAfter();

// 1. Recognizer attached with non-blocking flags
assert.equal(addedRecs.length, 1);
assert.equal(addedRecs[0].touches, 2);
assert.equal(addedRecs[0].taps, 2);
assert.equal(addedRecs[0].cancels, false);
assert.equal(addedRecs[0].dBegan, false);
assert.equal(addedRecs[0].dEnded, false);

// 2. Trigger hook returns immediately without starting Gravity or calling orig
frameCalls.icon = 0; frameCalls.widget = 0;
hookFn({}, () => { hookOrigCalled++; });
assert.equal(hookOrigCalled, 0);
assert.equal(icon.isHidden(), false); // deferred to after(0.02, ...)
assert.equal(afterQueue.length, 1);

// Flush deferred trigger -> Gravity starts, widget stays visible, iconImageView snapshotted, frame() read once
flushAfter();
assert.equal(icon.isHidden(), true);
assert.equal(widget.isHidden(), false);
assert.equal(list.isHidden(), false);
assert.equal(frameCalls.icon, 1);
assert.equal(frameCalls.widget, 1);
assert.deepStrictEqual(lastOverlay.subviews().map(v => v._id), ["snap-icon-img"]);
assert.equal(goneCalls.filter(g => g[0].startsWith("overlay-")).length, 1);

// 3. Switch off DURING spring-back (pending after dropped) immediately unhides icon and resets ending
hookFn({}, () => { hookOrigCalled++; });
afterQueue.shift()(); // stopGravity(false): session is now null, ending is true, springBack after queued
assert.equal(icon.isHidden(), true);
assert.ok(afterQueue.length >= 1);
afterQueue.length = 0; // simulate jinsb dropping pending after() callbacks on switch off
switchFn(false);
assert.equal(icon.isHidden(), false);
assert.equal(lastOverlay.isHidden(), true);
assert.equal(addedRecs.length, 0);

// Switch back on -> can start Gravity again immediately (ending was reset)
switchFn(true);
assert.equal(addedRecs.length, 1);
hookFn({}, () => { hookOrigCalled++; });
afterQueue.shift()();
assert.equal(icon.isHidden(), true);
assert.equal(goneCalls.filter(g => g[0].startsWith("overlay-")).length, 1); // overlay reused

// 4. Switch off while trigger is queued clears triggerQueued so next switch-on still works
switchFn(false);
switchFn(true);
hookFn({}, () => { hookOrigCalled++; });
afterQueue.length = 0; // jinsb dropped trigger after(0.02)
switchFn(false);
switchFn(true);
hookFn({}, () => { hookOrigCalled++; });
assert.equal(afterQueue.length, 1);
afterQueue.shift()();
assert.equal(icon.isHidden(), true);

// 5. Prefs change ends immediately and restores icon, single recognizer
P.bounce = 70; prefsFn();
assert.equal(icon.isHidden(), false);
assert.equal(addedRecs.length, 1);

// 6. Throw in startGravity AFTER hiding icons restores overlay/hidden state and logs the error
logs = [];
let throwOnPage = false;
const origPage = rf.currentPageIndex;
rf.currentPageIndex = () => { if (throwOnPage) throw new Error("boom-after-hide"); return origPage(); };
throwOnPage = true;
hookFn({}, () => {}); flushAfter();
assert.equal(icon.isHidden(), false);
assert.equal(lastOverlay.isHidden(), true);
assert.ok(logs.some(l => l.includes("boom-after-hide")));
throwOnPage = false;
throwOnAdd = true;
hookFn({}, () => {}); flushAfter();
assert.equal(icon.isHidden(), false);
assert.equal(lastOverlay.isHidden(), true);
throwOnAdd = false;

// 7. App opening stops gravity on next poll tick
hookFn({}, () => {}); flushAfter();
assert.equal(icon.isHidden(), true);
envMode = 3;
for (let i = 0; i < 4; i++) timers[timers.length - 1].fn();
assert.equal(icon.isHidden(), false);
envMode = 1;

// 8. Guard rejects locked / switcher / folder / overlay / edit / Today / App Library
for (const [set, reset] of [
  [() => { lock = true; }, () => { lock = false; }],
  [() => { swVis = true; }, () => { swVis = false; }],
  [() => { openFolder = {}; }, () => { openFolder = null; }],
  [() => { overlayVis = true; }, () => { overlayVis = false; }],
  [() => { editing = true; }, () => { editing = false; }],
  [() => { page = 100; }, () => { page = 101; }],
  [() => { page = 103; }, () => { page = 101; }],
]) {
  set(); hookFn({}, () => { hookOrigCalled++; }); flushAfter();
  assert.equal(icon.isHidden(), false);
  reset();
}
assert.equal(hookOrigCalled, 0);
console.log("ok");
