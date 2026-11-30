// Advently – native Hülle (Adventskalender & Wichteln) mit Expo.
// Lädt die gehostete Web-App (extra.serverUrl in app.json) und ergänzt sie um
// Deep Links, Zurück-Taste, Teilen, Haptik, externe Links, Downloads und Push.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import * as Haptics from "expo-haptics";
import * as Device from "expo-device";
import * as SplashScreen from "expo-splash-screen";
import Constants from "expo-constants";
import NetInfo from "@react-native-community/netinfo";
import * as TaskManager from "expo-task-manager";
import * as BackgroundTask from "expo-background-task";
import * as SecureStore from "expo-secure-store";
import { kalenderFromCalendar, nightsFromPlan } from "./widgets/widgetData";

SplashScreen.preventAutoHideAsync().catch(() => {});

const SERVER_URL = String(Constants.expoConfig?.extra?.serverUrl || "https://adventskalender.example.ch").replace(/\/+$/, "");
const SERVER_ORIGIN = new URL(SERVER_URL).origin;
const BG = "#0b1120";

// Expo Go (SDK 53+) throws as soon as expo-notifications is loaded on Android,
// because remote push was removed from Expo Go. So the module is only required
// in real builds (development, preview, production); in Expo Go push is off.
const IN_EXPO_GO = Constants.executionEnvironment === "storeClient" || Constants.appOwnership === "expo";
let Notifications = null;
if (!IN_EXPO_GO) {
  try {
    Notifications = require("expo-notifications");
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
  } catch (err) {
    console.warn("Push nicht verfügbar:", err?.message);
    Notifications = null;
  }
}

// Widget (Startbildschirm): gibt es nur in echten Builds (nicht in Expo Go) und nur, wenn das Paket dabei ist.
let Widget = null;
if (!IN_EXPO_GO) {
  try { Widget = require("./widgets/AdventlyWidget").default; } catch (err) { console.warn("Widget nicht verfügbar:", err?.message); Widget = null; }
}

// Schickt den Stand der Seiten (Wichteltür, Kalender) an das Widget. iOS bekommt eine Zeitleiste,
// damit sich Countdown und "Heute Nacht" auch ohne App-Start jeden Tag weiterschalten; Android einen Schnappschuss.
function pushWidget(data) {
  if (!Widget || !data || typeof data !== "object") return;
  try {
    const now = new Date();
    const xmasYear = now.getMonth() === 11 && now.getDate() > 24 ? now.getFullYear() + 1 : now.getFullYear();
    const props = { ...data, christmas: data.christmas && Number(String(data.christmas).slice(0, 4)) >= xmasYear ? data.christmas : `${xmasYear}-12-24` };
    if (Platform.OS === "ios" && typeof Widget.updateTimeline === "function") {
      const entries = [{ date: now, props }];
      for (let i = 1; i <= 14; i++) entries.push({ date: new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 0, 5, 0), props });
      Widget.updateTimeline(entries);
    } else if (typeof Widget.updateSnapshot === "function") {
      Widget.updateSnapshot(props);
    }
  } catch (err) {
    console.warn("Widget-Update fehlgeschlagen:", err?.message);
  }
}

// ── Widget im Hintergrund aktualisieren ──────────────────────────────────────
// Die Seiten melden die Freigabe-Tokens (Wichteltür, Kalender). Daraus holt ein Hintergrund-Auftrag
// regelmässig frische Daten vom Server und schreibt sie ins Widget – auch wenn die App zu ist.
// Wann das System den Auftrag wirklich startet, entscheidet es selbst (iOS oft nachts, Android alle paar Stunden).
const WIDGET_TASK = "advently-widget-refresh";
const TOKENS_KEY = "advently_widget_tokens";

async function saveWidgetTokens(data) {
  try {
    const cur = JSON.parse((await SecureStore.getItemAsync(TOKENS_KEY)) || "{}");
    const next = { ...cur };
    for (const k of ["tuerToken", "calToken", "calUser"]) if (typeof data?.[k] === "string") next[k] = data[k];
    await SecureStore.setItemAsync(TOKENS_KEY, JSON.stringify(next));
  } catch (err) { console.warn("Widget-Tokens nicht gespeichert:", err?.message); }
}

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}

async function refreshWidgetFromServer() {
  if (!Widget) return false;
  const tokens = JSON.parse((await SecureStore.getItemAsync(TOKENS_KEY)) || "{}");
  const props = {};
  if (tokens.tuerToken) {
    try { Object.assign(props, nightsFromPlan(await getJson(`${SERVER_URL}/api/wichteltuer/s/${encodeURIComponent(tokens.tuerToken)}`)) || {}); } catch (err) { console.warn("Wichteltür-Daten:", err?.message); }
  }
  if (tokens.calToken) {
    try {
      const k = kalenderFromCalendar(await getJson(`${SERVER_URL}/api/calendar/${encodeURIComponent(tokens.calToken)}?user=${encodeURIComponent(tokens.calUser || "")}`));
      if (k) props.kalender = k;
    } catch (err) { console.warn("Kalender-Daten:", err?.message); }
  }
  if (!Object.keys(props).length) return false;
  props.updatedAt = new Date().toISOString();
  pushWidget(props);
  return true;
}

if (!IN_EXPO_GO) {
  try {
    TaskManager.defineTask(WIDGET_TASK, async () => {
      try { return (await refreshWidgetFromServer()) ? BackgroundTask.BackgroundTaskResult.Success : BackgroundTask.BackgroundTaskResult.Failed; }
      catch (err) { console.warn("Widget-Auftrag:", err?.message); return BackgroundTask.BackgroundTaskResult.Failed; }
    });
  } catch (err) { console.warn("Hintergrund-Auftrag nicht definiert:", err?.message); }
}

async function ensureWidgetTask() {
  if (IN_EXPO_GO || !Widget) return;
  try {
    if (await TaskManager.isTaskRegisteredAsync(WIDGET_TASK)) return;
    await BackgroundTask.registerTaskAsync(WIDGET_TASK, { minimumInterval: 60 });
  } catch (err) { console.warn("Hintergrund-Auftrag nicht registriert:", err?.message); }
}

// expo-print (AirPrint) only exists in builds that ship it; older builds fall back to an in-page preview.
let Print = null;
try { Print = require("expo-print"); } catch (_) { Print = null; }

// Runs inside the page before anything else: tells native.js it lives in the app.
const INJECTED_BEFORE_LOAD = `
  window.__NATIVE_APP = { platform: ${JSON.stringify(Platform.OS)}, runtime: "expo", print: ${Print ? "true" : "false"} };
  true;
`;

// Turns an incoming deep link (https://server/c/…, adventskalender://c/…) into a path on the server.
function pathFromDeepLink(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.origin === SERVER_ORIGIN) return u.pathname + u.search + u.hash;
    if (u.protocol === "adventskalender:") {
      // adventskalender://open?path=/e/abc?payment=success – the return from a browser sheet (Stripe).
      if (u.host === "open" && u.searchParams.get("path")) {
        const p = u.searchParams.get("path");
        return p.startsWith("/") && !p.startsWith("//") ? p : "/";
      }
      const path = `/${(u.host || "") + u.pathname}`.replace(/\/{2,}/g, "/");
      return path + u.search + u.hash;
    }
  } catch (_) { /* ignore */ }
  return null;
}

// Push payloads may carry a relative path or a full URL; always return a path on our server.
function pathFromPush(url) {
  if (typeof url !== "string" || !url) return null;
  if (/^https?:\/\//i.test(url)) {
    try { const u = new URL(url); return u.origin === SERVER_ORIGIN ? u.pathname + u.search + u.hash : null; } catch (_) { return null; }
  }
  return url.startsWith("/") && !url.startsWith("//") ? url : `/${url}`;
}

async function registerForPush() {
  if (!Device.isDevice || !Notifications) return null;
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", { name: "Erinnerungen", importance: Notifications.AndroidImportance.DEFAULT, sound: "default" });
    }
    const { status: existing } = await Notifications.getPermissionsAsync();
    let status = existing;
    if (existing !== "granted") ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== "granted") return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
    const token = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    return token?.data || null;
  } catch (err) {
    console.warn("Push-Registrierung fehlgeschlagen:", err?.message);
    return null;
  }
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Shell />
    </SafeAreaProvider>
  );
}

function Shell() {
  const webRef = useRef(null);
  const [initialPath, setInitialPath] = useState(null); // null = still resolving the launch URL
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(null);
  const [offline, setOffline] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const pushToken = useRef(null);

  // Launch URL (cold start via deep link or notification) decides the first page.
  useEffect(() => {
    (async () => {
      const launchUrl = await Linking.getInitialURL();
      const lastNotification = Notifications ? await Notifications.getLastNotificationResponseAsync().catch(() => null) : null;
      const fromNotification = lastNotification?.notification?.request?.content?.data?.url;
      setInitialPath(pathFromDeepLink(launchUrl) || pathFromPush(fromNotification) || "/");
    })();
  }, []);

  // Deep links while running.
  useEffect(() => {
    const sub = Linking.addEventListener("url", ({ url }) => {
      const path = pathFromDeepLink(url);
      if (path) navigateTo(path);
    });
    return () => sub.remove();
  }, [navigateTo]);

  // Tapping a notification opens the page it points to.
  useEffect(() => {
    if (!Notifications) return undefined;
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      const path = pathFromPush(resp.notification.request.content.data?.url);
      if (path) navigateTo(path);
    });
    return () => sub.remove();
  }, [navigateTo]);

  // Offline banner.
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => setOffline(state.isConnected === false));
    return () => unsub();
  }, []);

  // Android hardware back button: let the page handle modals first, then history.
  useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    const handler = () => {
      webRef.current?.injectJavaScript(`
        (function(){
          var m = document.querySelector(".fixed.inset-0:not(.hidden), #content-modal:not(.hidden), #shop-modal:not(.hidden)");
          if (m) { m.classList.add("hidden"); window.ReactNativeWebView.postMessage(JSON.stringify({ type: "backHandled" })); return; }
          if (${canGoBack ? "true" : "false"}) history.back(); else window.ReactNativeWebView.postMessage(JSON.stringify({ type: "exit" }));
        })(); true;`);
      return true;
    };
    const sub = BackHandler.addEventListener("hardwareBackPress", handler);
    return () => sub.remove();
  }, [canGoBack]);

  const navigateTo = useCallback((path) => {
    const target = path.startsWith("http") ? path : `${SERVER_URL}${path.startsWith("/") ? "" : "/"}${path}`;
    webRef.current?.injectJavaScript(`window.location.href = ${JSON.stringify(target)}; true;`);
  }, []);

  const sendToPage = useCallback((msg) => {
    webRef.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent("native-message", { detail: ${JSON.stringify(msg)} })); true;`);
  }, []);

  // Messages from native.js inside the page.
  const onMessage = useCallback(async (event) => {
    let msg;
    try { msg = JSON.parse(event.nativeEvent.data); } catch (_) { return; }
    switch (msg.type) {
      case "share":
        try { await Share.share({ title: msg.title, message: [msg.text, msg.url].filter(Boolean).join("\n"), url: msg.url }); } catch (_) {}
        break;
      case "haptic": {
        const style = { light: Haptics.ImpactFeedbackStyle.Light, medium: Haptics.ImpactFeedbackStyle.Medium, heavy: Haptics.ImpactFeedbackStyle.Heavy }[msg.style] || Haptics.ImpactFeedbackStyle.Light;
        Haptics.impactAsync(style).catch(() => {});
        break;
      }
      case "openExternal":
        if (typeof msg.url === "string") WebBrowser.openBrowserAsync(msg.url).catch(() => Linking.openURL(msg.url));
        break;
      case "checkout": {
        // Stripe in a browser sheet; its return page redirects to adventskalender://open?path=…,
        // which closes the sheet and brings the user back to the right page in the app.
        if (typeof msg.url !== "string") break;
        try {
          const result = await WebBrowser.openAuthSessionAsync(msg.url, "adventskalender://open");
          if (result.type === "success" && result.url) {
            const path = pathFromDeepLink(result.url);
            if (path) navigateTo(path);
          }
        } catch (_) {
          Linking.openURL(msg.url).catch(() => {});
        }
        break;
      }
      case "download":
        // ICS / PDF: hand over to the system so the OS offers the right app.
        if (typeof msg.url === "string") Linking.openURL(msg.url).catch(() => WebBrowser.openBrowserAsync(msg.url));
        break;
      case "widget": {
        if (msg.data && typeof msg.data === "object") {
          saveWidgetTokens(msg.data);
          const { tuerToken, calToken, calUser, ...shown } = msg.data; // Tokens gehören nicht ins Widget
          pushWidget({ ...shown, updatedAt: new Date().toISOString() });
          ensureWidgetTask();
        }
        break;
      }
      case "print":
        // Letters, plans, shopping lists: the system print dialog (AirPrint / PDF share).
        if (Print && typeof msg.html === "string") Print.printAsync({ html: msg.html }).catch(() => {});
        break;
      case "requestPushToken": {
        if (!pushToken.current) pushToken.current = await registerForPush();
        sendToPage({ type: "pushToken", token: pushToken.current, platform: Platform.OS });
        break;
      }
      case "exit":
        BackHandler.exitApp();
        break;
      default:
        break;
    }
  }, [sendToPage, navigateTo]);

  const onNavigationStateChange = useCallback((nav) => {
    setCanGoBack(nav.canGoBack);
  }, []);

  // Everything outside the server (shops, Spotify login result pages, mailto) leaves the WebView.
  const onShouldStartLoadWithRequest = useCallback((req) => {
    if (!req.url) return true;
    if (req.url.startsWith(SERVER_ORIGIN) || req.url.startsWith("about:")) return true;
    if (/^https?:\/\/(accounts\.spotify\.com|.*\.spotify\.com)/.test(req.url)) return true; // OAuth stays in-app
    if (/^(mailto|tel|sms):/.test(req.url) || req.url.startsWith("http")) {
      Linking.openURL(req.url).catch(() => {});
      return false;
    }
    return true;
  }, []);

  const source = useMemo(() => (initialPath === null ? null : { uri: `${SERVER_URL}${initialPath}` }), [initialPath]);

  const hideSplash = useCallback(() => { SplashScreen.hideAsync().catch(() => {}); }, []);

  return (
    <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
      <StatusBar style="light" backgroundColor={BG} />
      {offline && (
        <View style={styles.offline}><Text style={styles.offlineText}>Keine Internetverbindung</Text></View>
      )}
      {source && !failed && (
        <WebView
          key={reloadKey}
          ref={webRef}
          source={source}
          style={styles.web}
          originWhitelist={["*"]}
          injectedJavaScriptBeforeContentLoaded={INJECTED_BEFORE_LOAD}
          onMessage={onMessage}
          onNavigationStateChange={onNavigationStateChange}
          onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
          onLoadEnd={() => { setLoading(false); hideSplash(); }}
          onError={({ nativeEvent }) => { setFailed(nativeEvent.description || "Server nicht erreichbar"); hideSplash(); }}
          onHttpError={({ nativeEvent }) => { if (nativeEvent.statusCode >= 500) setFailed(`Serverfehler ${nativeEvent.statusCode}`); }}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          domStorageEnabled
          javaScriptEnabled
          allowsBackForwardNavigationGestures
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          setSupportMultipleWindows={false}
          pullToRefreshEnabled
          applicationNameForUserAgent="AdventskalenderApp/1.0"
          startInLoadingState={false}
          // "normal"/"fast" only exist on iOS; Android expects a number and crashes on the string.
          {...(Platform.OS === "ios" ? { decelerationRate: "normal", contentInsetAdjustmentBehavior: "never" } : {})}
          // Geolocation for "Standort"-Türchen, file input for photo uploads
          geolocationEnabled
          allowFileAccess
        />
      )}
      {(loading && !failed) && (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator size="large" color="#34d399" />
        </View>
      )}
      {failed && (
        <View style={styles.center}>
          <Text style={styles.icon}>🎄</Text>
          <Text style={styles.title}>Advently</Text>
          <Text style={styles.msg}>{offline ? "Keine Internetverbindung. Bitte prüfe dein Netz." : `Der Server ist gerade nicht erreichbar.\n${failed}`}</Text>
          <Pressable style={styles.btn} onPress={() => { setFailed(null); setLoading(true); setReloadKey((k) => k + 1); }}>
            <Text style={styles.btnText}>Erneut versuchen</Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  web: { flex: 1, backgroundColor: BG },
  center: { ...StyleSheet.absoluteFillObject, backgroundColor: BG, alignItems: "center", justifyContent: "center", padding: 32 },
  icon: { fontSize: 56, marginBottom: 8 },
  title: { color: "#fff", fontSize: 20, fontWeight: "700", marginBottom: 8, textAlign: "center" },
  msg: { color: "#94a3b8", fontSize: 15, lineHeight: 22, textAlign: "center", maxWidth: 320 },
  btn: { marginTop: 22, backgroundColor: "#059669", borderRadius: 12, paddingVertical: 12, paddingHorizontal: 24 },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  offline: { backgroundColor: "#b91c1c", paddingVertical: 6, alignItems: "center" },
  offlineText: { color: "#fff", fontSize: 13, fontWeight: "600" },
});
