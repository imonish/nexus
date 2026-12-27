# mobile/: the Nexus phone app

The Expo / React Native (TypeScript) phone app: the one remote control for Nexus. It reaches
the hub only over Tailscale. On the Android phone it is also the **phone agent** (Day 6).

**Version 3 (2026-12-27): the lion.** Home is a live 3D lion with the devices on top, in three looks
(More → Home screen): _Eye to eye_, _Daylight_ and _Points of light_. Its light shows the connection
and the last scene. Hold the mic in the bottom bar and it turns into a ring that moves with your voice.
If live 3D is slow or does not start, Home shows a picture of the lion instead (ADR-025).

**Version 2 (Day 6 evening): the owner's own UI.** Expo Router, glass design, five themes, tabs
Home / Assistant / Basket / Life / More, plus device detail, Find my phone, Reports and Activity.
It was designed on demo data; under it sit our tested hub parts (ADR-010):

| Feature                                                        | Data                                      | Ticket           |
| -------------------------------------------------------------- | ----------------------------------------- | ---------------- |
| Devices (Home, device detail): battery, CPU, RAM, uptime, live | real hub                                  | NX-501, NX-601   |
| Task manager, Close app (PIN, then the hub's confirmation)     | real hub                                  | NX-502           |
| Open app (the laptop's allowed apps)                           | real hub                                  | NX-502           |
| Assistant: type, or hold the mic and talk; answers aloud       | real hub                                  | NX-703, NX-801   |
| Scenes ("I'm home") on Home: whatever the hub's `.env` says    | real hub                                  | NX-901           |
| Activity: the hub's audit log in plain words                   | real hub                                  | NX-903           |
| Find my phone: map (OpenStreetMap, no API key) and Ring        | real hub                                  | NX-602, NX-603   |
| Background report every ~15 min with the app closed            | real hub                                  | NX-604           |
| Lock, Shut down                                                | not in the hub yet: the app says so       | later            |
| Basket: photos and receipts to the hub's queue                 | real hub (read by the models from Day 13) | NX-1101          |
| Notes: type or speak, search by meaning                        | real hub                                  | NX-1103, NX-1104 |
| Life, Reports: routines, check-ins, sleep, daily and weekly    | real hub                                  | Days 12–14       |

**Pairing.** Double-click `Pair a phone.cmd` on the laptop and scan the QR code inside the app (`expo-camera`). The app
swaps the one-time code for its own token (`POST /join`), and keeps that only in secure storage (Android Keystore),
never in React state. You do it once; the code can also be typed (ADR-026). "Look around without a laptop" (demo mode) runs everything on
sample data with no hub.

**PIN.** Only closing an app needs it. After 5 wrong tries the app locks for 30 s, then twice as long each
time, up to an hour. The PIN is kept as a salted hash and never leaves the phone.

**Voice.** The app records only while you hold the mic, or until you tap Stop in a voice note. The sound goes to your own hub, which turns it
into text and forgets it.

**Privacy.** Location is "while using the app", unless you turn on the home and college log in Life: Android needs
"Allow all the time" for that. The two places stay on the phone; the hub only hears "left home" and the time. The
background report still sends a place only if you share your location.

## The lion page

`stage/` holds the drawing code (plain WebGL). The app opens one packed, offline file. After a change
in `stage/`, pack it again; a test fails if you forget:

```powershell
npm run build:stage
```

To try the app without a hub, in the browser:

```powershell
$env:EXPO_PUBLIC_USE_MOCK = "true"; npx expo start --web
```

## Files

```
app/                       screens (Expo Router): (tabs)/, device/[id], find-phone, pairing, ...
components/                the owner's UI kit and screen parts
components/lion/           the lion behind Home: live page, still picture, browser version
stage/                     the lion page's own code; packed into assets/lion/stage.html
lib/api/client.ts          ApiClient interface; picks the demo hub or the real hub
lib/api/real.ts            the real hub: devices, processes, actions, basket, notes; later features -> demo
lib/api/mock.ts            the demo hub (sample data)
lib/hub/types.ts           the hub's JSON shapes (mirror of hub/schemas.py)
lib/hub/client.ts          HubClient: REST calls with the token in headers, clear errors
lib/hub/adapter.ts         hub JSON <-> screen shapes (pure, tested)
lib/hub/activity.ts        audit log entries -> plain words for the Activity screen
lib/hub/files.ts           photos and sounds from the hub, with the token
lib/hub/live.ts            /ws/live on the phone (headers, reconnects), polling in a browser
lib/agent/phoneAgent.ts    Day 6 phone agent: /ws/agent, reports, answers "ring"
lib/agent/reportTask.ts    NX-604 background task (own build only)
lib/assistant/             the chat, the voice recorder, asking from the tab bar, reading answers aloud
lib/lion/                  what the app and the lion page say to each other, and its settings
lib/security/pin.ts        the PIN and its growing lock
lib/store/session.ts       pairing state; the token stays outside React
__tests__/                 jest tests, one file per part
```

## Run it

```powershell
cd mobile
npm install          # once
npm test             # 108 jest tests
npm run typecheck    # TypeScript check
npm run lint         # ESLint + Prettier
```

**In a browser on the Legion:** start the hub with the web preview allowed, then the app:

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
`%LOCALAPPDATA%\Android\Sdk`), **NDK 27.1.12297006** and **CMake 3.31.6**. Gradle's own
downloader hung on this network (0 bytes for hours); downloading the zips from
`dl.google.com/android/repository/`, checking their SHA-1 against Google's `repository2-3.xml`
and unpacking them into `Sdk\ndk\27.1.12297006` and `Sdk\cmake\3.31.6` works.

**Long paths.** The new UI's animation libraries (react-native-worklets, gesture handler) build
C++ files whose paths pass Windows' 260-character limit. Two fixes are needed together:
build from a short folder (a copy in `C:\nx\mobile`), and use CMake 3.31.6, whose Ninja (1.12)
can use long paths (Windows' `LongPathsEnabled` is already on). CMake 3.22.1's Ninja cannot.

```powershell
robocopy "C:\path\to\nexus\mobile" C:\nx\mobile /MIR /XD android .cxx .expo /XF .env
```

```powershell
cd C:\nx\mobile; $env:CI = "1"; npx expo prebuild --platform android --clean --no-install
```

Then write `C:\nx\mobile\android\local.properties` with two lines, `sdk.dir=` (the SDK) and
`cmake.dir=` (`Sdk\cmake\3.31.6`), and build:

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"; $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"; cd C:\nx\mobile\android; .\gradlew.bat assembleRelease
```

**For other people** (the download on GitHub): sign it with your own key and leave nothing private inside. The script does both, and
builds only for real phones, so the file is half as big:

```powershell
cd C:\nx\mobile; .\scripts\release-apk.ps1 -OutFile C:\nx\release\nexus.apk
```

The key and its password are in `%USERPROFILE%\.nexus\android`, never in the project. Keep a second copy of that folder. Raise
`version` and `android.versionCode` in `app.json` before each new release.

- `android/` is generated from `app.json` and is not in git. Change native settings in
  `app.json` (expo-build-properties), never in `android/` by hand.
- The APK is `android\app\build\outputs\apk\release\app-release.apk` (about 130 MB), signed with
  the public test key of React Native: fine for a quick try, never for other people.
- `usesCleartextTraffic` is on because the hub speaks plain `http://`; Tailscale encrypts it.
- **R8 keep rules:** release builds shrink the code. R8 removed WorkManager's database class and
  the app crashed at start (`NoSuchMethodException: WorkDatabase_Impl.<init>`). The keep rules in
  `app.json` (`extraProguardRules`) fix it.
- Install over USB: turn on USB debugging, then
  `& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r <apk>`. On OnePlus, tap
  **Install** on the phone when it asks (else `INSTALL_FAILED_VERIFICATION_FAILURE`). Crash log:
  `adb logcat -b crash`.

## Test the new UI on the phone (Day 6 checklist)

Needs Tailscale on (Legion and phone), and the hub and the agent running (`run_hub.ps1`,
`run_agent.ps1`).

1. **Home:** `legion` is online and its CPU moves. `phone` says "This phone".
2. **Close an app:** open Notepad on the Legion, find it in the task manager, tap **Close**. The
   sheet must name it ("Close notepad.exe (PID ...) on legion?"). Type the PIN.
3. **More → Find my phone:** the map shows streets and a pin, not a white box.
4. **Ring:** media volume up, tap **Ring**, then **Stop ringing**.

## Try Sprint 2 on the phone (checklist)

The hub and the agent run on the Legion, Tailscale is on, and the media volume is up.

1. **Home:** tap **I'm home**. VS Code, Chrome and Spotify open on the Legion.
2. **Assistant:** hold the mic, say "How is my Legion doing?", let go. After about 3 seconds you read
   and hear the answer.
3. Say "Open the calculator", then "Close the calculator". A card asks for your PIN; only then it closes.
   (Try it with the calculator, not Notepad: Windows brings back your old Notepad tabs, and closing an app
   this way does not save them.)
4. **More → All activity:** all of it is listed, with "You" as the one who asked.

## Try Day 11 on the phone (checklist)

1. **Basket → + → Receipt → Take photo.** It appears as "Pending"; tap it to see the photo. (The hub reads it from
   Day 13 on.)
2. **+ → Note → Speak it instead.** Say a sentence, tap **Stop and save**. The message shows what was heard.
3. Search for it with _other_ words, for example "motorcycle" for a note about your bike.
4. **Assistant:** "Save a note: ...", then "What did I note about ...?"

## Try Days 12 to 15 on the phone (checklist)

1. **Life → +:** add a routine two minutes from now, close the app and lock the phone. It should ring; tap **Done** on
   the notification and look in Life whether it is ticked.
2. **Life → Sleep last night:** type in your hours.
3. **Life → Places:** at home, tap **I'm here now** next to Home, then turn on **Log leaving and arriving**. Android
   opens its settings: choose **Allow all the time**. At college, do the same for College. The next time you leave home, "Left home" appears.
4. **Basket → + → Receipt**, then a meal photo, then **Read now**. After about a minute both show what was read.
5. **Life → Weekly report.**
6. **Delete:** tap the receipt, **Delete photo**, **Delete**. It is gone from the list and from today's spending.
7. **Assistant:** say "Remind me to drink water every day at 8 PM", then "What are my routines?". The new one is in Life,
   and the phone rings at 8.

## First setup on the phone (owner checklist, NX-503)

Written for app v1 in Expo Go; steps 1, 3, 4, 5 and 7 are the same for our own build.
Do these by hand; they need your phone and your accounts.

1. **Tailscale on the phone:** install _Tailscale_ from the Play Store, sign in with the
   **same account** as the Legion, and switch it on. On the Legion, `tailscale status` must list
   the phone. (Laptop setup: [docs/guides/setup-tailscale.md](../docs/guides/setup-tailscale.md).)
2. **Expo Go:** install _Expo Go_ from the Play Store.
3. **Firewall on the Legion:** the "Nexus Hub (Tailscale only)" rule for port 8000 from
   `docs/guides/setup-tailscale.md` (once).
4. **Pair the app** on the Legion; it prints a token once, so keep the window open:
   ```powershell
   .\.venv\Scripts\python.exe scripts\devices\pair_phone.py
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

Record the phone screen (Android: quick settings → _Screen record_) while you:

1. open Nexus: the device cards are live (CPU moving);
2. open the Legion's task manager, sort by memory, search `notepad`;
3. tap **Close**, type the PIN, show "Closed notepad.exe" and Notepad gone on the laptop.

`docs/demo/sprint1.mp4` is ignored by git. A screen recording can show the clipboard, a PIN or an
address, so watch it frame by frame before you share it.

## NX-1004: the Sprint 2 demo clip

`docs/demo/sprint2.mp4` shows the browser version of the app with the real hub. To replace it with one
from the phone, follow the checklist above and record the screen for about 45 seconds (under 10 MB).

## Forget the hub

_Devices → Forget this hub_ deletes the saved token and PIN from the phone. To make a token
useless on the hub side too, unpair the device there (`DELETE /devices/phone` with the
owner key).
