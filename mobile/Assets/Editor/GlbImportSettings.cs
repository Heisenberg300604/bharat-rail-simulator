// GlbImportSettings — post-processor for GLB model imports.
// Ensures locomotive and coach models are set up correctly:
// - Metres scale (GLBs are already in metres)
// - Read/write mesh for GPU instancing
// - Generate lightmap UVs off
// - Material extraction to _Game/Materials
// - Mesh compression on

#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

namespace BharatRailSim.Editor
{
    public class GlbImportSettings : AssetPostprocessor
    {
        private void OnPreprocessModel()
        {
            // Only process models in our game folder
            if (!assetPath.Contains("_Game/Models")) return;

            var importer = assetImporter as ModelImporter;
            if (importer == null) return;

            // Scale: GLBs from the web game are in metres
            importer.globalScale = 1f;
            importer.useFileScale = true;

            // Mesh settings
            importer.isReadable = false; // GPU-only unless instancing needs it
            importer.meshCompression = ModelImporterMeshCompression.Medium;
            importer.generateSecondaryUV = false;
            importer.addCollider = false;

            // Animation: trains don't have baked animations
            importer.importAnimation = false;
            importer.animationType = ModelImporterAnimationType.None;

            // Materials: extract to our materials folder
            importer.materialImportMode = ModelImporterMaterialImportMode.ImportViaMaterialDescription;
            importer.materialLocation = ModelImporterMaterialLocation.External;

            // Normals
            importer.importNormals = ModelImporterNormals.Import;
            importer.importTangents = ModelImporterTangents.CalculateMikk;

            Debug.Log($"[GlbImport] Pre-processing: {assetPath}");
        }

        private void OnPostprocessModel(GameObject go)
        {
            if (!assetPath.Contains("_Game/Models")) return;

            // Enable GPU instancing on all materials
            var renderers = go.GetComponentsInChildren<Renderer>(true);
            foreach (var r in renderers)
            {
                foreach (var mat in r.sharedMaterials)
                {
                    if (mat != null)
                        mat.enableInstancing = true;
                }
            }

            // If this is a locomotive, ensure it has a "Wheels" child for rotation
            if (assetPath.Contains("locomotive") || assetPath.Contains("loco"))
            {
                var wheels = go.transform.Find("Wheels");
                if (wheels == null)
                {
                    // Create an empty Wheels group (user can reparent wheel meshes into it)
                    var wheelsGo = new GameObject("Wheels");
                    wheelsGo.transform.SetParent(go.transform, false);
                    Debug.Log($"[GlbImport] Added Wheels group to {go.name}");
                }
            }

            // If this is a coach, ensure LOD children exist
            if (assetPath.Contains("stock") || assetPath.Contains("coach"))
            {
                var detail = go.transform.Find("Detail");
                if (detail == null)
                {
                    // The whole model IS the detail version
                    // Rename root children under a "Detail" group
                    var detailGo = new GameObject("Detail");
                    detailGo.transform.SetParent(go.transform, false);
                    // Don't reparent automatically — user may want to arrange manually
                }

                // Simple placeholder (empty — procedural coach is used beyond LOD distance)
                var simple = go.transform.Find("Simple");
                if (simple == null)
                {
                    var simpleGo = new GameObject("Simple");
                    simpleGo.transform.SetParent(go.transform, false);
                    simpleGo.SetActive(false);
                }

                // Wheels child
                var wheels = go.transform.Find("Wheels");
                if (wheels == null)
                {
                    var wheelsGo = new GameObject("Wheels");
                    wheelsGo.transform.SetParent(go.transform, false);
                }
            }

            Debug.Log($"[GlbImport] Post-processed: {go.name} ({renderers.Length} renderers)");
        }
    }
}
#endif
