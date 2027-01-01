const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

// Load tweak.js in a mock jinsb runtime so we test both the pure state machine and the hook wiring.
function makeHarness(overrides = {}) {
  let now = 0;
  const timers = [];
  const hooks = {};
  const logs = [];
  const calls = { volEvents: [], volDeltas: 0, tracks: [], toggles: 0, haptics: 0 };
  const state = Object.assign({
    playing: true, paused: false, screenOn: true,
    lockDown: false, shotState: 0, shutState: 0, bandits: 0, legacy: 0,
    overrideUp: false, overrideDown: false, ringerHUD: false, ringerAlert: false, sos: false, sound: false,
    callCount: 0, inCall: false, ftActive: false, ftInvite: false,
    category: "Audio/Video", throwMedia: false, throwSnapshot: false
  }, overrides.state);
  const prefs = Object.assign({
    hold: 0.45, swap: false, paused: false, repeat: false,
    haptic: "Medium", both: false, screenoff: false
  }, overrides.prefs);
  let prefCb = null, switchCb = null;

  const media = {
    respondsToSelector_: () => true,
    isPlaying: () => { if (state.throwSnapshot) throw new Error("boom"); return state.playing; },
    isPaused: () => state.paused,
    changeTrack_eventSource_: (dir, src) => { if (state.throwMedia) throw new Error("media boom"); calls.tracks.push([dir, src]); },
    togglePlayPauseForEventSource_: () => { calls.toggles++; }
  };
  const app = {
    respondsToSelector_: () => true,
    lockHardwareButton: () => ({ respondsToSelector_: () => true, isButtonDown: () => state.lockDown }),
    volumeHardwareButton: () => ({
      respondsToSelector_: () => true,
      valueForKey_: k => k === "_screenshotGestureRecognizer"
        ? { respondsToSelector_: () => true, state: () => state.shotState }
        : { respondsToSelector_: () => true, state: () => state.shutState },
      buttonActions: () => ({
        respondsToSelector_: () => true,
        valueForKey_: () => ({ respondsToSelector_: () => true, count: () => state.bandits })
      })
    }),
    appsRegisteredForVolumeEvents: () => state.legacy ? ["com.example.cam"] : [],
    physicalButtonSceneOverrideManager: () => ({
      valueForKey_: k => (k === "_volumeUpButtonRequest" && state.overrideUp) || (k === "_volumeDownButtonRequest" && state.overrideDown) ? {} : null
    }),
    ringerControl: () => ({
      valueForKey_: k => (k === "_ringerHUDViewController" && state.ringerHUD) || (k === "_ringerAlertElement" && state.ringerAlert) ? {} : null
    })
  };
  const vc = {
    respondsToSelector_: () => true,
    valueForKey_: k => {
      if (k === "_telephonyManager") return {
        respondsToSelector_: () => true, callCount: () => state.callCount,
        inCall: () => state.inCall, incomingCallExists: () => false,
        activeCallExists: () => false, outgoingCallExists: () => false
      };
      if (k === "_conferenceManager") return {
        respondsToSelector_: () => true,
        activeFaceTimeCallExists: () => state.ftActive,
        faceTimeInvitationExists: () => state.ftInvite
      };
      if (k === "_avCache") return { respondsToSelector_: () => true, activeCategoryName: () => state.category };
      return null;
    }
  };
  const classes = {
    SBVolumeControl: { respondsToSelector_: () => true },
    SBVolumeHardwareButtonActions: { respondsToSelector_: () => true },
    SBMediaController: { respondsToSelector_: () => true, sharedInstance: () => media },
    UIApplication: { sharedApplication: () => app },
    SBSOSEventHandler: { respondsToSelector_: () => true, sharedInstance: () => ({ respondsToSelector_: () => true, isSOSActive: () => state.sos }) },
    SBSoundController: { respondsToSelector_: () => true, sharedInstance: () => ({ respondsToSelector_: () => true, isPlayingAnySound: () => state.sound }) },
    SBBacklightController: { respondsToSelector_: () => true, sharedInstanceForMainDisplayIfExists: () => ({ respondsToSelector_: () => true, screenIsOn: () => state.screenOn }) },
    UIImpactFeedbackGenerator: { alloc: () => ({ initWithStyle_: () => ({ respondsToSelector_: () => true, prepare: () => {}, impactOccurred: () => { calls.haptics++; } }) }) }
  };

  const ctx = {
    cls: name => classes[name] || null,
    hook: (c, s, fn) => { hooks[`${c} ${s}`] = fn; },
    after: (sec, fn) => { timers.push({ at: now + sec, fn }); },
    pref: k => prefs[k],
    onPrefs: fn => { prefCb = fn; },
    onSwitch: fn => { switchCb = fn; },
    log: (...args) => { logs.push(args.join(" ")); }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("source/tweaks/SkipButtons/tweak.js", "utf8"), ctx);

  const origButton = (t, d) => { calls.volEvents.push([t, d]); if (d) calls.volDeltas++; };
  const origDelta = () => { calls.volDeltas++; };
  const btn = (t, d) => hooks["SBVolumeControl handleVolumeButtonWithType:down:"](vc, origButton, t, d);
  const delta = d => hooks["SBVolumeControl changeVolumeByDelta:"](vc, origDelta, d);
  const cancel = () => hooks["SBVolumeHardwareButtonActions cancelVolumePress"]({}, () => {});
  const setPref = (k, v) => { prefs[k] = v; if (prefCb) prefCb(); };
  const setSwitch = v => { if (switchCb) switchCb(v); };
  const advance = sec => {
    const target = now + sec;
    while (true) {
      timers.sort((a, b) => a.at - b.at);
      if (!timers.length || timers[0].at > target + 1e-9) break;
      const t = timers.shift();
      now = t.at;
      t.fn();
    }
    now = target;
  };
  return { state, calls, logs, btn, delta, cancel, setPref, setSwitch, advance };
}

// 1. Short press while playing -> delayed until up, exactly 1 volume change, 0 skips
{
  const h = makeHarness();
  h.btn(102, 1);
  assert.strictEqual(h.calls.volDeltas, 0);
  h.advance(0.15);
  assert.strictEqual(h.calls.tracks.length, 0);
  h.btn(102, 0);
  assert.deepStrictEqual(h.calls.volEvents, [[102, 1], [102, 0]]);
  assert.strictEqual(h.calls.volDeltas, 1);
  h.advance(1.0);
  assert.strictEqual(h.calls.tracks.length, 0);
}

// 2. Hold past threshold -> next (2) for up, prev (1) for down, 0 volume changes
{
  const h = makeHarness();
  h.btn(102, 1);
  h.advance(0.45);
  assert.deepStrictEqual(h.calls.tracks, [[2, 0]]);
  assert.strictEqual(h.calls.haptics, 1);
  h.advance(1.5); // repeat=false -> no second skip
  assert.strictEqual(h.calls.tracks.length, 1);
  h.btn(102, 0);
  assert.strictEqual(h.calls.volDeltas, 0);

  h.btn(103, 1);
  h.advance(0.45);
  h.btn(103, 0);
  assert.deepStrictEqual(h.calls.tracks, [[2, 0], [1, 0]]);
  assert.strictEqual(h.calls.volDeltas, 0);
  assert.strictEqual(h.calls.haptics, 2);
}

// 3. Hold with key repeat (direct changeVolumeByDelta:) -> swallowed, 0 volume changes
{
  const h = makeHarness();
  h.btn(102, 1);
  h.advance(0.2);
  h.delta(0.0625);
  h.delta(0.0625);
  h.advance(0.3);
  h.delta(0.0625);
  h.btn(102, 0);
  assert.strictEqual(h.calls.volDeltas, 0);
  assert.deepStrictEqual(h.calls.tracks, [[2, 0]]);
}

// 4. Repeat pref on -> skips every 1.2s while held, stops on release
{
  const h = makeHarness({ prefs: { repeat: true, swap: true, haptic: "Off" } });
  h.btn(102, 1);
  h.advance(0.45);
  assert.deepStrictEqual(h.calls.tracks, [[1, 0]]); // swapped: up -> prev (1)
  h.advance(1.2);
  assert.deepStrictEqual(h.calls.tracks, [[1, 0], [1, 0]]);
  h.btn(102, 0);
  h.advance(2.0);
  assert.strictEqual(h.calls.tracks.length, 2);
  assert.strictEqual(h.calls.haptics, 0);
}

// 5. Nothing playing -> pure pass-through (stock volume immediately on down)
{
  const h = makeHarness({ state: { playing: false, paused: true } });
  h.btn(102, 1);
  assert.strictEqual(h.calls.volDeltas, 1);
  h.advance(0.6);
  h.btn(102, 0);
  assert.strictEqual(h.calls.tracks.length, 0);
  assert.deepStrictEqual(h.calls.volEvents, [[102, 1], [102, 0]]);

  // paused=true allows skipping while paused
  h.setPref("paused", true);
  h.btn(103, 1);
  h.advance(0.45);
  h.btn(103, 0);
  assert.deepStrictEqual(h.calls.tracks, [[1, 0]]);
  assert.strictEqual(h.calls.volDeltas, 1);
}

// 6. Both buttons chord -> toggle play/pause, 0 volume changes, 0 skips
{
  const h = makeHarness({ prefs: { both: true } });
  h.btn(102, 1);
  h.advance(0.05);
  h.btn(103, 1);
  assert.strictEqual(h.calls.toggles, 1);
  assert.strictEqual(h.calls.haptics, 1);
  h.btn(102, 0);
  h.btn(103, 0);
  h.advance(1.0);
  assert.strictEqual(h.calls.volDeltas, 0);
  assert.strictEqual(h.calls.tracks.length, 0);
}

// 7. System guards: lock/screenshot/shutdown/bandits/legacy/override/ringer/sos/sound/call/alarm/screenoff
for (const [label, patch] of [
  ["lockDown", { lockDown: true }],
  ["screenshot", { shotState: 1 }],
  ["shutdown", { shutState: 2 }],
  ["bandits", { bandits: 1 }],
  ["legacy", { legacy: 1 }],
  ["overrideUp", { overrideUp: true }],
  ["overrideDown", { overrideDown: true }],
  ["ringerHUD", { ringerHUD: true }],
  ["ringerAlert", { ringerAlert: true }],
  ["sos", { sos: true }],
  ["sound", { sound: true }],
  ["call", { callCount: 1 }],
  ["inCall", { inCall: true }],
  ["ftActive", { ftActive: true }],
  ["ftInvite", { ftInvite: true }],
  ["alarm", { category: "Alarm" }],
  ["ringtone", { category: "Ringtone" }]
]) {
  const h = makeHarness({ state: patch });
  h.btn(102, 1);
  assert.strictEqual(h.calls.volDeltas, 1, `${label} should pass through immediately`);
  h.advance(0.6);
  h.btn(102, 0);
  assert.strictEqual(h.calls.tracks.length, 0, `${label} must not skip`);
}

// screenoff pref
{
  const h = makeHarness({ prefs: { screenoff: true }, state: { screenOn: true } });
  h.btn(102, 1);
  assert.strictEqual(h.calls.volDeltas, 1);
  h.btn(102, 0);
  h.state.screenOn = false;
  h.btn(102, 1);
  h.advance(0.45);
  h.btn(102, 0);
  assert.deepStrictEqual(h.calls.tracks, [[2, 0]]);
}

// 8. cancelVolumePress aborts pending hold without replaying volume or skipping
{
  const h = makeHarness();
  h.btn(102, 1);
  h.advance(0.1);
  h.cancel();
  h.advance(1.0);
  h.btn(102, 0);
  assert.strictEqual(h.calls.volDeltas, 0);
  assert.strictEqual(h.calls.tracks.length, 0);
}

// 9. Script error falls back to orig so button is never dead
{
  const h = makeHarness({ state: { throwSnapshot: true } });
  h.btn(102, 1);
  h.btn(102, 0);
  assert.deepStrictEqual(h.calls.volEvents, [[102, 1], [102, 0]]);
  assert.strictEqual(h.calls.volDeltas, 1);
  assert(h.logs.some(l => l.includes("boom")));
}

// 10. Switch off invalidates pending timer and passes through
{
  const h = makeHarness();
  h.btn(102, 1);
  h.setSwitch(false);
  h.advance(1.0);
  assert.strictEqual(h.calls.tracks.length, 0);
  h.btn(102, 1);
  h.btn(102, 0);
  assert.strictEqual(h.calls.volDeltas, 1);
}

console.log("skipbuttons tests passed");
