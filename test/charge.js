// Unit test for Charge pure logic and lifecycle using a mocked jinsb runtime.
const fs = require("fs");
const assert = require("assert");

const src = fs.readFileSync(process.argv[2] || "source/tweaks/Charge/tweak.js", "utf8");

function makeEnv(initPrefs, initAC, initLevel) {
  const prefs = { style: "Liquid", seconds: 3, dim: 35, preview: false, ...initPrefs };
  const hooks = {}, logs = [], timers = [], gone = [], windows = [];
  let prefCb = null, switchCb = null, onAC = !!initAC, level = initLevel, now = 100000;
  const layer = (kind) => ({
    _kind: kind, _subs: [], _anims: {}, _props: {},
    setFrame_(v) { this._props.frame = v; },
    setPath_(v) { this._props.path = v; },
    setFillColor_(v) { this._props.fill = v; },
    setStrokeColor_(v) { this._props.stroke = v; },
    setLineWidth_(v) { this._props.lw = v; },
    setLineCap_(v) { this._props.cap = v; },
    setLineDashPattern_(v) { this._props.dash = v; },
    setBackgroundColor_(v) { this._props.bg = v; },
    setCornerRadius_(v) { this._props.cr = v; },
    setShadowColor_(v) { this._props.sc = v; },
    setShadowOpacity_(v) { this._props.so = v; },
    setShadowRadius_(v) { this._props.sr = v; },
    setShadowOffset_(v) { this._props.soff = v; },
    setOpacity_(v) { this._props.opacity = v; },
    setStrokeEnd_(v) { this._props.strokeEnd = v; },
    setPosition_(v) { this._props.pos = v; },
    setAllowsHitTesting_(v) { this._props.allowsHit = v; },
    setEmitterPosition_(v) { this._props.epos = v; },
    setEmitterSize_(v) { this._props.esize = v; },
    setEmitterShape_(v) { this._props.eshape = v; },
    setRenderMode_(v) { this._props.rm = v; },
    setEmitterCells_(v) { this._props.cells = v; },
    setBirthRate_(v) { this._props.birth = v; },
    addSublayer_(c) { this._subs.push(c); },
    addAnimation_forKey_(a, k) { this._anims[k] = a; },
    respondsToSelector_() { return true; }
  });
  const animObj = () => ({
    _p: {},
    setFromValue_(v) { this._p.from = v; }, setToValue_(v) { this._p.to = v; },
    setValues_(v) { this._p.vals = v; }, setKeyTimes_(v) { this._p.times = v; },
    setDuration_(v) { this._p.dur = v; }, setBeginTime_(v) { this._p.begin = v; },
    setRepeatCount_(v) { this._p.rep = v; }, setAutoreverses_(v) { this._p.auto = v; },
    setTimingFunction_(v) { this._p.tf = v; }, setFillMode_(v) { this._p.fill = v; },
    setRemovedOnCompletion_(v) { this._p.roc = v; }, setAnimations_(v) { this._p.anims = v; },
    setPath_(v) { this._p.path = v; },
    respondsToSelector_() { return true; }
  });
  const ctrl = {
    isOnAC: () => onAC,
    batteryCapacityAsPercentage: () => level,
    batteryCapacity: () => level / 100,
    respondsToSelector_: s => ["isOnAC", "batteryCapacityAsPercentage", "batteryCapacity"].includes(s)
  };
  const scene = {
    session: () => ({ role: () => "UIWindowSceneSessionRoleApplication", respondsToSelector_: () => true }),
    activationState: () => 0,
    windows: () => [],
    coordinateSpace: () => ({ bounds: () => [0, 0, 393, 852], respondsToSelector_: () => true }),
    respondsToSelector_: () => true
  };
  const makeView = () => {
    const v = {
      _l: layer("view"), _subs: [], _p: {},
      layer() { return this._l; },
      setFrame_(f) { this._p.frame = f; },
      frame() { return this._p.frame || [0, 0, 80, 60]; },
      setBackgroundColor_() {}, setUserInteractionEnabled_(x) { this._p.uie = x; },
      setText_(t) { this._p.text = t; }, setFont_() {}, setTextColor_() {},
      setTextAlignment_() {}, sizeToFit() { this._p.frame = [0, 0, 90, 72]; },
      setContentMode_() {}, setTintColor_() {}, setAlpha_(a) { this._p.alpha = a; },
      addSubview_(s) { this._subs.push(s); },
      respondsToSelector_: () => true
    };
    return v;
  };
  const classes = {
    UIApplication: { sharedApplication: () => ({ chargingController: () => ctrl, connectedScenes: () => ({ allObjects: () => [scene], respondsToSelector_: s => s === "allObjects" }), respondsToSelector_: () => true }) },
    UIColor: {
      colorWithRed_green_blue_alpha_: (r, g, b, a) => ({ r, g, b, a, CGColor: () => ({ r, g, b, a }) }),
      clearColor: () => ({ r: 0, g: 0, b: 0, a: 0, CGColor: () => ({ clear: true }) }),
      whiteColor: () => ({ r: 1, g: 1, b: 1, a: 1, CGColor: () => ({ white: true }) })
    },
    UIBezierPath: {
      bezierPath: () => ({ moveToPoint_() {}, addLineToPoint_() {}, closePath() {}, CGPath: () => "path" }),
      bezierPathWithOvalInRect_: () => ({ CGPath: () => "oval" }),
      bezierPathWithArcCenter_radius_startAngle_endAngle_clockwise_: () => ({ CGPath: () => "arc" })
    },
    UIFont: {
      systemFontOfSize_weight_: () => ({ fontDescriptor: () => ({ fontDescriptorWithDesign_: () => "rdesc", respondsToSelector_: () => true }), respondsToSelector_: () => true }),
      fontWithDescriptor_size_: () => "rfont"
    },
    UIImageSymbolConfiguration: { configurationWithPointSize_weight_: () => "cfg" },
    UIImage: {
      systemImageNamed_withConfiguration_: () => ({ imageWithTintColor_renderingMode_: () => ({ CGImage: () => "img", respondsToSelector_: () => true }), respondsToSelector_: () => true }),
      systemImageNamed_: () => ({ CGImage: () => "img", respondsToSelector_: () => true }),
      respondsToSelector_: () => true
    },
    UIImageView: { alloc: () => ({ initWithImage_: () => makeView() }) },
    UILabel: { alloc: () => ({ initWithFrame_: () => makeView() }) },
    UIView: { alloc: () => ({ initWithFrame_: () => makeView() }) },
    UIViewController: { alloc: () => ({ init: () => { const v = makeView(); return { view: () => v }; } }) },
    UIWindow: {
      alloc: () => ({
        initWithWindowScene_: () => {
          const w = {
            _l: layer("win"), _p: { hidden: true },
            layer() { return this._l; },
            setFrame_(f) { this._p.frame = f; },
            setWindowLevel_(lv) { this._p.level = lv; },
            setBackgroundColor_() {},
            setUserInteractionEnabled_(x) { this._p.uie = x; },
            setRootViewController_(vc) { this._p.vc = vc; },
            setHidden_(h) { this._p.hidden = h; },
            respondsToSelector_: () => true
          };
          windows.push(w);
          return w;
        }
      })
    },
    CALayer: { layer: () => layer("CALayer") },
    CAShapeLayer: { layer: () => layer("CAShapeLayer") },
    CAEmitterLayer: { layer: () => layer("CAEmitterLayer") },
    CAEmitterCell: { emitterCell: () => { const c = {}; return new Proxy(c, { get: (_, k) => v => { c[k] = v; } }); } },
    CABasicAnimation: { animationWithKeyPath_: () => animObj() },
    CAKeyframeAnimation: { animationWithKeyPath_: () => animObj() },
    CAAnimationGroup: { animation: () => animObj() },
    CAMediaTimingFunction: { functionWithControlPoints____: (...a) => a }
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
    assert.equal(hooks["SBChargingController.playChargingChimeIfAppropriate"](ctrl, orig), 1);
    flush(100);
  };
  return { prefs, logs, gone, windows, flush, plug, setPref: (k, v) => { prefs[k] = v; prefCb(); }, sw: v => switchCb(v) };
}

// 1. Does NOT play on startup even if already on AC
let env = makeEnv({ style: "Liquid" }, true, 80);
env.flush(1500);
assert.equal(env.windows.length, 0);
env.plug(true, 80); // still on AC -> no trigger
assert.equal(env.windows.length, 0);
env.plug(false, 80); // unplug -> resets state
assert.equal(env.windows.length, 0);
env.plug(true, 15); // rising edge -> plays RED (<20)
assert.equal(env.windows.length, 1);
assert.equal(env.windows[0]._p.uie, false);
assert.equal(env.windows[0]._l._props.allowsHit, false);
assert.equal(env.windows[0]._p.hidden, false);
assert.equal(env.gone.length, 1);
assert.equal(env.gone[0][1], "setHidden:");
assert.equal(env.gone[0][2], 1);
// Window hides after seconds
env.flush(3500);
assert.equal(env.windows[0]._p.hidden, true);

// 2. Cooldown blocks rapid re-plug within 4s
env.plug(false, 35);
env.flush(500);
env.plug(true, 35); // too soon (<4s since last fire? wait, flushed 3500+100+500 = 4100ms, let's test shorter)
assert.equal(env.windows.length, 2);
env.plug(false, 35);
env.plug(true, 35); // 200ms later -> ignored
assert.equal(env.windows.length, 2);

// 3. Preview toggle plays once for Ring and Pulse; switch off tears down immediately
env.flush(5000);
env.setPref("style", "Ring");
env.setPref("preview", true);
assert.equal(env.windows.length, 3);
assert.equal(env.windows[2]._p.hidden, false);
env.sw(false);
assert.equal(env.windows[2]._p.hidden, true);
env.setPref("preview", false);
assert.equal(env.windows.length, 3); // off -> does not play
env.sw(true);
env.setPref("style", "Pulse");
env.setPref("preview", true);
assert.equal(env.windows.length, 4);
assert.equal(env.windows[3]._p.hidden, false);
env.flush(4000);
assert.equal(env.windows[3]._p.hidden, true);

console.log("ok");
