const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

function makeHarness(initialPrefs = {}) {
  const prefs = Object.assign({}, initialPrefs);
  let prefCb = null, switchCb = null, afterQueue = [], msgCount = 0;
  const calls = [], layers = [];

  const makeProxy = (name) => {
    const target = { __name: name, __sublayers: [], __tag: 0, __opacity: 1, __hidden: false, __bounds: [0, 0, 393, 852], __frame: [0, 0, 393, 852] };
    return new Proxy(target, {
      get(t, prop) {
        if (prop === Symbol.toPrimitive || prop === "toString" || prop === "valueOf") return () => t.__name;
        if (prop in t) return t[prop];
        return (...args) => {
          msgCount++;
          calls.push([t.__name, prop, args]);
          if (prop === "respondsToSelector_" || prop === "instancesRespondToSelector_") return true;
          if (prop === "class") return t.__name;
          if (prop === "bounds") return t.__bounds;
          if (prop === "frame") return t.__frame;
          if (prop === "windows") return [homeWin];
          if (prop === "rootViewController") return homeRVC;
          if (prop === "view") return homeView;
          if (prop === "subviews") return homeView.__sublayers;
          if (prop === "layer") return t.__layer || (t.__layer = makeProxy(t.__name + ".layer"));
          if (prop === "sublayers") return t.__sublayers;
          if (prop === "addSublayer_") { t.__sublayers.push(args[0]); return; }
          if (prop === "insertSubview_atIndex_") { t.__sublayers.splice(args[1], 0, args[0]); return; }
          if (prop === "removeFromSuperlayer" || prop === "removeFromSuperview") return;
          if (prop === "setTag_") { t.__tag = args[0]; return; }
          if (prop === "tag") return t.__tag;
          if (prop === "setOpacity_") { t.__opacity = args[0]; return; }
          if (prop === "setHidden_") { t.__hidden = !!args[0]; return; }
          if (prop === "isHidden") return t.__hidden;
          if (prop === "isUILocked" || prop === "isIconContentHidden") return false;
          if (prop === "CGColor" || prop === "CGPath" || prop === "performSelector_") return { __ptr: prop };
          if (prop === "setFont_") throw new Error("CATextLayer setFont: must not be called with a UIFont object");
          if (prop === "layer" || prop === "alloc" || prop === "init" || prop === "initWithFrame_" || prop === "initWithString_attributes_" ||
              prop === "bezierPath" || prop === "animationWithKeyPath_" || prop === "functionWithName_" ||
              prop === "colorWithRed_green_blue_alpha_" || prop === "fontWithName_size_" || prop === "valueWithCGPoint_" ||
              prop === "sharedApplication" || prop === "sharedInstance") {
            const p = makeProxy(t.__name + "." + prop);
            if (prop === "bezierPath" || prop === "init") p.__isObj = true;
            return p;
          }
          if (prop === "sharedInstance") return makeProxy(t.__name + ".shared");
          if (t.__name === "CAGradientLayer" || t.__name === "CALayer" || t.__name === "CAShapeLayer" || t.__name === "CATextLayer" || t.__name === "CAReplicatorLayer") layers.push(t);
          return undefined;
        };
      }
    });
  };

  const homeView = makeProxy("SBHomeScreenView");
  const homeRVC = makeProxy("SBHomeScreenViewController");
  const homeWin = makeProxy("SBHomeScreenWindow");
  const clsMap = {};
  const cls = (n) => clsMap[n] || (clsMap[n] = makeProxy(n));

  const ctx = {
    cls, hook: () => {},
    after: (sec, fn) => { afterQueue.push({ sec, fn }); },
    onPrefs: (fn) => { prefCb = fn; },
    onSwitch: (fn) => { switchCb = fn; },
    pref: (k) => prefs[k],
    log: () => {}, whenGone: () => {},
    device: { width: 393, height: 852, scale: 3 }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("source/tweaks/Livewall/tweak.js", "utf8"), ctx);

  const resetCount = () => { msgCount = 0; calls.length = 0; };
  const flushAfter = () => { const q = afterQueue; afterQueue = []; q.forEach(item => item.fn()); };
  const setPrefLive = (k, v) => { prefs[k] = v; prefCb(); };
  return { ctx, prefs, resetCount, getCount: () => msgCount, calls, flushAfter, setPrefLive, getQueue: () => afterQueue, switchCb };
}

// 1. Pure logic checks
const h = makeHarness();
const approx = (a, b, eps = 0.01) => a.every((v, i) => Math.abs(v - b[i]) < eps);
assert(approx(h.ctx.parseHex("#ff33aa"), [1, 0x33 / 255, 0xaa / 255]));
assert(approx(h.ctx.parseHex("0af"), [0, 0xaa / 255, 1]));
assert(approx(h.ctx.parseHex("123456"), [0x12 / 255, 0x34 / 255, 0x56 / 255]));
assert.strictEqual(h.ctx.parseHex(""), null);
assert.strictEqual(h.ctx.parseHex("zzzzzz"), null);
assert.strictEqual(h.ctx.parseHex("#1234"), null);
for (const rgb of [[1, 0, 0], [0, 1, 0.5], [0.2, 0.4, 0.9], [0.85, 0.35, 0.6]]) {
  const [hh, s, v] = h.ctx.rgbToHsv(...rgb);
  assert(approx(h.ctx.hsvToRgb(hh, s, v), rgb, 0.02));
}
const aurora = h.ctx.buildPalette("Aurora", "Classic", "");
const matrix = h.ctx.buildPalette("Matrix", "Classic", "");
const lava = h.ctx.buildPalette("Lava", "Classic", "");
assert(aurora.cols[0][1] > aurora.cols[0][0]);
assert(matrix.cols[1][1] > matrix.cols[1][0] * 4);
assert(lava.cols[0][0] > lava.cols[0][2] * 3);
assert(h.ctx.buildPalette("Matrix", "Sunset", "").cols[0][0] > h.ctx.buildPalette("Matrix", "Sunset", "").cols[0][2]);
assert(Math.abs(h.ctx.buildPalette("Aurora", "Mono", "").cols[0][0] - h.ctx.buildPalette("Aurora", "Mono", "").cols[0][2]) < 0.1);
assert(h.ctx.buildPalette("Aurora", "Ocean", "#ff33aa").cols[0][0] > h.ctx.buildPalette("Aurora", "Ocean", "#ff33aa").cols[0][1] * 2);
assert.strictEqual(h.ctx.buildPalette("Aurora", "Ocean", "invalid"), h.ctx.buildPalette("Aurora", "Ocean", ""));

// 2. Opacity-only live updates for brightness & blend (no rebuild, no timer queued)
h.resetCount();
h.setPrefLive("brightness", 55);
h.setPrefLive("blend", 40);
assert.strictEqual(h.getQueue().length, 0, "brightness/blend must not schedule a rebuild");
assert(h.calls.some(c => c[1] === "setOpacity_" && Math.abs(c[2][0] - 0.55) < 0.001));
assert(h.calls.some(c => c[1] === "setOpacity_" && Math.abs(c[2][0] - 0.60) < 0.001));
assert(!h.calls.some(c => c[1] === "removeFromSuperlayer"), "brightness/blend must not tear down fx");
assert(h.getCount() <= 20, `expected <=20 msgs for two opacity updates, got ${h.getCount()}`);

// 3. Debounced rebuild (0.2 s quiet) for non-opacity prefs
h.resetCount();
for (const sp of [60, 80, 120, 140, 160]) h.setPrefLive("speed", sp);
assert.strictEqual(h.getQueue().length, 5);
assert(h.getQueue().every(item => item.sec === 0.2));
assert(!h.calls.some(c => c[1] === "removeFromSuperlayer"), "rapid slider drags must not rebuild immediately");
h.resetCount();
h.flushAfter();
const removeCalls = h.calls.filter(c => c[1] === "removeFromSuperlayer").length;
assert.strictEqual(removeCalls, 1, `expected exactly 1 rebuild after debounce, got ${removeCalls}`);

// 4. Warm rebuild message count per style (at amount=100%, with warm caches)
const counts = {};
for (const st of ["Aurora", "Stars", "Matrix", "Lava"]) {
  h.prefs.style = st;
  h.prefs.amount = 100;
  h.prefs.palette = "Classic";
  h.prefs.color = "";
  h.ctx.render(); // warm cache for this style
  h.resetCount();
  h.ctx.render(); // measure warm rebuild
  assert(!h.calls.some(c => c[1] === "setFont_"), `${st} must not call setFont:`);
  counts[st] = h.getCount();
}
assert(counts.Aurora < 800, `expected Aurora warm rebuild < 800 msgs, got ${counts.Aurora}`);
console.log("livewall pure logic tests passed | warm rebuild msgs:", JSON.stringify(counts));
