# Native mobile (Capacitor)

KnockScout ships as a Vite + React PWA and can run inside a Capacitor native shell for iOS and Android. The native app adds:

- **Native Google Sign-In** (Google Sign-In SDK inside the app → Firebase credential)
- **APNs push notifications** (iOS) — Web Push stays for Safari / Home Screen PWA
- **Native still photo capture** in Photo Mode (system shutter / lens blackout on iOS)
- **One-tap save to Photos/Gallery**

## One-time setup

```bash
npm install
npm run build
npx cap sync
```

Open the native IDE:

```bash
npm run cap:ios      # Xcode
npm run cap:android  # Android Studio
```

After web changes, rebuild and sync:

```bash
npm run cap:sync
```

## Apple Developer / TestFlight (required once)

1. Enroll in the [Apple Developer Program](https://developer.apple.com/programs/).
2. Register App ID `com.knockscout.app` with **Push Notifications** enabled.
3. Create an **APNs Auth Key** (.p8) → note Key ID + Team ID.
4. In Xcode → Signing & Capabilities:
   - Select your **Team** (Automatic signing)
   - Confirm Push Notifications capability (entitlements are already in the repo)
5. Add Vercel / server env (see below), then Archive → Distribute → TestFlight.

### Entitlements in this repo

| Build | File | `aps-environment` |
|-------|------|-------------------|
| Debug | `ios/App/App/App.entitlements` | `development` (sandbox APNs) |
| Release / TestFlight | `ios/App/App/AppRelease.entitlements` | `production` |

Also included: `PrivacyInfo.xcprivacy`, camera / photos / location / notification usage strings, URL scheme `com.knockscout.app`.

### App Store compliance notes

- **Parcel contact lookup is disabled** in Capacitor native builds (`isSkipTracingAvailable()` → false). Use the website for that workflow.
- **Account deletion** is in Settings → Delete Account (Guideline 5.1.1(v)).

## API URL for native builds

Capacitor serves the bundled app from `capacitor://localhost`, so API calls cannot use `window.location.origin`. Set the production API base in `.env.production` or CI **before** `cap:sync`:

```bash
VITE_API_URL=https://knockscout.app/api
```

`src/utils/apiBase.js` routes:

- **Dev:** `/api` (Vite proxy)
- **Native:** `VITE_API_URL` (falls back to `https://knockscout.app/api`)
- **Web prod:** `${window.location.origin}/api`

## Push notifications

| Client | Transport | Subscribe |
|--------|-----------|-----------|
| Safari / PWA | Web Push (VAPID) | `subscribeToWebPush` → SW PushManager |
| Capacitor iOS | APNs | `subscribeToNativePush` → device token → `/api/push-subscribe` |

Server env for APNs:

```bash
APNS_KEY_P8="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
APNS_KEY_ID=XXXXXXXXXX
APNS_TEAM_ID=XXXXXXXXXX
APNS_BUNDLE_ID=com.knockscout.app
APNS_PRODUCTION=1   # TestFlight / App Store
```

Implementation: `src/utils/nativePush.js`, `api/_lib/apns.js`, `api/push-subscribe.js`, `api/_lib/pushUtils.js`.

## Google sign-in (native)

Capacitor uses the **Google Sign-In SDK in-app** (no Safari / KV handoff):

1. `@capawesome/capacitor-google-sign-in` presents the native account picker.
2. The app receives a Google ID token.
3. Firebase Auth signs in with `signInWithCredential(GoogleAuthProvider.credential(idToken))`.

Implementation: `src/utils/nativeGoogleSignIn.js`, `src/contexts/AuthContext.jsx`.

### One-time Google Cloud + Xcode setup

1. In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), create an **iOS** OAuth client:
   - Bundle ID: `com.knockscout.app`
2. Edit `ios/App/GoogleSignIn.xcconfig` (see `GoogleSignIn.xcconfig.example`):

```
GOOGLE_IOS_CLIENT_ID = YOUR_IOS_CLIENT_ID.apps.googleusercontent.com
GOOGLE_IOS_URL_SCHEME = com.googleusercontent.apps.YOUR_IOS_CLIENT_ID_PREFIX
```

   The URL scheme is the iOS client ID with the domain reversed (drop `.apps.googleusercontent.com`).

   Debug and Release both include this file (`debug.xcconfig` / `release.xcconfig`). TestFlight archives use Release, so a missing Release include leaves `GIDClientID` empty.

3. Ensure `.env.production` has the **Web** client ID (same project as Firebase Google sign-in):

```
VITE_GOOGLE_OAUTH_WEB_CLIENT_ID=….apps.googleusercontent.com
```

4. `npm run cap:sync` → Xcode → Product → Run.

The iOS Home Screen PWA still uses the server KV handoff (`src/utils/googleHandoff.js`). Desktop web still uses Firebase `signInWithRedirect`.

## Photo Mode camera (native stills)

On Capacitor iOS/Android, Photo Mode uses `@capacitor-community/camera-preview` with a transparent WebView overlay (`toBack: true`) so shutter uses the platform still-photo pipeline (`AVCapturePhotoOutput` / CameraX) instead of grabbing video frames. Web/PWA keeps the getUserMedia + canvas fallback.

While the preview is active, JS adds `photo-native-camera-active` so HTML/CSS punch a hole through `#root` and other opaque layers; the KnockScout Photo Mode chrome (back, flip, flash, zoom pills, shutter, gallery, Done) stays on top. Status bar is hidden (`src/utils/nativeShell.js`).

## Keyboard (native)

iOS Keyboard plugin is set to **`resize: none`** (config + `initNativeShell`) so the system keyboard overlays the WebView instead of shrinking it. Native resize was lifting the action bar and cropping the map with black below. Focused fields in scrollable panels are scrolled into view via `keyboardWillShow`.

**Transparent WebView requirements (iOS):**
- `#modal-root` must not use `isolation: isolate` while the preview is active (forces an opaque compositing layer).
- Keep `.photo-mode-overlay` visible under `photo-native-camera-active` (do not gate on `--native-preview` alone — that class can lag one frame).
- Plugin clears `webView.isOpaque`, scroll view opacity, and `underPageBackgroundColor` on start; restores black on stop (`patches/@capacitor-community+camera-preview+8.0.1.patch`).

**iOS rotation / zoom:** `patches/@capacitor-community+camera-preview+8.0.1.patch` keeps the native preview full-bleed during device rotation and adds `setZoom` for the 1x / 3x pills. `npm install` applies the patch via `postinstall` before `npx cap sync`. Rebuild the iOS binary after patch changes (`npm run cap:sync`, then Run from Xcode).

If native preview fails to start on the Capacitor shell, Photo Mode falls back to Upload — it does **not** fall back to `getUserMedia` inside WKWebView.

## Photo save behavior

| Environment | Image save |
|-------------|------------|
| Desktop web | File download |
| Mobile web / PWA | Share sheet → “Save Image” |
| Capacitor iOS/Android | Direct save to Photos/Gallery |

## Store permissions

**iOS** (`ios/App/App/Info.plist`):

- `NSCameraUsageDescription`
- `NSPhotoLibraryAddUsageDescription` / `NSPhotoLibraryUsageDescription`
- `NSLocationWhenInUseUsageDescription`
- `NSUserNotificationsUsageDescription`
- `UIBackgroundModes` → `remote-notification`

**Android** (`android/app/src/main/AndroidManifest.xml`):

- `CAMERA` — Photo Mode native capture
- Non-gallery Media mode — only `INTERNET` is required for saving to the app album

## TestFlight checklist

1. Set `VITE_API_URL` + APNs env on the API host; `APNS_PRODUCTION=1` for TestFlight.
2. `npm run cap:sync` then open Xcode → Product → Archive → TestFlight (internal).
   iOS 27 requires the UIScene lifecycle (`SceneDelegate` + `UIApplicationSceneManifest`). Builds without it close immediately after launch.
3. Fresh install → Google sign-in → land on map.
4. Enable notifications → allow → confirm token stored (Settings toggle / server logs).
5. Trigger a share / task assign push → banner when backgrounded → tap opens the right panel.
6. Photo Mode: capture, rotate, upload; Save photo to Photos.
7. Location blue-dot; background camera → no stuck transparent WebView.

## Manual QA (camera / save)

1. Desktop Chrome — Save photo → file downloads.
2. iOS Safari (web) — Share sheet → Save Image.
3. iOS Capacitor — First save → permission prompt → photo in Photos.
4. iOS Capacitor — Deny permission → error toast + Settings hint.
5. Android Capacitor — Save photo → appears in Gallery.
6. iOS Capacitor Photo Mode — Take photo → system shutter sound + brief blackout; rotate portrait↔landscape; Done restores opaque UI.
7. Android Capacitor Photo Mode — Take photo → still JPEG enqueued; flip / flash / pinch zoom work.
