export type Locale = "en-IN" | "hi";

const EN_IN_STRINGS = {
  // Chrome & Top Navbar
  "chrome.modeStrip": "SIMULATION · EXERCISE",
  "chrome.wordmark": "BHARAT-SHIELD",
  "chrome.version": "v5.1",
  "chrome.simulationBadge": "SIMULATION",
  "chrome.omnibarTrigger": "Search entities, layers, actions…",
  "chrome.omnibarShortcut": "⌘K",
  "chrome.conformalTag": "CONFORMAL",
  "chrome.costExchangeTag": "COST-EXCHANGE",
  "chrome.edgeOnlyOn": "EDGE-ONLY",
  "chrome.edgeOnlyOff": "CLOUD-HYBRID",
  "chrome.sceneDay": "Scene: Day",
  "chrome.sceneDusk": "Scene: Dusk",
  "chrome.sceneNight": "Scene: Night",
  "chrome.audioMuted": "Muted [M]",
  "chrome.audioOn": "Audio [M]",
  "chrome.perfBadge": "PERF",
  "chrome.notificationsLabel": "Notifications",
  "chrome.sectorPill": "RAIPUR · {tempC}°C · IFF {count}",

  // Left Icon Rail & Drawers
  "rail.layers": "Layers [L]",
  "rail.assets": "Assets [A]",
  "rail.data": "Data [D]",
  "rail.analytics": "Analytics [Y]",
  "rail.redteam": "Red-Team [R]",
  "rail.whatDoesThisShow": "What does this show?",

  // MIL-STD-2525D Symbology & Legend
  "symbology.hostile": "HOSTILE",
  "symbology.friendly": "FRIEND",
  "symbology.civil": "CIVIL",
  "symbology.weaponsLocked": "🔒 WEAPONS LOCKED",
  "symbology.predicted": "PRED",
  "symbology.cautionRoe": "ROE",
  "symbology.shadow": "SHADOW",
  "symbology.change": "CHANGE",
  "symbology.unknown": "UNK",
  "symbology.legendTitle": "MIL-STD-2525D Legend",

  // Entity Inspector
  "inspector.autoSelected": "Auto-selected",
  "inspector.newTopThreat": "New top threat: {label}",
  "inspector.selectAction": "Select",
  "inspector.pin": "Pin entity",
  "inspector.collapse": "Collapse inspector",
  "inspector.close": "Clear selection",
  "inspector.noSelection": "No entity selected — click a map object or press ⌘K",
  "inspector.multiSelectTitle": "{count} entities selected",
  "inspector.tabOverview": "Overview",
  "inspector.tabEvidence": "Evidence",
  "inspector.tabTimeline": "Timeline",
  "inspector.tabProvenance": "Provenance",
  "inspector.showOnMap": "Show on map",
  "inspector.aiTag": "AI",
  "inspector.ruleBasedTag": "RULE-BASED",
  "inspector.expandBrief": "Expand",
  "inspector.collapseBrief": "Collapse",
  "inspector.confidenceLabel": "Model confidence",
  "inspector.conformalCoverageLabel": "Conformal coverage",
  "inspector.counterfactualLabel": "Counterfactual flip",

  // Arm-Then-Confirm Effectors
  "effector.dazzle": "[1] Dazzle",
  "effector.hel": "[2] HEL",
  "effector.vls": "[3] VLS",
  "effector.ciws": "[4] CIWS",
  "effector.ewJam": "[5] EW Jam",
  "effector.armedBadge": "ARMED: {effector} ({seconds}s)",
  "effector.confirmHint": "Press Enter or click again to commit",
  "effector.holdToConfirm": "Hold 400ms to confirm",
  "effector.roeVeto": "ROE Veto",
  "effector.disarmHint": "Esc to disarm",

  // Bidirectional Timeline & What-If
  "timeline.now": "NOW",
  "timeline.live": "LIVE",
  "timeline.historical": "HISTORICAL",
  "timeline.predicted": "PREDICTED",
  "timeline.whatIf": "WHAT-IF",
  "timeline.returnToLive": "Return to LIVE",
  "timeline.whatIfPlaceholder": "What if fog=0.8 or NODE-01 offline?",
  "timeline.simulate": "Simulate",

  // System States & Accessibility
  "system.skeletonBoot": "Initializing C++20 Wasm physics kernel…",
  "system.staleChip": "STALE",
  "system.degradedChip": "DEGRADED",
  "system.edgeCached": "CACHED {time}",
  "system.emptyTracks": "Sector clear — zero active radar tracks",
  "system.webglLostBanner":
    "WebGL2 rendering context interrupted — attempting automatic recovery",
  "system.panelErrorRetry": "Retry",
  "system.skipToTrackList": "Skip to track list",

  // Notifications
  "notifications.critical": "Critical",
  "notifications.warning": "Warning",
  "notifications.info": "Info",
  "notifications.acknowledge": "Acknowledge",
  "notifications.exportHistory": "Export JSON",
  "notifications.clearHistory": "Clear",
} as const;

export type StringKey = keyof typeof EN_IN_STRINGS;

const HI_STRINGS: Record<StringKey, string> = {
  "chrome.modeStrip": "सिमुलेशन · अभ्यास",
  "chrome.wordmark": "भारत-शील्ड",
  "chrome.version": "v5.1",
  "chrome.simulationBadge": "सिमुलेशन",
  "chrome.omnibarTrigger": "लक्ष्य, लेयर, कमांड खोजें…",
  "chrome.omnibarShortcut": "⌘K",
  "chrome.conformalTag": "कन्फॉर्मल",
  "chrome.costExchangeTag": "लागत-विनिमय",
  "chrome.edgeOnlyOn": "एज-ऑनली",
  "chrome.edgeOnlyOff": "क्लाउड-हाइब्रिड",
  "chrome.sceneDay": "दृश्य: दिन",
  "chrome.sceneDusk": "दृश्य: संध्या",
  "chrome.sceneNight": "दृश्य: रात्रि",
  "chrome.audioMuted": "मूक [M]",
  "chrome.audioOn": "ध्वनि [M]",
  "chrome.perfBadge": "प्रदर्शन",
  "chrome.notificationsLabel": "सूचनाएं",
  "chrome.sectorPill": "रायपुर · {tempC}°C · IFF {count}",

  "rail.layers": "लेयर्स [L]",
  "rail.assets": "संपत्ति [A]",
  "rail.data": "डेटा [D]",
  "rail.analytics": "विश्लेषण [Y]",
  "rail.redteam": "रेड-टीम [R]",
  "rail.whatDoesThisShow": "यह क्या दर्शाता है?",

  "symbology.hostile": "शत्रु",
  "symbology.friendly": "मित्र",
  "symbology.civil": "नागरिक",
  "symbology.weaponsLocked": "🔒 हथियार लॉक",
  "symbology.predicted": "पूर्वानुमान",
  "symbology.cautionRoe": "ROE",
  "symbology.shadow": "छाया",
  "symbology.change": "बदलाव",
  "symbology.unknown": "अज्ञात",
  "symbology.legendTitle": "MIL-STD-2525D संकेत",

  "inspector.autoSelected": "स्वतः चयनित",
  "inspector.newTopThreat": "नया शीर्ष खतरा: {label}",
  "inspector.selectAction": "चुनें",
  "inspector.pin": "पिन करें",
  "inspector.collapse": "संक्षिप्त करें",
  "inspector.close": "चयन हटाएं",
  "inspector.noSelection": "कोई लक्ष्य चयनित नहीं — मानचित्र पर क्लिक करें या ⌘K दबाएं",
  "inspector.multiSelectTitle": "{count} इकाइयां चयनित",
  "inspector.tabOverview": "सारांश",
  "inspector.tabEvidence": "साक्ष्य",
  "inspector.tabTimeline": "समयरेखा",
  "inspector.tabProvenance": "स्रोत",
  "inspector.showOnMap": "मानचित्र पर दिखाएं",
  "inspector.aiTag": "AI",
  "inspector.ruleBasedTag": "नियम-आधारित",
  "inspector.expandBrief": "विस्तार",
  "inspector.collapseBrief": "संकुचित",
  "inspector.confidenceLabel": "मॉडल विश्वास",
  "inspector.conformalCoverageLabel": "कन्फॉर्मल कवरेज",
  "inspector.counterfactualLabel": "विपरीत परिदृश्य",

  "effector.dazzle": "[1] डैज़ल",
  "effector.hel": "[2] लेज़र HEL",
  "effector.vls": "[3] VLS",
  "effector.ciws": "[4] CIWS",
  "effector.ewJam": "[5] EW जैम",
  "effector.armedBadge": "सशस्त्र: {effector} ({seconds}s)",
  "effector.confirmHint": "पुष्टि के लिए Enter दबाएं या पुनः क्लिक करें",
  "effector.holdToConfirm": "पुष्टि हेतु 400ms दबाए रखें",
  "effector.roeVeto": "ROE निषेध",
  "effector.disarmHint": "निरस्त हेतु Esc",

  "timeline.now": "अभी",
  "timeline.live": "लाइव",
  "timeline.historical": "ऐतिहासिक",
  "timeline.predicted": "पूर्वानुमानित",
  "timeline.whatIf": "यदि-तो",
  "timeline.returnToLive": "लाइव पर लौटें",
  "timeline.whatIfPlaceholder": "यदि कोहरा=0.8 या NODE-01 ऑफलाइन हो?",
  "timeline.simulate": "चलाएं",

  "system.skeletonBoot": "C++20 Wasm भौतिकी कर्नेल प्रारंभ हो रहा है…",
  "system.staleChip": "पुराना डेटा",
  "system.degradedChip": "सीमित",
  "system.edgeCached": "कैश्ड {time}",
  "system.emptyTracks": "क्षेत्र सुरक्षित — कोई सक्रिय रडार ट्रैक नहीं",
  "system.webglLostBanner":
    "WebGL2 रेंडरिंग संदर्भ बाधित — स्वतः पुनर्प्राप्ति प्रयास जारी",
  "system.panelErrorRetry": "पुनः प्रयास",
  "system.skipToTrackList": "ट्रैक सूची पर जाएं",

  "notifications.critical": "गंभीर",
  "notifications.warning": "चेतावनी",
  "notifications.info": "सूचना",
  "notifications.acknowledge": "स्वीकार करें",
  "notifications.exportHistory": "JSON निर्यात",
  "notifications.clearHistory": "साफ़ करें",
};

export const STRINGS: Readonly<Record<Locale, Readonly<Record<StringKey, string>>>> =
  {
    "en-IN": EN_IN_STRINGS,
    hi: HI_STRINGS,
  };

export function t(key: StringKey, locale?: Locale): string;
export function t(
  key: StringKey,
  params?: Record<string, string | number>,
  locale?: Locale
): string;
export function t(
  key: StringKey,
  paramsOrLocale?: Record<string, string | number> | Locale,
  maybeLocale: Locale = "en-IN"
): string {
  const isLocaleArg = typeof paramsOrLocale === "string";
  const locale: Locale = isLocaleArg ? paramsOrLocale : maybeLocale;
  const params = isLocaleArg ? undefined : paramsOrLocale;

  const dict = STRINGS[locale] ?? EN_IN_STRINGS;
  const template = dict[key] ?? EN_IN_STRINGS[key];
  if (!params) return template;

  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    if (Object.prototype.hasOwnProperty.call(params, token)) {
      return String(params[token]);
    }
    return match;
  });
}
