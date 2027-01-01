// Instagram Lite - runs in the Instagram app ("app" in package.json).
// The places it hooks are the ones SCInsta found (https://github.com/SoCuul/SCInsta, GPL-3.0).

// always() works on every thread and costs nothing: these objects only exist to fetch or show ads.
const groups = {
  noads: [
    ["IGStoryAdPool", "initWithUserSession:", 0],
    ["IGStoryAdsManager", "initWithUserSession:storyViewerLoggingContext:storyFullscreenSectionLoggingContext:viewController:", 0],
    ["IGStoryAdsFetcher", "initWithUserSession:delegate:", 0],
    ["IGStoryAdsResponseParser", "parsedObjectFromResponse:", 0],
    ["IGStoryAdsResponseParser", "initWithReelStore:", 0],
    ["IGStoryAdsOptInTextView", "initWithBrandedContentStyledString:sponsoredPostLabel:", 0],
    ["IGSundialAdsResponseParser", "parsedObjectFromResponse:", 0],
    ["IGSundialAdsResponseParser", "initWithMediaStore:userStore:", 0]],
  noshop: [
    ["_TtC35IGCommentThreadCommerceCarouselPill31IGCommentThreadCommerceCarousel", "initWithFrame:pillText:pillStyle:", 0],
    ["_TtC27IGShoppableEverythingCommon23IGRapEntrypointResolver", "initWithLauncherSet:", 0]],
};
const switches = [];
for (const key in groups)
  for (const [c, sel, value] of groups[key]) {
    try { switches.push([always(c, sel, value), key]); } catch (e) { log("skipped " + c + " " + sel + ": " + e); }
  }

// What a class is gets asked once: every question costs a call into the app.
const kinds = {};
function kindOf(item) {
  const name = String(item.class());
  if (kinds[name]) return kinds[name];
  const is = c => { const k = cls(c); return !!(k && item.isKindOfClass_(k)); };
  let kind = "other";
  if (is("IGAdItem")) kind = "ad";
  else if (is("IGDiscoveryGridItem")) kind = "grid";
  else if (is("IGFeedItem")) kind = "post";
  return (kinds[name] = kind);
}
const yes = (item, sel) => !!(item.respondsToSelector_(sel) && item[sel]());
function isAd(item) {
  try {
    if (!item || typeof item !== "object") return false;
    const kind = kindOf(item);
    if (kind === "ad") return true;
    if (kind === "post") return yes(item, "isSponsored") || yes(item, "isSponsoredApp");
    if (kind === "grid") { const model = item.model(); return !!model && kindOf(model) === "ad"; }
  } catch (e) { /* an item that cannot be read stays */ }
  return false;
}

// Every list asks its data source for its items here, on the main thread.
const lists = ["IGMainFeedListAdapterDataSource", "IGSundialFeedDataSource", "IGContextualFeedViewController",
  "IGVideoFeedViewController", "IGChainingFeedViewController", "IGExploreListKitDataSource",
  "_TtC28IGExploreViewControllerSwift26IGExploreListKitDataSource"];
for (const c of lists) {
  try {
    hook(c, "objectsForListAdapter:", (self, orig, adapter) => {
      const items = orig(adapter);
      if (!pref("noads") || !Array.isArray(items)) return items;
      const kept = items.filter(item => !isAd(item));
      if (kept.length === items.length) return items;
      log(c + ": " + (items.length - kept.length) + " ads left out");
      return kept;
    });
  } catch (e) { log("skipped " + c + ": " + e); }
}

function apply() { for (const [turn, key] of switches) turn(!!pref(key)); }
apply();
onPrefs(apply);
log("Instagram Lite loaded");
