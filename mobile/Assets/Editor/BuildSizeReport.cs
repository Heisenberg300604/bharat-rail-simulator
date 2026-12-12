// BuildSizeReport — what makes the build big (P8).
//
//   BuildSizeReport.Write(report, path)   after a build: size per asset type and per folder, and the biggest
//                                         source assets (packed size, as Unity wrote them before the APK's zip).
//                                         BuildTools.BuildTestApk writes Builds/BharatRail-test-size.txt.
//   ModelReport (menu Bharat Rail > Models > Model Report, batch:
//   -executeMethod BharatRailSim.Editor.BuildSizeReport.ModelReport)
//                                         every GLB under Resources/Models: its meshes (vertices, vertex layout)
//                                         and the textures its materials use (size, format for the active target,
//                                         embedded sub-asset or project file) -> Logs/model-report.txt.

#if UNITY_EDITOR
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;
using UnityEngine.Profiling;

namespace BharatRailSim.Editor
{
    public static class BuildSizeReport
    {
        public static void Write(BuildReport report, string path, int top = 60)
        {
            var bySource = new Dictionary<string, ulong>();
            var byType = new Dictionary<string, ulong>();
            var byFolder = new Dictionary<string, ulong>();
            ulong total = 0;
            foreach (var pa in report.packedAssets)
            foreach (var c in pa.contents)
            {
                string src = string.IsNullOrEmpty(c.sourceAssetPath) ? "(built-in / generated)" : c.sourceAssetPath;
                ulong sz = c.packedSize;
                total += sz;
                bySource[src] = (bySource.TryGetValue(src, out var a) ? a : 0) + sz;
                string type = c.type != null ? c.type.Name : "?";
                byType[type] = (byType.TryGetValue(type, out var b) ? b : 0) + sz;
                string folder = Folder(src);
                byFolder[folder] = (byFolder.TryGetValue(folder, out var f) ? f : 0) + sz;
            }

            var sb = new StringBuilder();
            sb.AppendLine($"Build {report.summary.platform} {report.summary.result}: output {Mb(report.summary.totalSize)} " +
                          $"({report.summary.outputPath}); packed assets {Mb(total)}");
            sb.AppendLine();
            sb.AppendLine("By type:");
            foreach (var kv in byType.OrderByDescending(k => k.Value)) sb.AppendLine($"  {Mb(kv.Value),10}  {kv.Key}");
            sb.AppendLine();
            sb.AppendLine("By folder:");
            foreach (var kv in byFolder.OrderByDescending(k => k.Value).Take(30)) sb.AppendLine($"  {Mb(kv.Value),10}  {kv.Key}");
            sb.AppendLine();
            sb.AppendLine($"Biggest {top} source assets:");
            foreach (var kv in bySource.OrderByDescending(k => k.Value).Take(top)) sb.AppendLine($"  {Mb(kv.Value),10}  {kv.Key}");
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path)));
            File.WriteAllText(path, sb.ToString());
            Debug.Log($"[BuildSizeReport] {path}\n{sb}");
        }

        private static string Folder(string src)
        {
            if (!src.StartsWith("Assets/") && !src.StartsWith("Packages/")) return src;
            var parts = src.Split('/');
            int depth = src.StartsWith("Packages/") ? 2 : Mathf.Min(4, parts.Length - 1);
            return string.Join("/", parts.Take(depth));
        }

        private static string Mb(ulong bytes) => $"{bytes / (1024.0 * 1024.0):0.00} MB";

        [MenuItem("Bharat Rail/Models/Model Report", false, 81)]
        public static void ModelReport()
        {
            var sb = new StringBuilder();
            sb.AppendLine($"Model report, target {EditorUserBuildSettings.activeBuildTarget}");
            foreach (var guid in AssetDatabase.FindAssets("glob:\"*.glb\"", new[] { "Assets/Resources/Models", "Assets/_Game/Models" }))
            {
                string path = AssetDatabase.GUIDToAssetPath(guid);
                if (!path.EndsWith(".glb")) continue;
                long meshBytes = 0, texBytes = 0;
                var lines = new List<string>();
                var textures = new HashSet<Texture>();
                foreach (var o in AssetDatabase.LoadAllAssetsAtPath(path))
                {
                    if (o is Mesh m)
                    {
                        long sz = Profiler.GetRuntimeMemorySizeLong(m);
                        meshBytes += sz;
                        var layout = string.Join(",", m.GetVertexAttributes().Select(a => $"{a.attribute}:{a.format}x{a.dimension}"));
                        lines.Add($"    mesh {m.name}: {m.vertexCount} v, {SubTris(m)} tris, readable {m.isReadable}, {layout}, {sz / 1024} KB");
                    }
                    else if (o is Material mat)
                    {
                        foreach (var id in mat.GetTexturePropertyNameIDs())
                        {
                            var t = mat.GetTexture(id);
                            if (t != null) textures.Add(t);
                        }
                    }
                    else if (o is Texture2D t2) textures.Add(t2);
                }
                foreach (var t in textures)
                {
                    long sz = Profiler.GetRuntimeMemorySizeLong(t);
                    texBytes += sz;
                    string tp = AssetDatabase.GetAssetPath(t);
                    string fmt = t is Texture2D t2 ? t2.format.ToString() : t.GetType().Name;
                    if (tp != path && AssetImporter.GetAtPath(tp) is TextureImporter ti)
                    {
                        var ps = ti.GetPlatformTextureSettings("Android");
                        fmt += $" (Android {(ps.overridden ? ps.format.ToString() : "default")}, max {ps.maxTextureSize})";
                    }
                    lines.Add($"    tex {t.name} {t.width}x{t.height} {fmt} {(tp == path ? "embedded" : tp)}, {sz / 1024} KB");
                }
                sb.AppendLine($"{path}: meshes {meshBytes / 1024} KB, textures {texBytes / 1024} KB (editor memory)");
                foreach (var l in lines) sb.AppendLine(l);
            }
            Directory.CreateDirectory("Logs");
            File.WriteAllText("Logs/model-report.txt", sb.ToString());
            Debug.Log("[ModelReport] Logs/model-report.txt\n" + sb);
        }

        private static long SubTris(Mesh m)
        {
            long n = 0;
            for (int s = 0; s < m.subMeshCount; s++) n += m.GetIndexCount(s) / 3;
            return n;
        }
    }
}
#endif
