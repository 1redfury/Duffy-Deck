# PhileDeck Native Packaging Guide (Android APK & macOS App)

PhileDeck is pre-configured for both **Android (`.apk`)** via Capacitor and **macOS (`.app` / `.dmg`)** via Electron. Download the source archive from **System → Export Project Source** inside PhileDeck (`philedeck-source.tar.gz`), extract it (`philedeck/`), and follow either target below.

---

## Option 1: Build an Android & Google TV / Android TV APK (Capacitor)

Android native builds use **CapacitorHttp** and cleartext LAN routing (`capacitor.config.json`) so Duffy Deck connects straight to `http://192.168.0.251` on your Wi-Fi without needing the Mac/PC LAN Bridge script. Running `npm run android:tv` automatically configures `LEANBACK_LAUNCHER` + TV banner + WebView D-pad auto-focus for **4K Google TV / Android TV** while keeping full Phone & Tablet touchscreen support.

### Prerequisites
- Node.js 20+
- Android Studio (with Android SDK & JDK 17+)

### Steps
```bash
# 1. Install project dependencies and build web assets
npm install --legacy-peer-deps
npm run build

# 2. Install Capacitor packages and create the android/ project (first time only)
npm install --legacy-peer-deps @capacitor/core @capacitor/cli @capacitor/android
npx cap add android

# 3. Auto-configure Google TV / Android TV + Phone/Tablet + Cleartext LAN + Gradle Proguard fix
npm run android:tv

# 4. Sync web assets & build APK
npx cap sync android
cd android && ./gradlew assembleDebug
# Output APK: android/app/build/outputs/apk/debug/app-debug.apk
```

*(Or run `npx cap open android` to build inside Android Studio: **Build → Build APK(s)**.)*

Inside the Android / Google TV app, open **Connect Daphile**, leave **Direct Native LAN** selected, and enter `192.168.0.251`.

---

## Option 2: Build a macOS `.app` / `.dmg` (Electron on macOS Ventura)

The Electron wrapper (`electron/main.mjs`) runs PhileDeck's Express relay server internally on `127.0.0.1` so it connects directly to `http://192.168.0.251` with no Terminal bridge script or HTTPS certificate prompts.

### Prerequisites
- Node.js 20+ on macOS

### Steps
```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Install Electron & electron-builder locally (dev dependencies)
npm install -D --legacy-peer-deps electron electron-builder

# 3. Build frontend (dist/) and bundle Express relay (dist-server/server.mjs)
npm run build
npm run build:server

# 4. Run immediately to verify on your Mac
npx electron .

# 5. Package macOS .app + .dmg installer into release/
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --config electron/electron-builder.json --mac
```

Inside the macOS app, open **Connect Daphile**, leave **Server Relay** selected, and enter `192.168.0.251`.

---

## Option 3: Install PhileDeck as a Daphile / LMS Skin (Runs Permanently Inside Daphile)

Installing PhileDeck as a **Lyrion / Logitech Media Server (LMS) Plugin** embeds PhileDeck directly inside Daphile on port `9000` (`http://192.168.0.251:9000/PhileDeck/`), or as your default LMS web skin (`http://192.168.0.251:9000/`). No Mac bridge script, Node server, or native app is required afterwards.

### Method A — One-Step Local Repository Install (Recommended, No SSH Needed)

```bash
# 1. Inside your extracted philedeck/ folder:
npm install --legacy-peer-deps

# 2. Build release-lms/PhileDeck-plugin.zip and repo.xml
npm run build:lms-plugin

# 3. Serve the repository temporarily on your LAN (port 8095)
npm run serve:lms-plugin
```

Terminal will print your Mac/PC repository URL, for example:
`http://192.168.0.xx:8095/repo.xml`

1. Open Daphile LMS Settings in your browser: `http://192.168.0.251:9000/settings/index.html` → **Plugins** tab.
2. Scroll down to **Additional Repositories**, paste `http://192.168.0.xx:8095/repo.xml`, and click **Apply**.
3. Scroll up to **Inactive Plugins** / **3rd Party Plugins**, check **PhileDeck Studio Skin**, click **Apply**, and click **Restart**.
4. Once LMS restarts, press `Ctrl+C` in Terminal — PhileDeck is now stored permanently on Daphile!
5. Open **`http://192.168.0.251:9000/PhileDeck/`** (or set **Settings → Interface → Web Interface** to **PhileDeck** so `http://192.168.0.251:9000/` opens PhileDeck automatically).

### Method B — Direct ZIP Download

You can also download **`PhileDeck-plugin.zip`** directly from **System → Daphile Skin (.zip)** inside PhileDeck (or from `release-lms/PhileDeck-plugin.zip`) and extract its contents into LMS's `Plugins/PhileDeck/` directory if you access Daphile via SSH/SFTP, then restart LMS.

