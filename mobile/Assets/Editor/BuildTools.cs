// BuildTools — one-command test APK for a phone.
// Menu: Bharat Rail > Build Test APK
// Headless (from mobile/):
//   Unity -batchmode -nographics -projectPath "$PWD" -buildTarget Android \
//         -executeMethod BharatRailSim.Editor.BuildTools.BuildTestApk -logFile Logs/build.log -quit
// Output: mobile/Builds/BharatRail-test.apk (Builds/ is git-ignored).

#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace BharatRailSim.Editor
{
    public static class BuildTools
    {
        private const string BootScene = "Assets/_Game/Scenes/Boot.unity";
        private const string DrivingScene = "Assets/_Game/Scenes/Driving.unity";
        private const string PipelinePath = "Assets/Settings/URP_Medium.asset"; // default; Low/High are URP_Low/URP_High
        public const string ApkPath = "Builds/BharatRail-test.apk";

        [MenuItem("Bharat Rail/Build Test APK", false, 60)]
        public static void BuildTestApk()
        {
            // 1. Scenes, materials, prefabs (only the first time)
            if (!File.Exists(BootScene) || !File.Exists(DrivingScene))
                ProjectSetup.SetupAll();

            // 2. URP must be the active pipeline, or URP materials draw pink
            EnsureUrp();

            // 3. Android player settings for a sideloaded test build
            PlayerSettings.companyName = "BharatRailSim";
            PlayerSettings.productName = "Bharat Rail Simulator";
            PlayerSettings.SetApplicationIdentifier(UnityEditor.Build.NamedBuildTarget.Android, "com.bharatrailsim.game");
            PlayerSettings.SetScriptingBackend(UnityEditor.Build.NamedBuildTarget.Android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel28;
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.LandscapeLeft;
            PlayerSettings.allowedAutorotateToLandscapeLeft = true;
            PlayerSettings.allowedAutorotateToLandscapeRight = true;
            PlayerSettings.allowedAutorotateToPortrait = false;
            PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;
            EditorUserBuildSettings.buildAppBundle = false; // an .apk we can install directly, not a Play Store .aab
            ApplySizeSettings();

            // 4. Build
            Directory.CreateDirectory("Builds");
            var options = new BuildPlayerOptions
            {
                scenes = new[] { BootScene, DrivingScene },
                locationPathName = ApkPath,
                target = BuildTarget.Android,
                options = BuildOptions.None,
            };
            BuildReport report = BuildPipeline.BuildPlayer(options);
            var summary = report.summary;
            Debug.Log($"[BuildTools] Result: {summary.result}, size {summary.totalSize / (1024f * 1024f):0.0} MB, " +
                      $"{summary.totalErrors} errors, {summary.totalTime.TotalSeconds:0} s -> {ApkPath}");
            if (summary.result == BuildResult.Succeeded)
                BuildSizeReport.Write(report, Path.ChangeExtension(ApkPath, null) + "-size.txt");
            if (Application.isBatchMode && summary.result != BuildResult.Succeeded)
                EditorApplication.Exit(1);
        }

        /// <summary>P8 size settings for Android (mobile CLAUDE.md §8.3), set through the API so nobody edits
        /// ProjectSettings.asset by hand: managed stripping Medium (the game's assembly is kept whole by
        /// Assets/link.xml), engine code stripping on, ASTC as the default texture format.</summary>
        public static void ApplySizeSettings()
        {
            var android = UnityEditor.Build.NamedBuildTarget.Android;
            PlayerSettings.SetManagedStrippingLevel(android, ManagedStrippingLevel.Medium);
            PlayerSettings.stripEngineCode = true;
            EditorUserBuildSettings.androidBuildSubtarget = MobileTextureSubtarget.ASTC;
        }

        private static void EnsureUrp()
        {
            var asset = AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(PipelinePath);
            if (asset == null)
            {
                if (!AssetDatabase.IsValidFolder("Assets/Settings"))
                    AssetDatabase.CreateFolder("Assets", "Settings");
                var renderer = ScriptableObject.CreateInstance<UniversalRendererData>();
                AssetDatabase.CreateAsset(renderer, "Assets/Settings/URP_Mobile_Renderer.asset");
                asset = UniversalRenderPipelineAsset.Create(renderer);
                AssetDatabase.CreateAsset(asset, PipelinePath);
                AssetDatabase.SaveAssets();
            }

            if (GraphicsSettings.defaultRenderPipeline == null) GraphicsSettings.defaultRenderPipeline = asset;
            // Each quality level (Low/Medium/High, Core/QualityTier.cs) carries its own URP asset: only fill gaps.
            int current = QualitySettings.GetQualityLevel();
            for (int i = 0; i < QualitySettings.names.Length; i++)
            {
                QualitySettings.SetQualityLevel(i, false);
                if (QualitySettings.renderPipeline == null) QualitySettings.renderPipeline = asset;
            }
            QualitySettings.SetQualityLevel(current, false);
            AssetDatabase.SaveAssets();
        }
    }
}
#endif
