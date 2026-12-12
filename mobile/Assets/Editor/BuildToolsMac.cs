// BuildToolsMac — a macOS build of the same scenes, for reading logs and screenshots on the Mac
// when no phone is attached. Headless:
//   Unity -batchmode -nographics -projectPath "$PWD" -buildTarget OSXUniversal \
//         -executeMethod BharatRailSim.Editor.BuildToolsMac.BuildMac -logFile Logs/build-mac.log -quit
// "-macOut <path/Name.app>" builds somewhere else (e.g. a scratch folder), leaving Builds/Mac/BharatRail.app (which
// the owner may have open) untouched.
#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

namespace BharatRailSim.Editor
{
    public static class BuildToolsMac
    {
        public const string AppPath = "Builds/Mac/BharatRail.app";

        public static void BuildMac()
        {
            string path = AppPath;
            var args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == "-macOut") path = args[i + 1];
            // The self-test is launched from a shell, so its window may never get focus; without this
            // the player pauses right after boot. Only for this debug build: restored afterwards.
            bool runInBackground = PlayerSettings.runInBackground;
            PlayerSettings.runInBackground = true;
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { "Assets/_Game/Scenes/Boot.unity", "Assets/_Game/Scenes/Driving.unity" },
                locationPathName = path,
                target = BuildTarget.StandaloneOSX,
                options = BuildOptions.Development,
            });
            PlayerSettings.runInBackground = runInBackground;
            Debug.Log($"[BuildToolsMac] Result: {report.summary.result} -> {path}");
            if (Application.isBatchMode && report.summary.result != UnityEditor.Build.Reporting.BuildResult.Succeeded)
                EditorApplication.Exit(1);
        }
    }
}
#endif
