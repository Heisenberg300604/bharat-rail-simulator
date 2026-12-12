// ModelImportSettings — import settings for the GLB models' textures (P8, APK size).
//
// scripts/convert-models.mjs writes every model image of 512 px or more as a file in <Folder>/Textures/
// (<stem>-<n>.jpg|png, referenced by a relative uri from the .glb). glTFast's importer then uses that Texture2D
// asset instead of making its own uncompressed RGB(A)32 sub-asset, so the texture is compressed here:
//   all platforms   mipmaps, sRGB (every image left is a base colour / emissive map), trilinear, max 2048
//   Android         ASTC 6x6 (3.56 bits per pixel: a 1024² map with mips is 0.6 MB instead of 4-5.6 MB)
//   Standalone      the default compressed format (DXT1 / DXT5)
// Low tier halves them again at runtime (QualitySettings global mipmap limit), as before.
//
// Import order: glTFast does not declare its external textures as dependencies, so a model imported before its
// textures (a fresh Library) would miss them. Whenever a texture here is imported, the models of that folder
// that use it are re-imported after it (Bharat Rail > Models > Reimport Models does all of them).

#if UNITY_EDITOR
using System.Collections.Generic;
using System.IO;
using UnityEditor;

namespace BharatRailSim.Editor
{
    public class ModelImportSettings : AssetPostprocessor
    {
        private const int Version = 1; // bump when the rules below change: every model texture re-imports
        public const int MaxSize = 2048;

        private static bool IsModelTexture(string path)
        {
            path = path.Replace('\\', '/');
            return (path.StartsWith("Assets/Resources/Models/") || path.StartsWith("Assets/_Game/Models/"))
                   && path.Contains("/Textures/");
        }

        public override uint GetVersion() => Version;

        private void OnPreprocessTexture()
        {
            if (!IsModelTexture(assetPath)) return;
            var ti = (TextureImporter)assetImporter;
            ti.textureType = TextureImporterType.Default;
            ti.textureShape = TextureImporterShape.Texture2D;
            ti.sRGBTexture = true;
            ti.mipmapEnabled = true;
            ti.isReadable = false;
            ti.filterMode = UnityEngine.FilterMode.Trilinear;
            ti.alphaSource = assetPath.EndsWith(".png") ? TextureImporterAlphaSource.FromInput : TextureImporterAlphaSource.None;
            ti.alphaIsTransparency = false;
            ti.npotScale = TextureImporterNPOTScale.ToNearest;
            ti.maxTextureSize = MaxSize;
            ti.textureCompression = TextureImporterCompression.Compressed;
            ti.compressionQuality = 50;
            ti.crunchedCompression = false;

            ti.SetPlatformTextureSettings(new TextureImporterPlatformSettings
            {
                name = "Android",
                overridden = true,
                maxTextureSize = MaxSize,
                format = TextureImporterFormat.ASTC_6x6,
                textureCompression = TextureImporterCompression.Compressed,
                compressionQuality = 50,
            });
        }

        private static void OnPostprocessAllAssets(string[] imported, string[] deleted, string[] moved, string[] movedFrom)
        {
            var models = new HashSet<string>();
            foreach (var p in imported)
            {
                if (!IsModelTexture(p)) continue;
                // <Folder>/Textures/<stem>-<n>.ext -> <Folder>/<stem>.glb
                string name = Path.GetFileNameWithoutExtension(p);
                int dash = name.LastIndexOf('-');
                if (dash <= 0) continue;
                string folder = Path.GetDirectoryName(Path.GetDirectoryName(p)).Replace('\\', '/');
                string glb = $"{folder}/{name.Substring(0, dash)}.glb";
                if (File.Exists(glb)) models.Add(glb);
            }
            foreach (var glb in models) AssetDatabase.ImportAsset(glb, ImportAssetOptions.ForceUpdate);
        }

        [MenuItem("Bharat Rail/Models/Reimport Models", false, 80)]
        public static void ReimportModels()
        {
            foreach (var guid in AssetDatabase.FindAssets("t:Texture2D", new[] { "Assets/Resources/Models", "Assets/_Game/Models" }))
            {
                string p = AssetDatabase.GUIDToAssetPath(guid);
                if (IsModelTexture(p)) AssetDatabase.ImportAsset(p, ImportAssetOptions.ForceUpdate);
            }
        }
    }
}
#endif
