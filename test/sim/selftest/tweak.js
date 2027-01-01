// Selftest for the jinsb iOS simulator runtime.
function check(name, ok, detail) {
  log((ok ? "PASS" : "FAIL") + " " + name + (detail !== undefined ? ": " + detail : ""));
}
function fails(name, fn) {
  try { fn(); check(name, false, "expected throw"); }
  catch (e) { check(name, true, String(e)); }
}

// 1. device & cls/views
check("device", !!device && device.duo === false && device.width > 0 && device.scale > 0, JSON.stringify(device));
check("cls-missing", cls("NoSuchClassXYZ") === null);
check("views", views("UIWindow").length > 0, views("UIWindow").length);

// 2. strings / arrays / dicts / Proxy call & toString
const set = cls("NSMutableSet").set();
set.addObject_("val");
check("proxy-obj", set.containsObject_("val") === true);
check("proxy-call", set.call("containsObject:", "val") === true);
check("proxy-toString", String(cls("UIView")) === "UIView");
const dict = cls("NSDictionary").dictionaryWithDictionary_({ k: "val", n: 42 });
check("dict-roundtrip", dict.k === "val" && dict.n === 42, JSON.stringify(dict));
const arr = cls("NSArray").arrayWithArray_([1, "two", { a: true }]);
check("array-roundtrip", arr.length === 3 && arr[1] === "two" && arr[2].a === true, JSON.stringify(arr));

// 3. struct args & results
const v = cls("UIView").alloc().initWithFrame_([10, 20, 100, 50]);
const fr = v.frame();
check("struct-rect", fr[0] === 10 && fr[1] === 20 && fr[2] === 100 && fr[3] === 50, JSON.stringify(fr));

// 4. UIColor / CGColor round trip
const red = cls("UIColor").redColor();
v.layer().setBorderColor_(red.CGColor());
check("cgcolor-roundtrip", v.layer().borderColor() !== null && v.layer().borderColor() !== 0);

// 5. NSData base64 -> UIImage (1x1 PNG)
const b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const data = cls("NSData").alloc().initWithBase64EncodedString_options_(b64, 0);
const img = cls("UIImage").imageWithData_(data);
check("data-to-image", !!img && img.size()[0] === 1 && img.size()[1] === 1, img && JSON.stringify(img.size()));

// 6. SEL argument
const btn = cls("UIButton").buttonWithType_(0);
btn.addTarget_action_forControlEvents_(btn, "description", 64);
check("sel-arg", btn.allTargets().count() >= 1);

// 7. hook with orig, changed return, and undefined fallback
hook("UIView", "tag", (self, orig) => {
  const base = orig();
  return self.isEqual_(v) ? base + 7 : undefined;
});
v.setTag_(5);
const v2 = cls("UIView").alloc().initWithFrame_([0, 0, 1, 1]);
v2.setTag_(9);
check("hook-change", v.tag() === 12, v.tag());
check("hook-undef-orig", v2.tag() === 9, v2.tag());

// 8. always on/off
const turn = always("UIView", "isUserInteractionEnabled", 0);
check("always-on", v.isUserInteractionEnabled() === false);
turn(false);
check("always-off", v.isUserInteractionEnabled() === true);

// 9. prefs & switch handlers
check("pref-default", pref("greeting") === "hello" && pref("count") === 3);
onPrefs(() => log("EVENT onPrefs " + pref("greeting") + " " + pref("count")));
onSwitch(on => log("EVENT onSwitch " + on));

// 10. failure cases
fails("fail-missing-method", () => v.noSuchMethodXYZ_());
fails("fail-arg-count", () => v.setTag_(1, 2));
fails("fail-struct-type", () => v.setFrame_("not-a-struct"));
fails("fail-block-arg", () => cls("UIView").animateWithDuration_animations_(0.1, () => {}));

// 11. after / every / stop
let ticks = 0;
const stop = every(0.05, () => {
  ticks++;
  if (ticks >= 2) { stop(); check("every-stop", true, ticks); }
});
after(0.05, () => check("after", true));
