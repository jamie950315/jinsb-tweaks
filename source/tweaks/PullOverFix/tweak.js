// PullOver Pro Fix for jinsb, iOS 27. A companion to PullOver Pro by c1d3r and Jond_ie; it contains none of its code.
// PullOver Pro parks its panel just past the right edge of a portrait screen. iOS turns its window with a landscape app, so
// the panel ends up in plain sight whenever the tweak misses the turn. This keeps the window fixed to the screen's own
// portrait coordinates and cuts off whatever is past its edges, so the parked panel has nowhere to show.
const VERSION = "0.1.0", LEVEL = 1999, NAME = /\bPullOver-/;
const ROTATE = "_rotateWindowToOrientation:updateStatusBar:duration:skipCallbacks:";
const has = (o, sel) => !!o && !!o.respondsToSelector_(sel);
const classHas = (name, sel) => { const c = cls(name); return !!c && !!c.instancesRespondToSelector_(sel); };

let on = true, held = null, queued = false;   // held: { win, root }, the window and the controller it came with

const app = () => cls("UIApplication").sharedApplication();
const sideways = () => Number(app().activeInterfaceOrientation()) >= 3;
// PullOver Pro makes a new window each time it is started, and the old ones stay around hidden.
function findWindow() {
  const windows = app().windows();
  let last = null;
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (Number(w.windowLevel()) !== LEVEL || !NAME.test(String(w.description()))) continue;
    if (!w.isHidden()) return w;
    last = w;
  }
  return last;
}
function straighten(win) {
  const b = win.windowScene().screen().fixedCoordinateSpace().bounds();
  win._rotateWindowToOrientation_updateStatusBar_duration_skipCallbacks_(1, false, 0, true);
  win.setFrame_([0, 0, Number(b[2]), Number(b[3])]);
}
function hold(win) {
  const Fixed = cls("SBSystemApertureCaptureVisibilityShimViewController");   // from the Dynamic Island, never turns
  if (!Fixed || !has(win, ROTATE)) return log("PullOver Pro Fix: this iOS version is not supported");
  const root = win.rootViewController(), vc = Fixed.alloc().init();
  vc.view().setBackgroundColor_(cls("UIColor").clearColor());
  vc.view().setUserInteractionEnabled_(false);
  win.setRootViewController_(vc);
  straighten(win);
  win.setClipsToBounds_(true);
  whenGone(win, "setAlpha:", 1);
  held = { win, root, alpha: 1 };
  log("PullOver Pro Fix: holding its window");
}
function release() {
  if (!held) return;
  const { win, root } = held;
  held = null;
  win.setAlpha_(1); win.setClipsToBounds_(false);
  if (root) win.setRootViewController_(root);
}
function refresh() {
  try {
    if (!on) return release();
    const turned = sideways();
    if (!held || held.win.isHidden()) {
      const win = findWindow();
      if (win && !(held && held.win.isEqual_(win))) hold(win);
    }
    if (!held) return;
    const alpha = turned && pref("hide") !== false ? 0 : 1;
    if (alpha !== held.alpha) { held.alpha = alpha; held.win.setAlpha_(alpha); }
  } catch (e) { log("PullOver Pro Fix:", String(e)); }
}
function queue() {
  if (!on || queued) return;
  queued = true;
  after(0.05, () => { queued = false; refresh(); });
}
function follow(sel) {
  if (!classHas("SBSwitcherController", sel)) return log("PullOver Pro Fix: no", sel);
  hook("SBSwitcherController", sel, (self, orig, ...args) => { orig(...args); queue(); });
}
follow("_updateContentViewInterfaceOrientation:");
follow("layoutStateTransitionCoordinator:transitionDidEndWithTransitionContext:");
onPrefs(refresh);
onSwitch(v => { on = !!v; refresh(); });
refresh();
[1.5, 4].forEach(t => after(t, refresh));     // PullOver Pro makes its window a second after it starts
log("PullOver Pro Fix", VERSION, "ready");
