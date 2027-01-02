// Runs PadDock/tweak.js against a pretend runtime and checks which releases keep the dock.
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "../source/tweaks/PadDock/tweak.js"), "utf8");
let release, center, flip, useDock, logs = [], later = [], prefs = { easy: true, share: 20, library: true, recents: 3 };
const KEEP = { dock: "stays", class: () => "SBPresentDockSwitcherEventResponse" };
const DOCK_LIST = [0, 730.7, 393, 109.3], SCREEN = [0, 0, 393, 852];
const ROOT = { view: () => ({ bounds: () => SCREEN }), dockListView: () => ({ bounds: () => null, convertRect_toView_: () => DOCK_LIST }) };
const ICONS = { sharedInstance: () => ({ iconManager: () => ({ rootFolderController: () => ROOT }) }) };
const cls = n => n === "SBIconController" ? ICONS : n === "SBPresentDockSwitcherEventResponse" ? { alloc: () => ({ init: () => KEEP }) } : null;
new Function("cls", "always", "hook", "pref", "log", "onPrefs", "onSwitch", "after", "useDock", src + "\nuseDock(dock => { ui = dock && { dock }; });")(
  cls, () => () => {}, (c, s, f) => { if (s === "setCenteringRect:") center = f; else release = f; }, k => prefs[k], (...a) => logs.push(a.join(" ")), () => {}, f => { flip = f; }, (s, f) => { later.push(f); }, f => { useDock = f; });
// Dock height 100 on an 852 pt screen: the 20% line is at y 832.
const go = ({ y, v = 0, to = 0, canceled = false, side = false, ios = null }) => release({
  valueForKey_: () => ({ currentFinalDestination: () => to }), _rubberbandedOutOfDockHorizontally: () => side,
  switcherViewBounds: () => [0, 0, 393, 852], floatingDockHeight: () => 100,
}, () => ios, { isCanceled: () => canceled, locationInContainerView: () => [200, y], velocityInContainerView: () => [0, v],
  respondsToSelector_: () => true, translationInContainerView: () => [3, y - 842] });
const stays = o => assert.strictEqual(go(o), KEEP, JSON.stringify(o)), leaves = o => assert.strictEqual(go(o), null, JSON.stringify(o));
stays({ y: 780 }); stays({ y: 831 }); leaves({ y: 833 });
stays({ y: 845, v: -120 }); leaves({ y: 845, v: -80 });
stays({ y: 780, v: 900 }); stays({ y: 780, side: true });            // the two that 0.1.1 lost
for (const to of [1, 2, 3, 4]) leaves({ y: 780, to });
leaves({ y: 780, canceled: true });
const own = { class: () => "OwnResponse" }; assert.strictEqual(go({ y: 850, ios: own }), own);
// A dock that is to stay is asked for directly, once per release, and only then.
let asked = [], held, writable = true;
const hold = (level, allows) => ({ allows, respondsToSelector_: () => true, level: () => level, gesturePossible() { return this.allows; },
  setValue_forKey_(v, k) { assert.strictEqual(k, "gesturePossible"); if (writable) this.allows = !!v; } });
useDock({ respondsToSelector_: () => true, isFloatingDockPresented: () => true, activeAssertion: () => held,
  floatingDockRootViewController_modifyProgress_interactive_completion_: (root, progress, interactive, done) => {
    asked.push(progress); held = hold(12, held.allows); } });
const settle = (level, allows) => { const run = later; later = []; asked = []; held = hold(level, allows); run.forEach(f => f()); return asked; };
later = []; go({ y: 780, ios: KEEP }); go({ y: 780, ios: KEEP }); assert.deepStrictEqual(settle(9, true), [1]);
go({ y: 780 }); assert.deepStrictEqual(settle(9, true), [1]);
// The swipe's own hold is still there: the dock stays and can be put away. Any other hold that forbids it is respected.
go({ y: 780 }); assert.deepStrictEqual(settle(9, false), [1]); assert.strictEqual(held.level(), 12); assert.strictEqual(held.allows, true);
go({ y: 780 }); assert.deepStrictEqual(settle(12, false), [1]); assert.strictEqual(held.allows, true);
for (const other of [6, 10, 11, 13]) { go({ y: 780 }); assert.deepStrictEqual(settle(other, false), [], String(other)); }
assert.deepStrictEqual(logs, []);                                   // nothing is logged unless something is wrong
writable = false; go({ y: 780 }); assert.deepStrictEqual(settle(9, false), [1, 0]); writable = true;
for (const o of [{ y: 840 }, { y: 780, to: 4 }, { y: 780, to: 2 }, { y: 780, canceled: true }, { y: 780, ios: own }, { y: 780, to: 4, ios: KEEP }]) {
  go(o); assert.deepStrictEqual(settle(9, true), [], JSON.stringify(o));
}
// A folder of the dock that waits on the Home Screen is centered on the screen, not on the hidden stock dock.
const placed = rect => { let at; center(null, r => { at = r; }, rect); return at; };
assert.deepStrictEqual(placed([0, 730.67, 393, 109.33]), SCREEN); assert.deepStrictEqual(placed([0, 80, 393, 640]), [0, 80, 393, 640]);
flip(false); assert.deepStrictEqual(placed(DOCK_LIST), DOCK_LIST); flip(true); later = [];
useDock(null); assert.deepStrictEqual(placed(DOCK_LIST), DOCK_LIST);
prefs.easy = false; leaves({ y: 780 }); prefs.easy = true;
flip(false); leaves({ y: 780 });
console.log("Pad Dock: all releases as expected");
