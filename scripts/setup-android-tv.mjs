#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidDir = path.join(root, 'android');
const appMainDir = path.join(androidDir, 'app', 'src', 'main');
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
const buildGradlePath = path.join(androidDir, 'app', 'build.gradle');
const netSecDir = path.join(appMainDir, 'res', 'xml');
const netSecPath = path.join(netSecDir, 'network_security_config.xml');
const drawableDir = path.join(appMainDir, 'res', 'drawable');
const bannerPath = path.join(drawableDir, 'tv_banner.xml');

if (!fs.existsSync(manifestPath)) {
  console.error(
    '[android:tv] android/app/src/main/AndroidManifest.xml not found. Run "npx cap add android" first.'
  );
  process.exit(1);
}

// 1. Cleartext LAN HTTP configuration for Daphile (e.g. http://192.168.0.251:9000)
fs.mkdirSync(netSecDir, { recursive: true });
const networkSecurityXml = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="true">
    <trust-anchors>
      <certificates src="system" />
    </trust-anchors>
  </base-config>
</network-security-config>
`;
fs.writeFileSync(netSecPath, networkSecurityXml, 'utf8');

// 2. Vector 320x180 Android TV / Google TV Leanback home-screen banner
fs.mkdirSync(drawableDir, { recursive: true });
const tvBannerXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="320dp"
    android:height="180dp"
    android:viewportWidth="320"
    android:viewportHeight="180">
  <path
      android:fillColor="#0D0F12"
      android:pathData="M0,0h320v180h-320z" />
  <path
      android:fillColor="#151921"
      android:strokeColor="#27272A"
      android:strokeWidth="2"
      android:pathData="M14,14h292v152h-292z" />
  <!-- Studio VU meter bars in amber & emerald -->
  <path android:fillColor="#27272A" android:pathData="M62,126h14v-72h-14z" />
  <path android:fillColor="#F59E0B" android:pathData="M62,126h14v-46h-14z" />
  <path android:fillColor="#27272A" android:pathData="M86,126h14v-72h-14z" />
  <path android:fillColor="#F59E0B" android:pathData="M86,126h14v-60h-14z" />
  <path android:fillColor="#27272A" android:pathData="M110,126h14v-72h-14z" />
  <path android:fillColor="#10B981" android:pathData="M110,126h14v-52h-14z" />
  <path android:fillColor="#27272A" android:pathData="M134,126h14v-72h-14z" />
  <path android:fillColor="#F59E0B" android:pathData="M134,126h14v-66h-14z" />
  <path android:fillColor="#27272A" android:pathData="M158,126h14v-72h-14z" />
  <path android:fillColor="#F59E0B" android:pathData="M158,126h14v-40h-14z" />
  <path android:fillColor="#27272A" android:pathData="M182,126h14v-72h-14z" />
  <path android:fillColor="#10B981" android:pathData="M182,126h14v-56h-14z" />
  <path android:fillColor="#27272A" android:pathData="M206,126h14v-72h-14z" />
  <path android:fillColor="#F59E0B" android:pathData="M206,126h14v-48h-14z" />
  <path android:fillColor="#27272A" android:pathData="M230,126h14v-72h-14z" />
  <path android:fillColor="#F59E0B" android:pathData="M230,126h14v-32h-14z" />
  <path android:fillColor="#F59E0B" android:pathData="M62,138h182v4h-182z" />
</vector>
`;
fs.writeFileSync(bannerPath, tvBannerXml, 'utf8');

// 3. Patch AndroidManifest.xml for Google TV / Android TV + Phone/Tablet + Cleartext LAN
let manifest = fs.readFileSync(manifestPath, 'utf8');

function ensureUsesFeature(xml, featureName, requiredValue) {
  if (xml.includes(featureName)) return xml;
  const tag = `    <uses-feature android:name="${featureName}" android:required="${requiredValue}" />`;
  return xml.replace(/(<manifest\b[^>]*>)/, `$1\n${tag}`);
}

function ensurePermission(xml, permName) {
  if (xml.includes(permName)) return xml;
  const tag = `    <uses-permission android:name="${permName}" />`;
  return xml.replace(/(<\/manifest>)/, `${tag}\n$1`);
}

manifest = ensureUsesFeature(manifest, 'android.software.leanback', 'false');
manifest = ensureUsesFeature(manifest, 'android.hardware.touchscreen', 'false');
manifest = ensurePermission(manifest, 'android.permission.INTERNET');
manifest = ensurePermission(manifest, 'android.permission.ACCESS_NETWORK_STATE');
manifest = ensurePermission(manifest, 'android.permission.ACCESS_WIFI_STATE');
manifest = ensurePermission(manifest, 'android.permission.ACCESS_LOCAL_NETWORK');

manifest = manifest.replace(/<application\b([^>]*)>/, (full, attrs) => {
  let updated = attrs;
  if (!/android:usesCleartextTraffic=/.test(updated)) {
    updated += '\n        android:usesCleartextTraffic="true"';
  } else {
    updated = updated.replace(
      /android:usesCleartextTraffic="[^"]*"/,
      'android:usesCleartextTraffic="true"'
    );
  }
  if (!/android:networkSecurityConfig=/.test(updated)) {
    updated += '\n        android:networkSecurityConfig="@xml/network_security_config"';
  }
  if (!/android:banner=/.test(updated)) {
    updated += '\n        android:banner="@drawable/tv_banner"';
  }
  return `<application${updated}>`;
});

if (!manifest.includes('android.intent.category.LEANBACK_LAUNCHER')) {
  manifest = manifest.replace(
    /(<category\s+android:name="android\.intent\.category\.LAUNCHER"\s*\/>)/,
    '$1\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />'
  );
}

fs.writeFileSync(manifestPath, manifest, 'utf8');

// 4. Patch android/app/build.gradle deprecated proguard-android.txt and sync versionName/versionCode
let androidVersionName = '1.4.2';
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (typeof pkg.version === 'string' && pkg.version.trim()) {
    androidVersionName = pkg.version.trim();
  }
} catch {
  // fallback to default version
}

function computeVersionCode(semver) {
  const parts = String(semver)
    .split(/[^\d]+/)
    .filter(Boolean)
    .map((n) => Number.parseInt(n, 10));
  const major = Number.isFinite(parts[0]) ? parts[0] : 1;
  const minor = Number.isFinite(parts[1]) ? parts[1] : 0;
  const patch = Number.isFinite(parts[2]) ? parts[2] : 0;
  return major * 10000 + minor * 100 + patch;
}

const androidVersionCode = computeVersionCode(androidVersionName);

if (fs.existsSync(buildGradlePath)) {
  const gradle = fs.readFileSync(buildGradlePath, 'utf8');
  let nextGradle = gradle.replace(/proguard-android\.txt/g, 'proguard-android-optimize.txt');
  nextGradle = nextGradle.replace(/\bversionCode\s+\d+/, `versionCode ${androidVersionCode}`);
  nextGradle = nextGradle.replace(/\bversionName\s+"[^"]*"/, `versionName "${androidVersionName}"`);
  if (nextGradle !== gradle) {
    fs.writeFileSync(buildGradlePath, nextGradle, 'utf8');
  }
}

// 5. Ensure MainActivity focuses Capacitor WebView automatically (TV) & respects status/cutout insets (Phone)
function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(fullPath);
      if (found) return found;
    } else if (entry.name === 'MainActivity.java' || entry.name === 'MainActivity.kt') {
      return fullPath;
    }
  }
  return null;
}

const mainActivityPath = findMainActivity(path.join(appMainDir, 'java'));
if (mainActivityPath) {
  let src = fs.readFileSync(mainActivityPath, 'utf8');
  if (mainActivityPath.endsWith('.java')) {
    // Cleanly strip any earlier Duffy Deck injection (both old focus-only and v2)
    src = src.replace(/\s*\/\/\s*DUFFY_DECK_TV_AND_INSETS[\s\S]*\}\s*$/, '\n}\n');
    src = src.replace(/\s*private void focusBridgeWebView\(\)[\s\S]*\}\s*$/, '\n}\n');
    src = src.replace(/\s*configureDuffyDeckWindow\(\);\s*/g, '\n        ');

    const hasOnCreate = /\bonCreate\s*\(/.test(src);
    if (hasOnCreate) {
      src = src.replace(
        /(super\.onCreate\s*\([^)]*\)\s*;)/,
        '$1\n        configureDuffyDeckWindow();'
      );
    }

    const helperJava = `
    // DUFFY_DECK_TV_AND_INSETS
${
  hasOnCreate
    ? ''
    : `    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureDuffyDeckWindow();
    }

`
}    private boolean duffyNetBridgeAttached = false;
    private boolean duffyLocalNetPrompted = false;
    private final java.util.concurrent.ExecutorService duffyNetExecutor =
            java.util.concurrent.Executors.newCachedThreadPool();

    private void configureDuffyDeckWindow() {
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setStatusBarColor(android.graphics.Color.parseColor("#111418"));
        getWindow().setNavigationBarColor(android.graphics.Color.parseColor("#0D0F12"));
        androidx.core.view.WindowInsetsControllerCompat controller =
                androidx.core.view.WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
        android.view.View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(android.graphics.Color.parseColor("#111418"));
            androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(
                    content,
                    new androidx.core.view.OnApplyWindowInsetsListener() {
                        @Override
                        public androidx.core.view.WindowInsetsCompat onApplyWindowInsets(
                                android.view.View v,
                                androidx.core.view.WindowInsetsCompat windowInsets) {
                            androidx.core.graphics.Insets insets = windowInsets.getInsets(
                                    androidx.core.view.WindowInsetsCompat.Type.systemBars()
                                    | androidx.core.view.WindowInsetsCompat.Type.displayCutout());
                            v.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                            return androidx.core.view.WindowInsetsCompat.CONSUMED;
                        }
                    });
            androidx.core.view.ViewCompat.requestApplyInsets(content);
        }
        ensureLocalNetworkPermission(false);
        bindLanNetworkIfWifiOnly();
        attachDuffyNetBridge();
    }

    private String getLocalNetworkPermissionState() {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M) return "";
        try {
            getPackageManager().getPermissionInfo("android.permission.ACCESS_LOCAL_NETWORK", 0);
            int state = checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK");
            return state == android.content.pm.PackageManager.PERMISSION_GRANTED ? "GRANTED" : "DENIED";
        } catch (android.content.pm.PackageManager.NameNotFoundException ignored) {
            return "";
        } catch (Throwable ignored) {
            return "";
        }
    }

    private void ensureLocalNetworkPermission(boolean forcePrompt) {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M) return;
        try {
            if ("DENIED".equals(getLocalNetworkPermissionState())) {
                if (forcePrompt || !duffyLocalNetPrompted) {
                    duffyLocalNetPrompted = true;
                    requestPermissions(new String[]{"android.permission.ACCESS_LOCAL_NETWORK"}, 9001);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private void attachDuffyNetBridge() {
        if (!duffyNetBridgeAttached && this.getBridge() != null && this.getBridge().getWebView() != null) {
            this.getBridge().getWebView().addJavascriptInterface(new DuffyAndroidNetBridge(), "DuffyAndroidNet");
            duffyNetBridgeAttached = true;
        }
    }

    private android.net.Network findBestLanNetwork(android.net.ConnectivityManager cm) {
        if (cm == null) return null;
        android.net.Network ethernetNet = null;
        android.net.Network wifiWithIp = null;
        android.net.Network wifiAny = null;
        android.net.Network[] networks = cm.getAllNetworks();
        if (networks != null) {
            for (android.net.Network net : networks) {
                android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                if (caps == null) continue;
                if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)) continue;
                if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) {
                    if (ethernetNet == null) ethernetNet = net;
                } else if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) {
                    if (wifiAny == null) wifiAny = net;
                    if (wifiWithIp == null && !getNetworkIpv4Summary(cm, net).isEmpty()) {
                        wifiWithIp = net;
                    }
                }
            }
        }
        if (ethernetNet != null) return ethernetNet;
        return wifiWithIp != null ? wifiWithIp : wifiAny;
    }

    private void bindLanNetworkIfWifiOnly() {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M) return;
        try {
            android.net.ConnectivityManager cm =
                    (android.net.ConnectivityManager) getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            boolean hasEthernet = false;
            android.net.Network wifiNet = null;
            android.net.Network[] networks = cm.getAllNetworks();
            if (networks != null) {
                for (android.net.Network net : networks) {
                    android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                    if (caps == null) continue;
                    if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)) continue;
                    if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) {
                        hasEthernet = true;
                    } else if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) {
                        if (wifiNet == null || !getNetworkIpv4Summary(cm, net).isEmpty()) {
                            wifiNet = net;
                        }
                    }
                }
            }
            if (!hasEthernet && wifiNet != null) {
                cm.bindProcessToNetwork(wifiNet);
            } else if (!hasEthernet) {
                cm.bindProcessToNetwork(null);
            }
        } catch (Throwable ignored) {
        }
    }

    private String getNetworkIpv4Summary(android.net.ConnectivityManager cm, android.net.Network net) {
        if (cm == null || net == null) return "";
        try {
            android.net.LinkProperties lp = cm.getLinkProperties(net);
            if (lp == null) return "";
            StringBuilder sb = new StringBuilder();
            for (android.net.LinkAddress la : lp.getLinkAddresses()) {
                java.net.InetAddress addr = la.getAddress();
                if (addr instanceof java.net.Inet4Address && !addr.isLoopbackAddress()) {
                    if (sb.length() > 0) sb.append(",");
                    sb.append(addr.getHostAddress()).append("/").append(la.getPrefixLength());
                }
            }
            return sb.toString();
        } catch (Throwable ignored) {
            return "";
        }
    }

    private String collectNetworkDiagnostics(android.net.ConnectivityManager cm, android.net.Network selectedNet) {
        try {
            StringBuilder diag = new StringBuilder();
            if (cm == null) return "no-cm";
            android.net.Network[] networks = cm.getAllNetworks();
            java.util.List<String> transports = new java.util.ArrayList<>();
            if (networks != null) {
                for (android.net.Network net : networks) {
                    android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                    if (caps == null) continue;
                    String label = caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET) ? "ETH"
                            : caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) ? "WIFI"
                            : caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) ? "CELL"
                            : caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN) ? "VPN"
                            : "OTHER";
                    String ip = getNetworkIpv4Summary(cm, net);
                    transports.add(ip.isEmpty() ? label : label + "(" + ip + ")");
                }
            }
            diag.append("nets=").append(transports.isEmpty() ? "none" : android.text.TextUtils.join(",", transports));
            if (selectedNet != null) {
                String selIp = getNetworkIpv4Summary(cm, selectedNet);
                if (!selIp.isEmpty()) diag.append("; via=").append(selIp);
            }
            String locState = getLocalNetworkPermissionState();
            if (!locState.isEmpty()) diag.append("; locNet=").append(locState);
            return diag.toString();
        } catch (Throwable t) {
            return "diag-err";
        }
    }

    private org.json.JSONObject executeDuffyNativeHttp(
            String urlStr,
            String method,
            String headersJson,
            String bodyStr,
            int timeoutMs) {
        org.json.JSONObject out = new org.json.JSONObject();
        java.net.HttpURLConnection conn = null;
        String diag = "";
        try {
            bindLanNetworkIfWifiOnly();
            android.net.ConnectivityManager cm =
                    (android.net.ConnectivityManager) getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
            android.net.Network lanNet = findBestLanNetwork(cm);
            diag = collectNetworkDiagnostics(cm, lanNet);
            if ("DENIED".equals(getLocalNetworkPermissionState())) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        ensureLocalNetworkPermission(true);
                    }
                });
                out.put("ok", false);
                out.put("error", "Android Local Network permission (ACCESS_LOCAL_NETWORK) denied. Tap Allow on the popup or enable Nearby Devices / Local Network in Settings -> Apps -> Duffy Deck -> Permissions.");
                out.put("diagnostics", diag);
                return out;
            }

            java.net.URL url = new java.net.URL(urlStr);
            if (lanNet != null) {
                conn = (java.net.HttpURLConnection) lanNet.openConnection(url);
            } else {
                conn = (java.net.HttpURLConnection) url.openConnection();
            }

            int connectMs = Math.max(2000, Math.min(timeoutMs > 0 ? timeoutMs : 5500, 6000));
            int readMs = Math.max(3000, timeoutMs > 0 ? timeoutMs : 9000);
            conn.setConnectTimeout(connectMs);
            conn.setReadTimeout(readMs);
            conn.setInstanceFollowRedirects(true);
            conn.setUseCaches(false);
            conn.setRequestMethod(method != null && !method.isEmpty() ? method : "GET");
            conn.setRequestProperty("Connection", "close");
            conn.setRequestProperty("Accept", "application/json, text/plain, */*");

            if (headersJson != null && !headersJson.isEmpty()) {
                org.json.JSONObject hObj = new org.json.JSONObject(headersJson);
                java.util.Iterator<String> keys = hObj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String v = hObj.optString(k, "");
                    if (!k.isEmpty() && !v.isEmpty()) {
                        conn.setRequestProperty(k, v);
                    }
                }
            }

            if (bodyStr != null && !bodyStr.isEmpty()
                    && ("POST".equalsIgnoreCase(conn.getRequestMethod())
                    || "PUT".equalsIgnoreCase(conn.getRequestMethod())
                    || "PATCH".equalsIgnoreCase(conn.getRequestMethod()))) {
                byte[] payload = bodyStr.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(payload.length);
                try (java.io.OutputStream os = conn.getOutputStream()) {
                    os.write(payload);
                }
            }

            int status = conn.getResponseCode();
            java.io.InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String respBody = "";
            if (stream != null) {
                java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                int n;
                while ((n = stream.read(buf)) != -1) {
                    baos.write(buf, 0, n);
                }
                respBody = new String(baos.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
                stream.close();
            }

            out.put("ok", true);
            out.put("status", status);
            out.put("body", respBody);
            out.put("diagnostics", diag);
            return out;
        } catch (Throwable t) {
            try {
                String msg = t.getMessage() != null && !t.getMessage().isEmpty()
                        ? t.getMessage()
                        : t.getClass().getSimpleName();
                out.put("ok", false);
                out.put("error", t.getClass().getSimpleName() + ": " + msg);
                out.put("diagnostics", diag);
            } catch (org.json.JSONException ignored) {
            }
            return out;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private void deliverDuffyNetCallback(final String callbackId, final String jsonPayload) {
        if (this.getBridge() == null || this.getBridge().getWebView() == null) return;
        final android.webkit.WebView webView = this.getBridge().getWebView();
        final String quotedId = org.json.JSONObject.quote(callbackId);
        final String quotedPayload = org.json.JSONObject.quote(jsonPayload);
        webView.post(new Runnable() {
            @Override
            public void run() {
                webView.evaluateJavascript(
                        "window.__duffyNetResolve && window.__duffyNetResolve(" + quotedId + ", " + quotedPayload + ");",
                        null
                );
            }
        });
    }

    private final class DuffyAndroidNetBridge {
        @android.webkit.JavascriptInterface
        public void requestAsync(
                final String callbackId,
                final String urlStr,
                final String method,
                final String headersJson,
                final String bodyStr,
                final int timeoutMs) {
            duffyNetExecutor.execute(new Runnable() {
                @Override
                public void run() {
                    org.json.JSONObject result = executeDuffyNativeHttp(
                            urlStr, method, headersJson, bodyStr, timeoutMs);
                    deliverDuffyNetCallback(callbackId, result.toString());
                }
            });
        }
    }

    private void focusBridgeWebView() {
        attachDuffyNetBridge();
        if (this.getBridge() != null && this.getBridge().getWebView() != null) {
            android.webkit.WebView webView = this.getBridge().getWebView();
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            webView.requestFocus();
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        bindLanNetworkIfWifiOnly();
        focusBridgeWebView();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            focusBridgeWebView();
        }
    }
`;
    src = src.replace(/\}\s*$/, `${helperJava}\n}\n`);
    fs.writeFileSync(mainActivityPath, src, 'utf8');
  } else if (mainActivityPath.endsWith('.kt')) {
    src = src.replace(/\s*\/\/\s*DUFFY_DECK_TV_AND_INSETS[\s\S]*\}\s*$/, '\n}\n');
    src = src.replace(/\s*private fun focusBridgeWebView\(\)[\s\S]*\}\s*$/, '\n}\n');
    src = src.replace(/\s*configureDuffyDeckWindow\(\)\s*/g, '\n        ');

    const hasOnCreate = /\bfun onCreate\s*\(/.test(src);
    if (hasOnCreate) {
      src = src.replace(
        /(super\.onCreate\s*\([^)]*\))/,
        '$1\n        configureDuffyDeckWindow()'
      );
    }

    const helperKt = `
    // DUFFY_DECK_TV_AND_INSETS
${
  hasOnCreate
    ? ''
    : `    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        configureDuffyDeckWindow()
    }

`
}    private var duffyNetBridgeAttached = false
    private var duffyLocalNetPrompted = false
    private val duffyNetExecutor = java.util.concurrent.Executors.newCachedThreadPool()

    private fun configureDuffyDeckWindow() {
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, true)
        window.statusBarColor = android.graphics.Color.parseColor("#111418")
        window.navigationBarColor = android.graphics.Color.parseColor("#0D0F12")
        androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)?.apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        val content = findViewById<android.view.View>(android.R.id.content)
        if (content != null) {
            content.setBackgroundColor(android.graphics.Color.parseColor("#111418"))
            androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(content) { v, windowInsets ->
                val insets = windowInsets.getInsets(
                    androidx.core.view.WindowInsetsCompat.Type.systemBars() or
                        androidx.core.view.WindowInsetsCompat.Type.displayCutout()
                )
                v.setPadding(insets.left, insets.top, insets.right, insets.bottom)
                androidx.core.view.WindowInsetsCompat.CONSUMED
            }
            androidx.core.view.ViewCompat.requestApplyInsets(content)
        }
        ensureLocalNetworkPermission(false)
        bindLanNetworkIfWifiOnly()
        attachDuffyNetBridge()
    }

    private fun getLocalNetworkPermissionState(): String {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M) return ""
        return try {
            packageManager.getPermissionInfo("android.permission.ACCESS_LOCAL_NETWORK", 0)
            if (checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK") ==
                android.content.pm.PackageManager.PERMISSION_GRANTED
            ) "GRANTED" else "DENIED"
        } catch (_: android.content.pm.PackageManager.NameNotFoundException) {
            ""
        } catch (_: Throwable) {
            ""
        }
    }

    private fun ensureLocalNetworkPermission(forcePrompt: Boolean) {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M) return
        try {
            if (getLocalNetworkPermissionState() == "DENIED" && (forcePrompt || !duffyLocalNetPrompted)) {
                duffyLocalNetPrompted = true
                requestPermissions(arrayOf("android.permission.ACCESS_LOCAL_NETWORK"), 9001)
            }
        } catch (_: Throwable) {
        }
    }

    private fun attachDuffyNetBridge() {
        if (!duffyNetBridgeAttached) {
            val webView = this.bridge?.webView ?: return
            webView.addJavascriptInterface(DuffyAndroidNetBridge(), "DuffyAndroidNet")
            duffyNetBridgeAttached = true
        }
    }

    private fun getNetworkIpv4Summary(cm: android.net.ConnectivityManager?, net: android.net.Network?): String {
        if (cm == null || net == null) return ""
        return try {
            val lp = cm.getLinkProperties(net) ?: return ""
            val items = mutableListOf<String>()
            for (la in lp.linkAddresses) {
                val addr = la.address
                if (addr is java.net.Inet4Address && !addr.isLoopbackAddress) {
                    items.add("${'${addr.hostAddress}'}/${'${la.prefixLength}'}")
                }
            }
            items.joinToString(",")
        } catch (_: Throwable) {
            ""
        }
    }

    private fun findBestLanNetwork(cm: android.net.ConnectivityManager?): android.net.Network? {
        if (cm == null) return null
        var ethernetNet: android.net.Network? = null
        var wifiWithIp: android.net.Network? = null
        var wifiAny: android.net.Network? = null
        for (net in cm.allNetworks) {
            val caps = cm.getNetworkCapabilities(net) ?: continue
            if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)) continue
            if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) {
                if (ethernetNet == null) ethernetNet = net
            } else if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) {
                if (wifiAny == null) wifiAny = net
                if (wifiWithIp == null && getNetworkIpv4Summary(cm, net).isNotEmpty()) {
                    wifiWithIp = net
                }
            }
        }
        return ethernetNet ?: wifiWithIp ?: wifiAny
    }

    private fun bindLanNetworkIfWifiOnly() {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M) return
        try {
            val cm = getSystemService(android.content.Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager
                ?: return
            var hasEthernet = false
            var wifiNet: android.net.Network? = null
            for (net in cm.allNetworks) {
                val caps = cm.getNetworkCapabilities(net) ?: continue
                if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)) continue
                if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) {
                    hasEthernet = true
                } else if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) {
                    if (wifiNet == null || getNetworkIpv4Summary(cm, net).isNotEmpty()) {
                        wifiNet = net
                    }
                }
            }
            if (!hasEthernet && wifiNet != null) {
                cm.bindProcessToNetwork(wifiNet)
            } else if (!hasEthernet) {
                cm.bindProcessToNetwork(null)
            }
        } catch (_: Throwable) {
        }
    }

    private fun collectNetworkDiagnostics(cm: android.net.ConnectivityManager?, selectedNet: android.net.Network?): String {
        return try {
            if (cm == null) return "no-cm"
            val parts = mutableListOf<String>()
            for (net in cm.allNetworks) {
                val caps = cm.getNetworkCapabilities(net) ?: continue
                val label = when {
                    caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET) -> "ETH"
                    caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) -> "WIFI"
                    caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) -> "CELL"
                    caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN) -> "VPN"
                    else -> "OTHER"
                }
                val ip = getNetworkIpv4Summary(cm, net)
                parts.add(if (ip.isEmpty()) label else "$label($ip)")
            }
            val base = "nets=" + if (parts.isEmpty()) "none" else parts.joinToString(",")
            val selIp = getNetworkIpv4Summary(cm, selectedNet)
            val withVia = if (selIp.isNotEmpty()) "$base; via=$selIp" else base
            val locState = getLocalNetworkPermissionState()
            if (locState.isNotEmpty()) "$withVia; locNet=$locState" else withVia
        } catch (_: Throwable) {
            "diag-err"
        }
    }

    private fun executeDuffyNativeHttp(
        urlStr: String,
        method: String?,
        headersJson: String?,
        bodyStr: String?,
        timeoutMs: Int
    ): org.json.JSONObject {
        val out = org.json.JSONObject()
        var conn: java.net.HttpURLConnection? = null
        var diag = ""
        try {
            bindLanNetworkIfWifiOnly()
            val cm = getSystemService(android.content.Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager
            val lanNet = findBestLanNetwork(cm)
            diag = collectNetworkDiagnostics(cm, lanNet)
            if (getLocalNetworkPermissionState() == "DENIED") {
                runOnUiThread { ensureLocalNetworkPermission(true) }
                out.put("ok", false)
                out.put("error", "Android Local Network permission (ACCESS_LOCAL_NETWORK) denied. Tap Allow on the prompt or enable Nearby Devices / Local Network in Settings -> Apps -> Duffy Deck -> Permissions.")
                out.put("diagnostics", diag)
                return out
            }

            val url = java.net.URL(urlStr)
            conn = (lanNet?.openConnection(url) ?: url.openConnection()) as java.net.HttpURLConnection
            val connectMs = kotlin.math.max(2000, kotlin.math.min(if (timeoutMs > 0) timeoutMs else 5500, 6000))
            val readMs = kotlin.math.max(3000, if (timeoutMs > 0) timeoutMs else 9000)
            conn.connectTimeout = connectMs
            conn.readTimeout = readMs
            conn.instanceFollowRedirects = true
            conn.useCaches = false
            conn.requestMethod = if (!method.isNullOrEmpty()) method else "GET"
            conn.setRequestProperty("Connection", "close")
            conn.setRequestProperty("Accept", "application/json, text/plain, */*")

            if (!headersJson.isNullOrEmpty()) {
                val hObj = org.json.JSONObject(headersJson)
                val keys = hObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val v = hObj.optString(k, "")
                    if (k.isNotEmpty() && v.isNotEmpty()) {
                        conn.setRequestProperty(k, v)
                    }
                }
            }

            if (!bodyStr.isNullOrEmpty() && (conn.requestMethod.equals("POST", true) ||
                    conn.requestMethod.equals("PUT", true) ||
                    conn.requestMethod.equals("PATCH", true))) {
                val payload = bodyStr.toByteArray(java.nio.charset.StandardCharsets.UTF_8)
                conn.doOutput = true
                conn.setFixedLengthStreamingMode(payload.size)
                conn.outputStream.use { it.write(payload) }
            }

            val status = conn.responseCode
            val stream = if (status >= 400) conn.errorStream else conn.inputStream
            val respBody = if (stream != null) {
                stream.use { it.readBytes().toString(java.nio.charset.StandardCharsets.UTF_8) }
            } else {
                ""
            }

            out.put("ok", true)
            out.put("status", status)
            out.put("body", respBody)
            out.put("diagnostics", diag)
            return out
        } catch (t: Throwable) {
            val msg = if (!t.message.isNullOrEmpty()) t.message else t.javaClass.simpleName
            out.put("ok", false)
            out.put("error", "${'${t.javaClass.simpleName}'}: $msg")
            out.put("diagnostics", diag)
            return out
        } finally {
            try { conn?.disconnect() } catch (_: Throwable) {}
        }
    }

    private fun deliverDuffyNetCallback(callbackId: String, jsonPayload: String) {
        val webView = this.bridge?.webView ?: return
        val quotedId = org.json.JSONObject.quote(callbackId)
        val quotedPayload = org.json.JSONObject.quote(jsonPayload)
        webView.post {
            webView.evaluateJavascript(
                "window.__duffyNetResolve && window.__duffyNetResolve($quotedId, $quotedPayload);",
                null
            )
        }
    }

    private inner class DuffyAndroidNetBridge {
        @android.webkit.JavascriptInterface
        fun requestAsync(
            callbackId: String,
            urlStr: String,
            method: String?,
            headersJson: String?,
            bodyStr: String?,
            timeoutMs: Int
        ) {
            duffyNetExecutor.execute {
                val result = executeDuffyNativeHttp(urlStr, method, headersJson, bodyStr, timeoutMs)
                deliverDuffyNetCallback(callbackId, result.toString())
            }
        }
    }

    private fun focusBridgeWebView() {
        attachDuffyNetBridge()
        val webView = this.bridge?.webView ?: return
        webView.isFocusable = true
        webView.isFocusableInTouchMode = true
        webView.requestFocus()
    }

    override fun onResume() {
        super.onResume()
        bindLanNetworkIfWifiOnly()
        focusBridgeWebView()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            focusBridgeWebView()
        }
    }
`;
    src = src.replace(/\}\s*$/, `${helperKt}\n}\n`);
    fs.writeFileSync(mainActivityPath, src, 'utf8');
  }
}

console.log('[android:tv] Configured Android project for Google TV / Android TV + Phone/Tablet:');
console.log('  - ' + path.relative(root, netSecPath));
console.log('  - ' + path.relative(root, bannerPath));
console.log('  - ' + path.relative(root, manifestPath) + ' (LEANBACK_LAUNCHER, leanback/touchscreen optional, cleartext LAN)');
if (fs.existsSync(buildGradlePath)) {
  console.log('  - ' + path.relative(root, buildGradlePath) + ` (versionName ${androidVersionName}, versionCode ${androidVersionCode})`);
}
if (mainActivityPath) {
  console.log('  - ' + path.relative(root, mainActivityPath) + ' (TV D-pad auto-focus + Phone insets + Wi-Fi LAN binding)');
}
