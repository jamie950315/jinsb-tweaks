// Pad Dock for jinsb, iOS 27: the iPad's floating dock on an iPhone, on the Home Screen and in apps.
// How to make SpringBoard create the dock was learned from Cyanide (kolbicz, after hxhlb/cyanide, AGPL-3.0).
//
// A hook makes SpringBoard wait for this script, and the dock lays itself out while folders and apps open, so hooks there
// disturb those animations. The only one in here runs once, when a finger is lifted. always() costs nothing.
const VERSION = "0.1.2";
const DOCK = "SBFloatingDockController", LIBRARY_KEY = "SBAppLibraryInDockEnabled";
const has = (obj, sel) => !!obj && !!obj.respondsToSelector_(sel);
const ask = (obj, sel) => has(obj, sel) ? obj[sel]() : null;
const shared = name => { const c = cls(name); return c ? c.sharedInstance() : null; };
const defaults = () => cls("NSUserDefaults").standardUserDefaults();

// An iPhone answers no to these.
const gates = [always("+" + DOCK, "isFloatingDockSupported", 1), always("+" + DOCK, "isFloatingDockUtilitiesSupported", 1)];
// When the finger is lifted in an app, iOS keeps the dock only if the finger went as far as going home needs. Without that
// rule the other one decides alone: where the finger was heading has to be a quarter of the dock's height up.
const easy = always("SBHomeGestureDockSwitcherModifier", "_hasTraveledSufficientDistanceForHomeOrAppSwitcher", 1);

// iOS can still say no: the finger drifted sideways, or was moving down a little as it left the glass. Neither should cost
// the dock here. What counts is where the finger was: above the chosen share of the dock's height, the dock stays.
const GLIDE = 0.15;       // iOS lets the finger go on for this many seconds; here only upwards
const HOME = 4, SWITCHER = 3;
hook("SBHomeGestureDockSwitcherModifier", "_updateForGestureDidEndWithEvent:", (self, orig, event) => {
  const answer = orig(event);
  try {
    const share = Number(pref("share")) / 100;
    if (answer || !on || !pref("easy") || !(share > 0 && share <= 0.25)) return answer;
    const target = self.valueForKey_("_delegate");
    const going = target ? Number(target.currentFinalDestination()) : -1;
    if (going === HOME || going === SWITCHER) return answer;
    const canceled = !!event.isCanceled(), y = event.locationInContainerView()[1], speed = event.velocityInContainerView()[1];
    const line = self.switcherViewBounds()[3] - self.floatingDockHeight() * share;
    if (going === 0 && !canceled && y + Math.min(speed, 0) * GLIDE < line) return cls("SBPresentDockSwitcherEventResponse").alloc().init();
    log("Pad Dock: let go, going", going, "canceled", canceled, "y", Math.round(y), "line", Math.round(line), "speed", Math.round(speed));
    return answer;
  } catch (e) { log("Pad Dock:", String(e)); return answer; }
});

let ui = null;            // { context, scene, home, stock, dock }
let on = true, setLibraryKey = false;

function homeScene() {
  const windows = cls("UIApplication").sharedApplication().windows();
  for (const w of windows) if (String(w.class()) === "SBHomeScreenWindow" && w.windowScene()) return w.windowScene();
  return null;
}
function find() {
  const scene = homeScene(), context = ask(ask(scene, "delegate"), "_sbWindowSceneContext"), home = ask(scene, "homeScreenController");
  const list = shared("SBIconController").iconManager().rootFolderController().dockListView(), stock = list && list.superview();
  if (!home || !stock || !has(context, "setFloatingDockController:")) throw new Error("this iOS has no place for the dock");
  return { scene, context, home, stock, dock: context.floatingDockController() };
}
function make() {
  const empty = cls(DOCK).alloc(), { scene, home } = ui;
  if (!has(empty, "initWithWindowScene:homeScreenContextProvider:applicationController:") || !has(home, "_configureFloatingDockController:forWindowScene:"))
    throw new Error("this iOS makes the dock in another way");
  const dock = empty.initWithWindowScene_homeScreenContextProvider_applicationController_(scene, home, shared("SBApplicationController"));
  if (!dock) throw new Error("SpringBoard made no dock");
  home._configureFloatingDockController_forWindowScene_(dock, scene);
  if (has(home, "updateHomeScreenTraitOverridesForWindowScene:")) home.updateHomeScreenTraitOverridesForWindowScene_(scene);
  return dock;
}
// The App Library that opens from the dock is a second one. It asks for a gesture SpringBoard has already given to the
// first, which would end SpringBoard, so gestures are not handed out during this one call.
function makeLibrary() {
  const { context, scene, home, dock } = ui;
  if (context.modalLibraryController() || !has(home, "createModalLibraryControllerForWindowScene:")) return;
  let library = null;
  const pause = always("SBSystemGestureManager", "addGestureRecognizer:withType:", 0);
  try { library = home.createModalLibraryControllerForWindowScene_(scene); } finally { pause(false); }
  if (!library) return;
  context.setModalLibraryController_(library);
  const inside = ask(library, "libraryViewController"), view = dock.floatingDockViewController();
  if (inside && has(view, "configureForPresentingLibraryViewController:")) view.configureForPresentingLibraryViewController_(inside);
}
function useLibraryKey(value) {
  if (value === setLibraryKey || (value && defaults().boolForKey_(LIBRARY_KEY))) return;
  defaults().setBool_forKey_(value, LIBRARY_KEY);
  setLibraryKey = value;
}
function dress() {
  const view = ui.dock.floatingDockViewController(), library = !!pref("library"), count = Math.round(Number(pref("recents")) || 0);
  if (library) { useLibraryKey(true); makeLibrary(); } else useLibraryKey(false);
  if (has(view, "setLibraryPodIconEnabled:")) view.setLibraryPodIconEnabled_(library);
  if (library && has(view, "_rebuildLibraryPodIcon")) view._rebuildLibraryPodIcon();
  if (has(view, "setLibraryPodIconVisible:")) view.setLibraryPodIconVisible_(library);
  const model = ask(ask(view, "suggestionsViewController"), "suggestionsModel");
  if (has(model, "maxSuggestions") && Number(model.maxSuggestions()) !== count) {
    model.setValue_forKey_(count, "maxSuggestions");
    if (has(model, "_setRecentsEnabled:")) model._setRecentsEnabled_(count > 0);
    if (has(model, "_reloadRecentsAndSuggestions")) model._reloadRecentsAndSuggestions();
  }
  if (has(view, "_resizeDockForChangedNumberOfIconsAnimated:")) view._resizeDockForChangedNumberOfIconsAnimated_(false);
}
const show = value => { const w = ask(ui.dock, "floatingDockWindow"); if (w) w.setHidden_(!value); };
function apply() {
  try {
    gates.forEach(turn => turn(on));
    easy(on && !!pref("easy"));
    if (!on) {
      if (!ui) return;
      ui.context.setFloatingDockController_(null);              // ui keeps the dock for the next time
      show(false);
      ui.stock.setHidden_(false);
      useLibraryKey(false);
      return log("Pad Dock off");
    }
    if (!ui) { ui = find(); if (!ui.dock) ui.dock = make(); }
    ui.context.setFloatingDockController_(ui.dock);
    ui.stock.setHidden_(true);
    show(true);
    dress();
    log("Pad Dock", VERSION, "ready");
  } catch (e) {
    log("Pad Dock:", String(e));
    if (ui && ui.stock && !ui.dock) ui.stock.setHidden_(false);
    if (ui && !ui.dock) ui = null;
  }
}
onPrefs(apply);
onSwitch(value => { on = !!value; apply(); });
after(1, apply);
