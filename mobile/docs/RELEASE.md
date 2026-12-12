# Releasing to Google Play

The Play Store takes an **.aab** file (Android App Bundle), signed with your own **upload key**.
Package name: **`com.bharatrail.simulator`** (set in `Assets/Editor/ReleaseBuild.cs`; it can never change
once the app is on Play).

## 1. Create your upload key (once)

Run this in Terminal. It uses the Java that comes with Unity, and saves the key in `~/keys/`, outside the project:

```bash
mkdir -p ~/keys
/Applications/Unity/Hub/Editor/6000.7.0f1/PlaybackEngines/AndroidPlayer/OpenJDK/bin/keytool -genkeypair -v \
  -keystore ~/keys/bharatrail-upload.jks -storetype PKCS12 \
  -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

It asks for a password (type it twice) and your name/organisation (anything sensible). One password is used for
both the keystore and the key.

- **Never put the `.jks` file inside the project folder** and never commit it. The build refuses a key inside the repo.
- **Back it up**: copy `~/keys/bharatrail-upload.jks` to a USB stick or a password manager, and store the password in a
  password manager. If you lose the key, Google can reset it (Play Console > Setup > App signing), but it takes days.
- When you create the app in Play Console, keep **Play App Signing** on (the default). Google then holds the real
  app-signing key; your file is only the "upload key".

## 2. Build the .aab

From the `mobile/` folder, in Terminal (Unity must be closed: only one Unity may open the project):

```bash
export BRS_KEYSTORE=~/keys/bharatrail-upload.jks
export BRS_KEY_ALIAS=upload
read -s -p "Key password: " BRS_KEYSTORE_PASS; echo; export BRS_KEYSTORE_PASS
export BRS_KEY_PASS="$BRS_KEYSTORE_PASS"

U=/Applications/Unity/Hub/Editor/6000.7.0f1/Unity.app/Contents/MacOS/Unity
$U -batchmode -nographics -projectPath "$PWD" -buildTarget Android \
   -executeMethod BharatRailSim.Editor.ReleaseBuild.BuildAab -logFile Logs/build-release.log -quit
```

`read -s` keeps the password off the screen and out of your shell history. The password exists only in that Terminal
window: Unity builds with its own debug key, then the script re-signs the .aab with your key using Java's `jarsigner`,
which reads the password from the environment, so it never lands in a file, a command line or the log. If a variable
is missing, the build stops and says which one. It takes 1 to 10 minutes. `grep ReleaseBuild Logs/build-release.log`
shows the result; the last line says `Done: ... signed with the upload key 'upload'`.

## 3. What you get (in `mobile/Builds/`)

| File | What it is |
| --- | --- |
| `BharatRail-release.aab` | Upload this to Play Console (Testing > Internal testing > Create release). |
| `BharatRail-release-*.symbols.zip` | Native crash symbols. They are also packed inside the .aab, so Play normally picks them up by itself; if Play Console says "no debug symbols", upload this zip on the release's App bundle page. |
| `BharatRail-release-size.txt` | What takes space in the build. |

Unity also leaves a `BharatRail-release_BackUpThisFolder_ButDontShipItWithYourGame` folder: never upload it, but
it is safe to keep. `Builds/` is not in git. Keep a copy of each .aab you upload.

## 4. Next version

Open `Assets/Editor/ReleaseBuild.cs` and change, at the top:

- `VersionCode` -> add 1 (2, 3, 4 ...). **Every upload needs a higher number than any before**, even a failed or
  deleted one, or Play refuses it.
- `VersionName` -> what players see, e.g. `"0.2.0"`.

Then build again (step 2). The test APK (`BuildTools.BuildTestApk`) uses the same package name and version but Unity's
debug key: it is for your phone only, never for Play. Uninstall it before installing the Play version (the keys differ).
