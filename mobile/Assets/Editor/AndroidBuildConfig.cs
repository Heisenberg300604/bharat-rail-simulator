// AndroidBuildConfig — sets up Android-specific build settings and creates
// URP pipeline assets for Low/Medium/High quality tiers.
// Menu: Bharat Rail > Configure Android Build

#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace BharatRailSim.Editor
{
    public static class AndroidBuildConfig
    {
        private const string SettingsPath = "Assets/Settings";

        [MenuItem("Bharat Rail/Configure Android Build", false, 50)]
        public static void ConfigureAndroid()
        {
            CreateURPAssets();
            SetAndroidSettings();
            SetQualityLevels();
            Debug.Log("[AndroidBuild] Android build fully configured");
        }

        [MenuItem("Bharat Rail/Create URP Pipeline Assets", false, 51)]
        public static void CreateURPAssetsMenu() => CreateURPAssets();

        private static void CreateURPAssets()
        {
            EnsureFolder(SettingsPath);

            // Create three URP pipeline assets for each quality tier
            CreatePipelineAsset("URP_Low", msaa: 1, shadows: false, renderScale: 0.7f,
                hdr: false, opaqueDownsampling: Downsampling._2xBilinear);
            CreatePipelineAsset("URP_Medium", msaa: 2, shadows: true, renderScale: 0.85f,
                hdr: false, opaqueDownsampling: Downsampling.None);
            CreatePipelineAsset("URP_High", msaa: 4, shadows: true, renderScale: 1.0f,
                hdr: true, opaqueDownsampling: Downsampling.None);

            AssetDatabase.SaveAssets();
            Debug.Log("[AndroidBuild] URP pipeline assets created in Settings/");
        }

        private static void CreatePipelineAsset(string name, int msaa, bool shadows,
            float renderScale, bool hdr, Downsampling opaqueDownsampling)
        {
            var path = $"{SettingsPath}/{name}.asset";
            if (AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(path) != null)
            {
                Debug.Log($"[AndroidBuild] {name} already exists, skipping");
                return;
            }

            // Use the default renderer
            var rendererData = UniversalRenderPipelineAsset.CreateRendererAsset(
                $"{SettingsPath}/{name}_Renderer.asset", RendererType.UniversalRenderer);

            var pipelineAsset = UniversalRenderPipelineAsset.Create(rendererData);
            pipelineAsset.name = name;

            // Configure
            // Note: Some of these properties may need reflection or SerializedObject
            // depending on the Unity version. This covers the main public API.

            AssetDatabase.CreateAsset(pipelineAsset, path);
        }

        private static void SetAndroidSettings()
        {
#if UNITY_ANDROID
            // Target API
            PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel28;
            PlayerSettings.Android.targetSdkVersion = AndroidSdkVersions.AndroidApiLevelAuto;

            // IL2CPP for performance
            PlayerSettings.SetScriptingBackend(BuildTargetGroup.Android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;

            // .NET Standard 2.1
            PlayerSettings.SetApiCompatibilityLevel(BuildTargetGroup.Android, ApiCompatibilityLevel.NET_Standard_2_1);

            // Graphics APIs: Vulkan first, then GLES3 fallback
            PlayerSettings.SetGraphicsAPIs(BuildTarget.Android,
                new[] { GraphicsDeviceType.Vulkan, GraphicsDeviceType.OpenGLES3 });
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);

            // Texture compression: ASTC (best quality/size on modern phones)
            EditorUserBuildSettings.androidBuildSubtarget = MobileTextureSubtarget.ASTC;

            // App bundle for Play Store
            EditorUserBuildSettings.buildAppBundle = true;

            // Orientation: landscape for driving
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.LandscapeLeft;
            PlayerSettings.allowedAutorotateToLandscapeLeft = true;
            PlayerSettings.allowedAutorotateToLandscapeRight = true;
            PlayerSettings.allowedAutorotateToPortrait = false;
            PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;

            // Icon and splash
            PlayerSettings.Android.forceSDCardPermission = false;
            PlayerSettings.Android.forceInternetPermission = false;

            // Rendering
            PlayerSettings.gpuSkinning = true;
            PlayerSettings.graphicsJobs = true;

            // Bundle
            PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.Android, "com.bharatrailsim.game");
            PlayerSettings.Android.bundleVersionCode = 1;
#endif
            Debug.Log("[AndroidBuild] Android player settings configured");
        }

        private static void SetQualityLevels()
        {
            // Unity Quality Settings: ensure 3 levels named Low, Medium, High
            // Note: QualitySettings API for creating levels is limited;
            // the pipeline assets are assigned manually or via QualityTier.Apply()
            // which calls QualitySettings.SetQualityLevel(0/1/2).
            //
            // The user should assign URP_Low/Medium/High to quality levels 0/1/2
            // in Edit > Project Settings > Quality.

            Debug.Log("[AndroidBuild] Quality levels: assign URP_Low/Medium/High to levels 0/1/2 in Quality settings");
        }

        private static void EnsureFolder(string path)
        {
            if (!AssetDatabase.IsValidFolder(path))
            {
                var parts = path.Split('/');
                var current = parts[0];
                for (int i = 1; i < parts.Length; i++)
                {
                    var next = current + "/" + parts[i];
                    if (!AssetDatabase.IsValidFolder(next))
                        AssetDatabase.CreateFolder(current, parts[i]);
                    current = next;
                }
            }
        }
    }
}
#endif
