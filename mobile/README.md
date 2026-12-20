# mobile/: the Nexus phone app

The Expo / React Native (TypeScript) phone app: the one remote control for Nexus. It reaches
the hub only over Tailscale. On the Android phone it is also the **phone agent** (Day 6).

**Version 1 (Day 5)** has four screens:

| Screen | What it does | Ticket |
|---|---|---|
| Connect | Hub address, this app's device id and token. Tests them with `GET /devices` before saving. | NX-503 |
| Choose a PIN | 4 to 8 digits, typed twice; one repeated digit (`1111`) is refused. | NX-504 |
| Devices | One card per laptop/phone: online dot, battery, CPU and RAM bars, last report. Live. | NX-501 |
| Task manager | Every process of a laptop, sort by CPU/memory/name, search by name or PID, **Close** button, buttons for the laptop's allowed apps. | NX-502 |

**Day 6, the phone agent.** Paired as kind `phone`, the app on the phone also reports itself:
battery and charging (NX-601) and its location (NX-602), every minute and when the charger
changes. Each phone gets a card with a map (OpenStreetMap) and **Open in Maps**. **Ring**
(NX-603) asks for the PIN, then the phone plays a loud alarm and vibrates for 30 s, with a
full-screen **Stop ringing**. Background reports when the app is closed (NX-604) run in our own
app build (see "Build the Android app" below); Expo Go cannot run them, and the app says so at
the top of the Devices screen. A background report has battery but no location: we ask only
for "while using the app" location, on purpose (privacy).

Every control action (Close, Open app, Ring) asks for the PIN first. Closing a process is also a
**risky action** on the hub: the hub answers "needs confirmation", the PIN sheet is that
confirmation, and only then does the app call `POST /actions/{id}/confirm` (ADR-007, ADR-008).

## Files

```
App.tsx              screen flow: connect -> PIN -> devices <-> task manager
src/types.ts         the hub's JSON shapes (mirror of hub/schemas.py)
src/logic.ts         pure helpers: address check, labels, sorting, live messages, PIN rules
src/api.ts           HubClient: REST calls with the token in headers, clear error messages
src/live.ts          useLiveDevices: /ws/live on the phone (reconnects), polling in a browser
src/storage.ts       connection + PIN in SecureStore (Android Keystore); localStorage on web
src/pin.ts           salted SHA-256 PIN hash; 5 wrong tries -> 30 s lock
src/ui.tsx           colours and small shared components
src/SetupScreens.tsx, DevicesScreen.tsx, ProcessesScreen.tsx, ConfirmSheet.tsx
src/phoneAgent.ts    Day 6: the phone agent (/ws/agent, reports, answers "ring")
src/phoneStatus.ts   reads battery, model and location
src/ringer.ts        the alarm sound + vibration (assets/ring.wav, our own sound)
src/PhoneCard.tsx, PlaceMap.tsx (+ .web.tsx)   phone card with map and Ring
src/background.ts    NX-604 background task (own build only)
src/__tests__/       jest tests (logic, PIN, API client, phone, background)
```

## Run it

```powershell
cd mobile
npm install          # once
npm test             # 37 jest tests
npm run typecheck    # TypeScript check
```

**In a browser on the Legion** (quickest way to try it): start the hub with the web preview
allowed, then the app:

```powershell
$env:CORS_ORIGINS = "http://localhost:8081"; .\scripts\run_hub.ps1 -BindHost 127.0.0.1
```

```powershell
cd mobile; npx expo start --web
```

Hub address in the app: `http://localhost:8000`. In a browser the device list refreshes every
5 seconds (browsers cannot send the token header on a WebSocket); on the phone it is live.

## Build the Android app (APK, NX-604)

Our own build is a normal Android app (`com.nexushub.app`) with the JavaScript packed inside,
so it needs no dev server and can run the background task. It is built on the Legion.

Needs once: Temurin JDK 17 and Android Studio (for the SDK in
`%LOCALAPPDATA%\Android\Sdk`). The build also needs **NDK 27.1.12297006** and **CMake 3.22.1**.
Gradle's own downloader hung on this network (0 bytes for hours); downloading the two zips from
`dl.google.com/android/repository/`, checking their SHA-1 against Google's `repository2-3.xml`
and unpacking them into `Sdk\ndk\27.1.12297006` and `Sdk\cmake\3.22.1` works.

```powershell
cd mobile; npx expo prebuild --platform android --no-install
```

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"; $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"; cd android; .\gradlew.bat assembleRelease
```

- `android/` is generated from `app.json` and is not in git. Change native settings in
  `app.json` (expo-build-properties), never in `android/` by hand. If `android\local.properties`
  is missing, write `sdk.dir=` with the SDK path.
- The APK is `android\app\build\outputs\apk\release\app-release.apk` (about 66 MB), signed with
  the template's debug key: fine for our own phone, not for the Play Store.
- `usesCleartextTraffic` is on because the hub speaks plain `http://`; Tailscale encrypts it.
- **R8 keep rules:** release builds shrink the code. R8 removed WorkManager's database class and
  the app crashed at start (`NoSuchMethodException: WorkDatabase_Impl.<init>`). The keep rules in
  `app.json` (`extraProguardRules`) fix it.
- Install over USB: turn on USB debugging, then
  `& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r <apk>`. Crash log:
  `adb logcat -b crash`.

## On the phone (owner checklist, NX-503)

Do these by hand; they need your phone and your accounts.

1. **Tailscale on the phone:** install *Tailscale* from the Play Store, sign in with the
   **same account** as the Legion, and switch it on. On the Legion, `tailscale status` must list
   the phone. (Laptop setup: [docs/setup-tailscale.md](../docs/setup-tailscale.md).)
2. **Expo Go:** install *Expo Go* from the Play Store.
3. **Firewall on the Legion:** the "Nexus Hub (Tailscale only)" rule for port 8000 from
   `docs/setup-tailscale.md` (once).
4. **Pair the app** on the Legion; it prints a token once, so keep the window open:
   ```powershell
   .\.venv\Scripts\python.exe scripts\pair_device.py phone --kind phone
   ```
5. **Start the hub and an agent** on the Legion:
   ```powershell
   .\scripts\run_hub.ps1
   ```
   ```powershell
   .\scripts\run_agent.ps1
   ```
6. **Start the app's dev server over Tailscale** (replace `<legion>` with the Legion's
   Tailscale name from `tailscale status`):
   ```powershell
   cd mobile; $env:REACT_NATIVE_PACKAGER_HOSTNAME = "<legion>"; npx expo start
   ```
   Open Expo Go on the phone and scan the QR code, or use **Enter URL** with
   `exp://<legion>:8081`. Port **8081** (the app) goes in Expo Go; port **8000** (the hub) goes
   inside the Nexus app.
7. **Turn Wi-Fi OFF on the phone** (mobile data only), then in the app: hub address
   `http://<legion>:8000`, device id `phone`, and the token from step 4. Choose a PIN. Allow
   location (**Precise**, **While using the app**).
8. Check: the Legion's card shows battery and CPU; open its task manager; open Notepad on the
   Legion from the phone and close it again (PIN each time). The top line says "This phone:
   reporting to the hub · location on", and the phone's card shows battery and a map.
9. **Ring test (NX-603):** turn the media volume up, then tap **Ring** on the phone's card from
   the app on the Legion (or another phone). Tap **Stop ringing** on the phone.

If it says **"Cannot reach the hub"**: is Tailscale on (on both)? Is the hub running? Does
`http://<legion>:8000/health` open in the phone's browser? If not, check the firewall rule.

## NX-505: the 30-second demo clip (owner)

Record the phone screen (Android: quick settings → *Screen record*) while you:
1. open Nexus: the device cards are live (CPU moving);
2. open the Legion's task manager, sort by memory, search `notepad`;
3. tap **Close**, type the PIN, show "Closed notepad.exe" and Notepad gone on the laptop.

Save it as `docs/demo/sprint1.mp4` only if it is under ~10 MB; otherwise keep it out of git
and link to it (for example in a GitHub release) from `docs/progress.md`.

## Forget the hub

*Devices → Forget this hub* deletes the saved token and PIN from the phone. To make a token
useless on the hub side too, unpair the device there (`DELETE /devices/phone` with the
owner key).
