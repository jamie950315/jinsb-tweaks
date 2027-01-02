// Unit test for Charge logic, lifecycle, settings, selector hygiene, and ObjC message budget.
const fs = require("fs");
const assert = require("assert");

const src = fs.readFileSync(process.argv[2] || "source/tweaks/Charge/tweak.js", "utf8");
assert.ok(!/CAEmitterLayer|CIFilter|CGImage|fallback/i.test(src), "must not contain CAEmitterLayer/CIFilter/CGImage/fallback");

function makeEnv(initPrefs, initAC, initLevel) {
  const prefs = {
    style: "Liquid", color: "Auto", hex: "#38BDF8", percent: true, bolt: true,
    size: 100, speed: 100, seconds: 3, dim: 35, preview: false, ...initPrefs
  };
  const hooks = {}, logs = [], timers = [], gone = [], windows = [], colorsMade = [], fontsMade = [];
  let prefCb = null, switchCb = null, onAC = !!initAC, level = initLevel, now = 100000, calls = 0;
  const count = fn => function (...a) { calls++; return fn.apply(this, a); };

  const layer = (kind) => ({
    _kind: kind, _subs: [], _anims: {}, _props: {},
    setFrame_: count(function (v) { this._props.frame = v; }),
    setValue_forKeyPath_: count(function (v, k) { this._props[k] = v; }),
    setPath_: count(function (v) { this._props.path = v; }),
    setFillColor_: count(function (v) { this._props.fill = v; }),
    setStrokeColor_: count(function (v) { this._props.stroke = v; }),
    setLineWidth_: count(function (v) { this._props.lw = v; }),
    setLineCap_: count(function (v) { this._props.cap = v; }),
    setLineDashPattern_: count(function (v) { this._props.dash = v; }),
    setBackgroundColor_: count(function (v) { this._props.bg = v; }),
    setCornerRadius_: count(function (v) { this._props.cr = v; }),
    setShadowColor_: count(function (v) { this._props.sc = v; }),
    setShadowOpacity_: count(function (v) { this._props.so = v; }),
    setShadowRadius_: count(function (v) { this._props.sr = v; }),
    setShadowOffset_: count(function (v) { this._props.soff = v; }),
    setOpacity_: count(function (v) { this._props.opacity = v; }),
    setStrokeEnd_: count(function (v) { this._props.strokeEnd = v; }),
    setPosition_: count(function (v) { this._props.pos = v; }),
    setAllowsHitTesting_: count(function (v) { this._props.allowsHit = v; }),
    setInstanceCount_: count(function (v) { this._props.ic = v; }),
    setInstanceDelay_: count(function (v) { this._props.id = v; }),
    setInstanceTransform_: count(function (v) { this._props.it = v; }),
    addSublayer_: count(function (c) { this._subs.push(c); }),
    addAnimation_forKey_: count(function (a, k) { this._anims[k] = a; }),
    respondsToSelector_: count(() => true)
  });
  const animObj = () => ({
    _p: {},
    setFromValue_: count(function (v) { this._p.from = v; }),
    setToValue_: count(function (v) { this._p.to = v; }),
    setValues_: count(function (v) { this._p.vals = v; }),
    setKeyTimes_: count(function (v) { this._p.times = v; }),
    setDuration_: count(function (v) { this._p.dur = v; }),
    setRepeatCount_: count(function (v) { this._p.rep = v; }),
    setAutoreverses_: count(function (v) { this._p.auto = v; }),
    setTimingFunction_: count(function (v) { this._p.tf = v; }),
    setFillMode_: count(function (v) { this._p.fill = v; }),
    setRemovedOnCompletion_: count(function (v) { this._p.roc = v; }),
    setAnimations_: count(function (v) { this._p.anims = v; }),
    setPath_: count(function (v) { this._p.path = v; }),
    respondsToSelector_: count(() => true)
  });
  const ctrl = {
    isOnAC: count(() => onAC),
    batteryCapacityAsPercentage: count(() => level),
    batteryCapacity: count(() => level / 100),
    respondsToSelector_: count(s => ["isOnAC", "batteryCapacityAsPercentage", "batteryCapacity"].includes(s))
  };
  const scene = {
    session: count(() => ({ role: count(() => "UIWindowSceneSessionRoleApplication"), respondsToSelector_: count(() => true) })),
    activationState: count(() => 0),
    windows: count(() => []),
    screen: count(() => ({ fixedCoordinateSpace: count(() => ({ bounds: count(() => [0, 0, 393, 852]), respondsToSelector_: count(() => true) })) })),
    respondsToSelector_: count(() => true)
  };
  const makeView = () => ({
    _l: layer("view"), _subs: [], _p: {},
    layer: count(function () { return this._l; }),
    setFrame_: count(function (f) { this._p.frame = f; }), setCenter_: count(function (c) { this._p.center = c; }),
    frame: count(function () { return this._p.frame || [0, 0, 80, 60]; }),
    setBackgroundColor_: count(() => {}),
    setUserInteractionEnabled_: count(function (x) { this._p.uie = x; }),
    setText_: count(function (t) { this._p.text = t; }),
    setFont_: count(function (f) { this._p.font = f; }),
    setTextColor_: count(function (c) { this._p.tc = c; }),
    sizeToFit: count(function () { this._p.frame = [0, 0, 90, 72]; }),
    setContentMode_: count(() => {}),
    setTintColor_: count(() => {}),
    addSubview_: count(function (s) { this._subs.push(s); }),
    respondsToSelector_: count(() => true)
  });
  const classes = {
    UIApplication: {
      sharedApplication: count(() => ({
        chargingController: count(() => ctrl), activeInterfaceOrientation: count(() => 1),
        connectedScenes: count(() => ({ allObjects: count(() => [scene]), respondsToSelector_: count(s => s === "allObjects") })),
        respondsToSelector_: count(() => true)
      }))
    },
    UIColor: {
      colorWithRed_green_blue_alpha_: count((r, g, b, a) => {
        const c = { r, g, b, a, CGColor: count(() => ({ r, g, b, a })) };
        colorsMade.push(c);
        return c;
      })
    },
    UIBezierPath: {
      bezierPath: count(() => ({
        moveToPoint_: count(() => {}), addLineToPoint_: count(() => {}),
        addCurveToPoint_controlPoint1_controlPoint2_: count(() => {}),
        closePath: count(() => {}), CGPath: count(() => "path")
      })),
      bezierPathWithOvalInRect_: count(() => ({ CGPath: count(() => "oval") })),
      bezierPathWithArcCenter_radius_startAngle_endAngle_clockwise_: count(() => ({ CGPath: count(() => "arc") }))
    },
    UIFont: {
      systemFontOfSize_weight_: count((sz) => ({
        fontDescriptor: count(() => ({
          fontDescriptorWithDesign_: count(d => { fontsMade.push([d, sz]); return "rdesc:" + sz; }),
          respondsToSelector_: count(s => {
            assert.notEqual(s, "fontDescriptorWithDesign_", "must use selector with colon");
            return s === "fontDescriptorWithDesign:";
          })
        })),
        respondsToSelector_: count(() => true)
      })),
      fontWithDescriptor_size_: count((d, sz) => `rounded:${sz}`)
    },
    UIImageSymbolConfiguration: { configurationWithPointSize_weight_: count(() => "cfg") },
    UIImage: {
      systemImageNamed_withConfiguration_: count(() => ({ respondsToSelector_: count(() => true) })),
      systemImageNamed_: count(() => ({ respondsToSelector_: count(() => true) })),
      respondsToSelector_: count(() => true)
    },
    UIImageView: { alloc: count(() => ({ initWithImage_: count(() => makeView()) })) },
    UILabel: { alloc: count(() => ({ initWithFrame_: count(() => makeView()) })) },
    UIView: { alloc: count(() => ({ init: count(() => makeView()), initWithFrame_: count(() => makeView()) })) },
    UIViewController: { alloc: count(() => ({ init: count(() => { const v = makeView(); return { view: count(() => v) }; }) })) },
    UIWindow: {
      alloc: count(() => ({
        initWithWindowScene_: count(() => {
          const w = {
            _l: layer("win"), _p: { hidden: true },
            layer: count(function () { return this._l; }),
            setFrame_: count(function (f) { this._p.frame = f; }),
            setWindowLevel_: count(function (lv) { this._p.level = lv; }),
            setBackgroundColor_: count(() => {}),
            setUserInteractionEnabled_: count(function (x) { this._p.uie = x; }),
            setRootViewController_: count(function (vc) { this._p.vc = vc; }),
            _rotateWindowToOrientation_updateStatusBar_duration_skipCallbacks_: count(() => {}),
            setHidden_: count(function (h) { this._p.hidden = h; }),
            respondsToSelector_: count(() => true)
          };
          windows.push(w);
          return w;
        })
      }))
    },
    CALayer: { layer: count(() => layer("CALayer")) },
    CAShapeLayer: { layer: count(() => layer("CAShapeLayer")) },
    CAReplicatorLayer: { layer: count(() => layer("CAReplicatorLayer")) },
    CABasicAnimation: { animationWithKeyPath_: count(() => animObj()) },
    CAKeyframeAnimation: { animationWithKeyPath_: count(() => animObj()) },
    CAAnimationGroup: { animation: count(() => animObj()) },
    CAMediaTimingFunction: { functionWithControlPoints____: count((...a) => a) }
  };
  const origNow = Date.now;
  Date.now = () => now;
  try {
    new Function("cls", "hook", "after", "pref", "onPrefs", "onSwitch", "whenGone", "log", "device", src)(
      n => classes[n] || null,
      (c, s, fn) => { hooks[c + "." + s] = fn; },
      (sec, fn) => { timers.push({ at: now + sec * 1000, fn }); },
      k => prefs[k],
      fn => { prefCb = fn; },
      fn => { switchCb = fn; },
      (o, s, a) => { gone.push([o, s, a]); },
      (...a) => logs.push(a.join(" ")),
      { width: 393, height: 852, scale: 3, duo: false }
    );
  } finally {
    Date.now = origNow;
  }
  const flush = (advanceMs) => {
    const end = now + (advanceMs || 0);
    Date.now = () => now;
    try {
      while (true) {
        timers.sort((a, b) => a.at - b.at);
        if (!timers.length || timers[0].at > end) break;
        const t = timers.shift();
        now = t.at;
        t.fn();
      }
      now = end;
    } finally {
      Date.now = origNow;
    }
  };
  const plug = (ac, lvl) => {
    onAC = ac;
    if (lvl !== undefined) level = lvl;
    const orig = () => 1;
    assert.equal(hooks["SBChargingController.connectedDevicesDidChange:"](ctrl, orig), 1);
    flush(100);
  };
  const resetCalls = () => { calls = 0; };
  const getCalls = () => calls;
  return { prefs, logs, gone, windows, colorsMade, fontsMade, flush, plug, resetCalls, getCalls, setPref: (k, v) => { prefs[k] = v; prefCb(); }, sw: v => switchCb(v) };
}

// 1. Call budget (< 320) for all 3 styles (cold and warm) + rounded font selector check
for (const style of ["Liquid", "Ring", "Pulse"]) {
  const e = makeEnv({ style }, false, 75);
  e.flush(1500);
  e.resetCalls();
  e.setPref("preview", true);
  const cold = e.getCalls();
  e.resetCalls();
  e.setPref("preview", false);
  const warm = e.getCalls();
  assert.ok(cold < 320, `${style} cold calls ${cold} >= 320`);
  assert.ok(warm < 200, `${style} warm calls ${warm} >= 200`);
  assert.ok(e.fontsMade.some(f => f[0] === "UICTFontDescriptorSystemDesignRounded"), `${style} must use rounded font`);
  console.log(`${style}: cold=${cold}, warm=${warm}`);
}

// 2. Startup on AC does not fire; rising edge fires; cooldown blocks rapid re-plug
let env = makeEnv({ style: "Liquid" }, true, 80);
env.flush(1500);
assert.equal(env.windows.length, 0);
env.plug(true, 80);
assert.equal(env.windows.length, 0);
env.plug(false, 80);
env.plug(true, 15);
assert.equal(env.windows.length, 1);
assert.equal(env.windows[0]._p.uie, false);
assert.equal(env.windows[0]._l._props.allowsHit, false);
assert.equal(env.windows[0]._p.hidden, false);
assert.equal(env.gone.length, 1);
env.flush(3500);
assert.equal(env.windows[0]._p.hidden, true);
env.plug(false, 35);
env.flush(500);
env.plug(true, 35);
assert.equal(env.windows.length, 2);
env.plug(false, 35);
env.plug(true, 35);
assert.equal(env.windows.length, 2);

// 3. Debounce live pref changes while active window is shown (5 ticks -> 1 replay after 0.3s)
env.flush(5000);
env.setPref("preview", true);
assert.equal(env.windows.length, 3);
for (const sz of [105, 110, 115, 120, 125]) env.setPref("size", sz);
assert.equal(env.windows.length, 3, "must debounce slider ticks");
env.flush(350);
assert.equal(env.windows.length, 4, "must replay once after debounce");

// 4. Custom hex, invalid hex fallback to Auto, percent/bolt toggles, switch off/on
env.setPref("color", "Custom");
env.setPref("hex", "#38BDF8");
env.setPref("percent", false);
env.setPref("bolt", false);
env.setPref("preview", false);
assert.equal(env.windows.length, 5);
assert.equal(env.windows[4]._p.vc.view()._subs[0]._subs.length, 0, "no badge when both percent and bolt are off");
env.sw(false);
assert.equal(env.windows[4]._p.hidden, true);
env.setPref("preview", true);
assert.equal(env.windows.length, 5);
env.sw(true);
env.setPref("hex", "not-a-color");
env.setPref("percent", true);
env.setPref("preview", false);
assert.equal(env.windows.length, 6);

console.log("ok");
