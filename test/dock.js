// Runs PadDock/tweak.js against a pretend runtime and checks which releases keep the dock.
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "../source/tweaks/PadDock/tweak.js"), "utf8");
let release, flip, useDock, logs = [], later = [], prefs = { easy: true, share: 20, library: true, recents: 3 };
const KEEP = { dock: "stays", class: () => "SBPresentDockSwitcherEventResponse" };
const cls = n => n === "SBPresentDockSwitcherEventResponse" ? { alloc: () => ({ init: () => KEEP }) } : null;
new Function("cls", "always", "hook", "pref", "log", "onPrefs", "onSwitch", "after", "useDock", src + "\nuseDock(dock => { ui = dock && { dock }; });")(
  cls, () => () => {}, (c, s, f) => { release = f; }, k => prefs[k], (...a) => logs.push(a.join(" ")), () => {}, f => { flip = f; }, (s, f) => { later.push(f); }, f => { useDock = f; });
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
assert(logs.some(l => /canceled true/.test(l)));
const own = { class: () => "OwnResponse" }; assert.strictEqual(go({ y: 850, ios: own }), own);
// Every release is logged, also the ones iOS decides.
logs = []; later = []; go({ y: 780, v: 50, ios: own }); go({ y: 780, to: 4 });
assert.match(logs[0], /answer by iOS OwnResponse .* height 72 needs 20 dock 100 \| from 10 sideways 3 \| speed up -50 /);
assert.match(logs[1], /answer by nobody none \| going home /);
later.slice(0, 2).forEach(f => f()); assert.match(logs[2], /dock there after 0.3s unknown, 1.2s unknown/);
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
writable = false; go({ y: 780 }); assert.deepStrictEqual(settle(9, false), [1, 0]); writable = true;
for (const o of [{ y: 840 }, { y: 780, to: 4 }, { y: 780, to: 2 }, { y: 780, canceled: true }, { y: 780, ios: own }, { y: 780, to: 4, ios: KEEP }]) {
  go(o); assert.deepStrictEqual(settle(9, true), [], JSON.stringify(o));
}
useDock(null);
prefs.easy = false; leaves({ y: 780 }); prefs.easy = true;
flip(false); leaves({ y: 780 });
console.log("Pad Dock: all releases as expected");
