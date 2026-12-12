// ReleaseBuild — the signed Google Play build (.aab) and the Android settings every build shares.
// Plain-English guide for the owner: mobile/docs/RELEASE.md.
//
// Headless (from mobile/; the four BRS_ variables must be set in the shell, see RELEASE.md):
//   Unity -batchmode -nographics -projectPath "$PWD" -buildTarget Android \
//         -executeMethod BharatRailSim.Editor.ReleaseBuild.BuildAab -logFile Logs/build-release.log -quit
// Output: Builds/BharatRail-release.aab, its native debug symbols (*.symbols.zip next to it, and also packed inside
// the .aab where Play picks them up by itself) and Builds/BharatRail-release-size.txt.
//
// Signing: the upload keystore lives OUTSIDE the repo. Its path, alias and both passwords come only from environment
// variables. Unity builds the .aab with its own debug key (if Unity signed it with the upload key, its Gradle step
// would write the passwords in plain text into Library/Bee/.../build.gradle); this script then strips that signature
// and signs with the JDK's jarsigner, which reads the passwords straight from the environment (-storepass:env), so
// they never reach a file, a command line or the log.

#if UNITY_EDITOR
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;
using Debug = UnityEngine.Debug;

namespace BharatRailSim.Editor
{
    public static class ReleaseBuild
    {
        // ---- The one place for the app's identity and version -------------------------------------------------
        /// <summary>Google Play package name (application id), chosen by the owner. It can never change once the app
        /// is on Play. The test APK uses the same id, so a test install and the Play install are the same app.</summary>
        public const string PackageName = "com.bharatrail.simulator";
        /// <summary>The version people see in the Play Store ("1.0.2").</summary>
        public const string VersionName = "0.1.0";
        /// <summary>Play's internal version number: a whole number that must go UP by at least 1 for every .aab
        /// uploaded to Play (Play refuses a code it has seen before, even from a deleted release).</summary>
        public const int VersionCode = 1;

        // ---- Android levels ----------------------------------------------------------------------------------
        /// <summary>Target API 36 (Android 16): the level Google Play requires for new apps and updates from
        /// 31 Aug 2026, and the highest one whose build-tools (36.0.0) ship with Unity's Android SDK. android-37.0 is
        /// installed too but is not required by Play until Aug 2027, so 36 is the safer choice for now.</summary>
        public const AndroidSdkVersions TargetSdk = AndroidSdkVersions.AndroidApiLevel36;
        public const AndroidSdkVersions MinSdk = AndroidSdkVersions.AndroidApiLevel28;

        public const string AabPath = "Builds/BharatRail-release.aab";
        private const string BootScene = "Assets/_Game/Scenes/Boot.unity";
        private const string DrivingScene = "Assets/_Game/Scenes/Driving.unity";

        private const string EnvKeystore = "BRS_KEYSTORE";
        private const string EnvKeystorePass = "BRS_KEYSTORE_PASS";
        private const string EnvKeyAlias = "BRS_KEY_ALIAS";
        private const string EnvKeyPass = "BRS_KEY_PASS";

        /// <summary>Player settings shared by the test APK and the release AAB, set through the API (nobody edits
        /// ProjectSettings.asset by hand): package name, version, IL2CPP, ARM64 only, min API 28, target API 36,
        /// landscape, no hardware statistics sent to Unity (hard rule 9).</summary>
        public static void ApplyAndroidPlayerSettings()
        {
            var android = NamedBuildTarget.Android;
            PlayerSettings.companyName = "BharatRailSim";
            PlayerSettings.productName = "Bharat Rail Simulator";
            PlayerSettings.SetApplicationIdentifier(android, PackageName);
            PlayerSettings.bundleVersion = VersionName;
            PlayerSettings.Android.bundleVersionCode = VersionCode;
            PlayerSettings.SetScriptingBackend(android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.Android.minSdkVersion = MinSdk;
            PlayerSettings.Android.targetSdkVersion = TargetSdk;
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.LandscapeLeft;
            PlayerSettings.allowedAutorotateToLandscapeLeft = true;
            PlayerSettings.allowedAutorotateToLandscapeRight = true;
            PlayerSettings.allowedAutorotateToPortrait = false;
            PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;
            DisableHardwareStatistics();
        }

        /// <summary>"Disable HW Statistics" has no public API; flip the serialized PlayerSettings field.</summary>
        private static void DisableHardwareStatistics()
        {
            var assets = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset");
            if (assets == null || assets.Length == 0) return;
            var so = new SerializedObject(assets[0]);
            var prop = so.FindProperty("submitAnalytics");
            if (prop == null || !prop.boolValue) return;
            prop.boolValue = false;
            so.ApplyModifiedPropertiesWithoutUndo();
        }

        /// <summary>Unity signs with its own debug key. Both builds use it: the test APK stays debug-signed, and the
        /// release .aab is re-signed with the upload key by jarsigner afterwards (see the header).</summary>
        public static void UseDebugSigning()
        {
            PlayerSettings.Android.useCustomKeystore = false;
            PlayerSettings.Android.keystorePass = "";
            PlayerSettings.Android.keyaliasPass = "";
        }

        [MenuItem("Bharat Rail/Build Release AAB (signed)", false, 61)]
        public static void BuildAab()
        {
            bool ok = false;
            var symbols = UnityEditor.Android.UserBuildSettings.DebugSymbols.level;
            var symbolsFormat = UnityEditor.Android.UserBuildSettings.DebugSymbols.format;
            try { ok = BuildAabInner(); }
            catch (Exception e) { Debug.LogError("[ReleaseBuild] FAILED: " + e.Message); }
            finally
            {
                // back to what the test APK uses: an .apk, no symbols zip
                EditorUserBuildSettings.buildAppBundle = false;
                UnityEditor.Android.UserBuildSettings.DebugSymbols.level = symbols;
                UnityEditor.Android.UserBuildSettings.DebugSymbols.format = symbolsFormat;
                AssetDatabase.SaveAssets();
            }
            if (Application.isBatchMode) EditorApplication.Exit(ok ? 0 : 1);
        }

        private static bool BuildAabInner()
        {
            Debug.Log($"[ReleaseBuild] Package name: {PackageName}, version {VersionName} (code {VersionCode}), " +
                      $"target API {(int)TargetSdk}, min API {(int)MinSdk}");

            // 1. Signing key from the environment, checked before anything slow happens
            string keystore = Environment.GetEnvironmentVariable(EnvKeystore);
            string storePass = Environment.GetEnvironmentVariable(EnvKeystorePass);
            string alias = Environment.GetEnvironmentVariable(EnvKeyAlias);
            string keyPass = Environment.GetEnvironmentVariable(EnvKeyPass);
            var missing = new System.Collections.Generic.List<string>();
            if (string.IsNullOrEmpty(keystore)) missing.Add(EnvKeystore);
            if (string.IsNullOrEmpty(storePass)) missing.Add(EnvKeystorePass);
            if (string.IsNullOrEmpty(alias)) missing.Add(EnvKeyAlias);
            if (string.IsNullOrEmpty(keyPass)) missing.Add(EnvKeyPass);
            if (missing.Count > 0)
            {
                Debug.LogError("[ReleaseBuild] Missing environment variable(s): " + string.Join(", ", missing) +
                               ". Set all four (upload keystore path, its password, key alias, key password) " +
                               "before building; see mobile/docs/RELEASE.md.");
                return false;
            }
            keystore = Path.GetFullPath(keystore);
            if (!File.Exists(keystore))
            {
                Debug.LogError($"[ReleaseBuild] {EnvKeystore} points to a file that does not exist: {keystore}");
                return false;
            }
            string projectRoot = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
            string repoRoot = Path.GetFullPath(Path.Combine(projectRoot, ".."));
            if (keystore.StartsWith(repoRoot + Path.DirectorySeparatorChar, StringComparison.Ordinal))
            {
                Debug.LogError("[ReleaseBuild] The keystore is inside the git repository. Move it outside the repo " +
                               "(for example ~/keys/) so it can never be committed; see mobile/docs/RELEASE.md.");
                return false;
            }

            // 2. Scenes, URP, shared Android settings, size settings
            if (!File.Exists(BootScene) || !File.Exists(DrivingScene))
                ProjectSetup.SetupAll();
            BuildTools.EnsureUrp();
            ApplyAndroidPlayerSettings();
            BuildTools.ApplySizeSettings();

            // 3. Release-only: an .aab, not a development build, native symbols for Play's crash reports
            EditorUserBuildSettings.buildAppBundle = true;
            EditorUserBuildSettings.development = false;
            EditorUserBuildSettings.exportAsGoogleAndroidProject = false;
            UnityEditor.Android.UserBuildSettings.DebugSymbols.level = Unity.Android.Types.DebugSymbolLevel.SymbolTable;
            UnityEditor.Android.UserBuildSettings.DebugSymbols.format =
                Unity.Android.Types.DebugSymbolFormat.Zip | Unity.Android.Types.DebugSymbolFormat.IncludeInBundle;

            // 4. Unity's debug key for the build itself; the upload key is applied by jarsigner in step 6
            UseDebugSigning();

            // 5. Build
            Directory.CreateDirectory("Builds");
            foreach (var old in Directory.GetFiles("Builds", "BharatRail-release*.symbols.zip")) File.Delete(old);
            var options = new BuildPlayerOptions
            {
                scenes = new[] { BootScene, DrivingScene },
                locationPathName = AabPath,
                target = BuildTarget.Android,
                options = BuildOptions.None,
            };
            BuildReport report = BuildPipeline.BuildPlayer(options);
            var summary = report.summary;
            long aabBytes = File.Exists(AabPath) ? new FileInfo(AabPath).Length : 0;
            Debug.Log($"[ReleaseBuild] Unity build: {summary.result}, {PackageName} {VersionName} (code {VersionCode}), " +
                      $".aab {aabBytes / (1024f * 1024f):0.0} MB, {summary.totalErrors} errors, " +
                      $"{summary.totalTime.TotalSeconds:0} s -> {AabPath}");
            if (summary.result != BuildResult.Succeeded) return false;

            // 6. Sign with the upload key
            if (!SignWithUploadKey(AabPath, keystore, alias)) return false;

            BuildSizeReport.Write(report, Path.ChangeExtension(AabPath, null) + "-size.txt");
            var symbols = Directory.GetFiles("Builds", "BharatRail-release*.symbols.zip");
            if (symbols.Length == 0)
                Debug.LogWarning("[ReleaseBuild] No symbols.zip found next to the .aab (the symbols are still inside the .aab).");
            foreach (var s in symbols)
                Debug.Log($"[ReleaseBuild] Native debug symbols: {s} ({new FileInfo(s).Length / (1024f * 1024f):0.0} MB)");
            Debug.Log($"[ReleaseBuild] Done: {AabPath} ({new FileInfo(AabPath).Length / (1024f * 1024f):0.0} MB), " +
                      $"signed with the upload key '{alias}'. Upload it to Play Console.");
            return true;
        }

        /// <summary>Replaces the debug signature of the .aab with the upload key (v1 JAR signature, what Play wants
        /// for an app bundle) and verifies it. Passwords are read by jarsigner from the environment.</summary>
        private static bool SignWithUploadKey(string aab, string keystore, string alias)
        {
            using (var zip = ZipFile.Open(aab, ZipArchiveMode.Update))
            {
                var old = new System.Collections.Generic.List<ZipArchiveEntry>();
                foreach (var e in zip.Entries)
                {
                    string n = e.FullName.ToUpperInvariant();
                    if (!n.StartsWith("META-INF/") || n.IndexOf('/', 9) >= 0) continue;
                    if (n == "META-INF/MANIFEST.MF" || n.EndsWith(".SF") || n.EndsWith(".RSA") ||
                        n.EndsWith(".DSA") || n.EndsWith(".EC"))
                        old.Add(e);
                }
                foreach (var e in old) e.Delete();
            }

            string jarsigner = Path.Combine(UnityEditor.Android.AndroidExternalToolsSettings.jdkRootPath, "bin", "jarsigner");
            if (!File.Exists(jarsigner))
            {
                Debug.LogError($"[ReleaseBuild] jarsigner not found at {jarsigner} (Unity's Android JDK).");
                return false;
            }
            if (!Run(jarsigner, $"-keystore \"{keystore}\" -storepass:env {EnvKeystorePass} -keypass:env {EnvKeyPass} " +
                                $"-sigalg SHA256withRSA -digestalg SHA-256 \"{Path.GetFullPath(aab)}\" \"{alias}\"", "sign"))
                return false;
            return Run(jarsigner, $"-verify \"{Path.GetFullPath(aab)}\"", "verify");
        }

        private static bool Run(string exe, string args, string what)
        {
            var psi = new ProcessStartInfo(exe, args)
            {
                UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true,
            };
            using (var p = Process.Start(psi))
            {
                string output = p.StandardOutput.ReadToEnd() + p.StandardError.ReadToEnd();
                p.WaitForExit();
                // jarsigner never prints the passwords; its output is safe to log
                if (p.ExitCode != 0)
                {
                    Debug.LogError($"[ReleaseBuild] jarsigner {what} failed (exit {p.ExitCode}): {output.Trim()}");
                    return false;
                }
                Debug.Log($"[ReleaseBuild] jarsigner {what}: {output.Trim()}");
                return true;
            }
        }
    }
}
#endif
