// Runs PadDock/tweak.js against a pretend runtime and checks which releases keep the dock.
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "../source/tweaks/PadDock/tweak.js"), "utf8");
let release, flip, logs = [], prefs = { easy: true, share: 20, library: true, recents: 3 };
const KEEP = { dock: "stays" };
const cls = n => n === "SBPresentDockSwitcherEventResponse" ? { alloc: () => ({ init: () => KEEP }) } : null;
new Function("cls", "always", "hook", "pref", "log", "onPrefs", "onSwitch", "after", src)(
  cls, () => () => {}, (c, s, f) => { release = f; }, k => prefs[k], (...a) => logs.push(a.join(" ")), () => {}, f => { flip = f; }, () => {});
// Dock height 100 on an 852 pt screen: the 20% line is at y 832.
const go = ({ y, v = 0, to = 0, canceled = false, side = false, ios = null }) => release({
  valueForKey_: () => ({ currentFinalDestination: () => to }), _rubberbandedOutOfDockHorizontally: () => side,
  switcherViewBounds: () => [0, 0, 393, 852], floatingDockHeight: () => 100,
}, () => ios, { isCanceled: () => canceled, locationInContainerView: () => [200, y], velocityInContainerView: () => [0, v] });
const stays = o => assert.strictEqual(go(o), KEEP, JSON.stringify(o)), leaves = o => assert.strictEqual(go(o), null, JSON.stringify(o));
stays({ y: 780 }); stays({ y: 831 }); leaves({ y: 833 });
stays({ y: 845, v: -120 }); leaves({ y: 845, v: -80 });
stays({ y: 780, v: 900 }); stays({ y: 780, side: true });            // the two that 0.1.1 lost
for (const to of [1, 2, 3, 4]) leaves({ y: 780, to });
leaves({ y: 780, canceled: true });
assert(logs.some(l => /canceled true/.test(l)));
const own = {}; assert.strictEqual(go({ y: 850, ios: own }), own);
prefs.easy = false; leaves({ y: 780 }); prefs.easy = true;
flip(false); leaves({ y: 780 });
console.log("Pad Dock: all releases as expected");
