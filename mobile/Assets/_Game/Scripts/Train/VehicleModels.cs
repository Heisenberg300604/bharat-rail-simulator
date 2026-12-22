// VehicleModels — builds a VehicleVisual for a VehicleSpec (web Train.jsx per-kind setup): the GLB body
// from Resources/Models (web loadGlbModel.js loadMergedModel), the procedural far body / fallback, the
// shared materials. Owned by the vehicle-models agent; Create's signature is the contract.
//
// GLB -> body (GlbModel, cached per file, shared by every vehicle that uses it):
//   glTFast imports a .glb as a GameObject whose nodes mirror the glTF and negates X, so the model's +Z
//   (the leading / head-lamp end of every loco here, checked against the files) is already the Unity
//   vehicle's +Z and nothing is mirrored: web frame (z, y, -x) of the model = Unity (-x, y, z).
//   As on the web, all meshes are MERGED into one mesh with one sub-mesh per material (1 draw call per
//   material), centred along the length and the width, lowest point on the rail (y = 0).
//   Better than the web: every opaque, untextured, non-emissive material is baked into vertex colours
//   and drawn by ONE shared material (BVZI: 21 materials -> 4 draw calls, BCNA 1, BTPN 2, WAP-4 2).
//
// Materials: glTFast's own materials are NOT drawn. They are URP shader-graph PBR materials (they would
// ship: the prefabs in Resources reference them, so Unity includes the graphs with the variants those
// materials use), but a full PBR Lit graph per pixel is too dear for a budget Mali phone, and glTFast
// drops KHR_materials_emissive_strength. Each one is replaced at load by BharatRail/Vehicle (see the
// shader) with the same texture and colours; emissive strengths are restored from the table below.

using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using BharatRailSim.Core;

namespace BharatRailSim.Train
{
    /// <summary>A loaded GLB as one mesh (sub-mesh per material) in the Unity vehicle frame.</summary>
    public sealed class GlbModel
    {
        public string file;
        public Mesh mesh;
        public Material[] materials;
        /// <summary>After centring: x = width, z = length, min y = 0.</summary>
        public Bounds bounds;
        public int triangles;
        /// <summary>Web measureLampAnchors, Unity frame; valid when <see cref="hasAnchors"/>.</summary>
        public Vector3 headAnchor, markerRight, markerLeft;
        public bool hasAnchors;
        /// <summary>What centring moved the model by.</summary>
        internal Vector3 shift;
    }

    public static class VehicleModels
    {
        // ---------------------------------------------------------------- switches (quality presets)

        /// <summary>Web preset coachModelLod 0 (ultraLow): false = never the GLB coach body.</summary>
        public static bool GlbCoaches = true;
        /// <summary>The real-time headlight spot only on the player's loco (as on the web).</summary>
        public static bool HeadlightPlayerOnly = true;
        /// <summary>Keep the merged GLB meshes readable (CoachLiveries may read vertices). False frees the CPU copy.</summary>
        public static bool KeepMeshesReadable = true;

        // ---------------------------------------------------------------- shared materials

        private static Shader vehicleShader, glowShader;
        private static Material procMat, procLampOnMat, flatDoubleMat;
        private static readonly Dictionary<long, Material> glowMats = new Dictionary<long, Material>();
        private static Mesh glowQuad;
        private static readonly int LampLevelId = Shader.PropertyToID("_BharatLampLevel");
        private static float lampLevel = -1f;

        private static Shader VehicleShader
        {
            get
            {
                if (vehicleShader == null) vehicleShader = Resources.Load<Shader>("BharatRailVehicle");
                if (vehicleShader == null) vehicleShader = Shader.Find("Universal Render Pipeline/Simple Lit");
                return vehicleShader;
            }
        }

        private static Material NewVehicleMaterial(string name, bool vertexColor, bool doubleSided, float gloss)
        {
            var m = new Material(VehicleShader) { name = name };
            m.SetFloat("_VertexColor", vertexColor ? 1f : 0f);
            m.SetFloat("_Cull", doubleSided ? (float)CullMode.Off : (float)CullMode.Back);
            m.SetFloat("_Gloss", gloss);
            m.SetFloat("_SrcBlend", (float)BlendMode.One);
            m.SetFloat("_DstBlend", (float)BlendMode.Zero);
            m.SetFloat("_ZWrite", 1f);
            return m;
        }

        /// <summary>Every procedural part (loco stand-in, bogies, wheelsets, wagon proxies, rear ends): vertex colours.</summary>
        public static Material ProceduralMaterial =>
            procMat != null ? procMat : procMat = NewVehicleMaterial("VehicleProcedural", true, false, 1f);

        /// <summary>The same with the lamp lenses lit (web locoMats.lamp emissiveIntensity 4 / tail lamp 3.5).</summary>
        public static Material ProceduralLampOnMaterial
        {
            get
            {
                if (procLampOnMat == null)
                {
                    procLampOnMat = NewVehicleMaterial("VehicleProceduralLampOn", true, false, 1f);
                    procLampOnMat.SetFloat("_MaskEmission", 4f);
                }
                return procLampOnMat;
            }
        }

        private static Material FlatDoubleSidedMaterial =>
            flatDoubleMat != null ? flatDoubleMat : flatDoubleMat = NewVehicleMaterial("VehicleFlat", true, true, 1f);

        /// <summary>Lettering on thin quads off a body (web buildVanDecals material): transparent, a faint shine after dark.</summary>
        internal static Material DecalMaterial(string name, Texture2D map, float nightShine)
        {
            var m = NewVehicleMaterial(name, false, false, 0.27f);
            m.SetTexture("_BaseMap", map);
            m.EnableKeyword("_BASEMAP");
            m.SetTexture("_EmissionMap", map);
            m.EnableKeyword("_EMISSIONMAP");
            m.SetColor("_EmissionLamp", new Color(nightShine, nightShine, nightShine, 1f));
            SetTransparent(m);
            return m;
        }

        private static void SetTransparent(Material m)
        {
            m.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha);
            m.SetFloat("_DstBlend", (float)BlendMode.OneMinusSrcAlpha);
            m.SetFloat("_ZWrite", 0f); // web: transparent -> depthWrite false
            m.renderQueue = (int)RenderQueue.Transparent;
            m.SetOverrideTag("RenderType", "Transparent");
            m.SetShaderPassEnabled("ShadowCaster", false);
            m.SetShaderPassEnabled("DepthOnly", false);
        }

        /// <summary>Web env.lamps for every vehicle material and glow (also set by VehicleVisual.SetLamps).</summary>
        public static void SetLampLevel(float lamps)
        {
            if (Mathf.Abs(lamps - lampLevel) < 0.002f) return;
            lampLevel = lamps;
            Shader.SetGlobalFloat(LampLevelId, lamps);
        }

        /// <summary>A shared additive glow material (web createGlowMaterial day/night + the sprite's size and colour).</summary>
        internal static Material GlowMaterial(uint color, float size, float day, float night)
        {
            long key = ((long)color << 32) | (uint)(Mathf.RoundToInt(size * 10f) | (Mathf.RoundToInt(day * 100f) << 8) | (Mathf.RoundToInt(night * 100f) << 16));
            if (glowMats.TryGetValue(key, out var m) && m != null) return m;
            if (glowShader == null) glowShader = Resources.Load<Shader>("BharatRailVehicleGlow");
            if (glowShader == null) return null;
            m = new Material(glowShader) { name = "VehicleGlow" };
            m.SetColor("_Color", Hex(color));
            m.SetFloat("_Size", size);
            m.SetFloat("_Day", day);
            m.SetFloat("_Night", night);
            glowMats[key] = m;
            return m;
        }

        /// <summary>The glow sprite: 4 vertices at the origin, uv = corner; bounds padded so it is culled like a 3 m ball.</summary>
        internal static Mesh GlowQuad
        {
            get
            {
                if (glowQuad != null) return glowQuad;
                glowQuad = new Mesh { name = "VehicleGlowQuad" };
                glowQuad.vertices = new Vector3[4];
                glowQuad.uv = new[] { new Vector2(0, 0), new Vector2(1, 0), new Vector2(1, 1), new Vector2(0, 1) };
                glowQuad.triangles = new[] { 0, 1, 2, 0, 2, 3 };
                glowQuad.bounds = new Bounds(Vector3.zero, Vector3.one * 3f);
                return glowQuad;
            }
        }

        internal static Color Hex(uint rgb) => new Color(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, 1f);

        // ---------------------------------------------------------------- GLB models

        private static readonly Dictionary<string, GlbModel> models = new Dictionary<string, GlbModel>();
        /// <summary>BharatRail/Vehicle material -> the glTFast material it was converted from (CoachLiveries reads
        /// the palette texture and glTF factors from it).</summary>
        private static readonly Dictionary<Material, Material> sourceOf = new Dictionary<Material, Material>();
        public static Material SourceOf(Material converted) =>
            converted != null && sourceOf.TryGetValue(converted, out var s) ? s : null;

        /// <summary>KHR_materials_emissive_strength of the shipped models (glTFast ignores the extension;
        /// read from the .glb JSON): the red tail markers of the WAP-7 / WAG-9 and the coaches' saloon lights.</summary>
        private static float EmissiveStrength(string file, string material)
        {
            if (material != "PaletteMaterial003") return 1f;
            if (file == "wap7" || file == "wag9") return 10f;
            if (file == "icf-blue" || file == "lhb-red" || file == "icf-slr") return 3f;
            return 1f;
        }

        private static string Stem(string fileName)
        {
            if (string.IsNullOrEmpty(fileName)) return null;
            int dot = fileName.LastIndexOf('.');
            return dot > 0 ? fileName.Substring(0, dot) : fileName;
        }

        /// <summary>Web loadMergedModel(url, { forwardAxis: 'z' }): the model under Resources/Models/<paramref name="folder"/>,
        /// merged, centred, on the rail; cached. coach = the web's coach material rules (saloon lights and lit
        /// windows follow the lamps). Null when the file is missing (e.g. the WAP-5 stand-in) or unreadable.</summary>
        public static GlbModel Load(string folder, string fileName, bool coach = false)
        {
            string stem = Stem(fileName);
            if (stem == null) return null;
            string path = "Models/" + folder + "/" + stem;
            if (models.TryGetValue(path, out var cached)) return cached;
            GlbModel model = null;
            try
            {
                var prefab = Resources.Load<GameObject>(path);
                if (prefab != null) model = Merge(prefab, stem, coach, folder == "Locomotive");
            }
            catch (Exception e)
            {
                Debug.LogWarning($"VehicleModels: {path} failed to load, using the procedural body: {e.Message}");
            }
            models[path] = model;
            return model;
        }

        /// <summary>One named node of a model as its own mesh, in the frame of the whole (centred) model: the Vande Bharat's
        /// door leaves (web loadMergedModel `separate`). Null when missing; cached.</summary>
        public static GlbModel LoadNode(string folder, string fileName, string node, bool coach = false)
        {
            var whole = Load(folder, fileName, coach);
            if (whole == null) return null;
            string path = "Models/" + folder + "/" + Stem(fileName), key = path + "#" + node;
            if (models.TryGetValue(key, out var cached)) return cached;
            var prefab = Resources.Load<GameObject>(path);
            var part = prefab != null ? Merge(prefab, Stem(fileName), coach, false, node, whole.shift) : null;
            models[key] = part;
            return part;
        }

        private sealed class Bucket
        {
            public Material source;          // null = the shared flat (vertex-coloured) bucket
            public bool textured;
            public readonly List<int> indices = new List<int>();
        }

        private static GlbModel Merge(GameObject prefab, string stem, bool coach, bool measureLamps, string onlyNode = null, Vector3 nodeShift = default)
        {
            var filters = prefab.GetComponentsInChildren<MeshFilter>(true);
            var positions = new List<Vector3>(65536);
            var normals = new List<Vector3>(65536);
            var uvs = new List<Vector2>(65536);
            var colors = new List<Color32>(65536);
            var buckets = new List<Bucket>();
            var bucketOf = new Dictionary<Material, Bucket>();
            Bucket flat = null;
            bool anyFlat = false, missingNormals = false;

            var vBuf = new List<Vector3>();
            var nBuf = new List<Vector3>();
            var uvBuf = new List<Vector2>();
            var iBuf = new List<int>();
            var white = new Color32(255, 255, 255, 255);

            foreach (var mf in filters)
            {
                var mesh = mf.sharedMesh;
                var mr = mf.GetComponent<MeshRenderer>();
                if (mesh == null || mr == null || (onlyNode != null && mf.name != onlyNode)) continue;
                if (!mesh.isReadable)
                {
                    Debug.LogWarning($"VehicleModels: mesh {mesh.name} of {stem} is not readable; using the procedural body.");
                    return null;
                }
                var mats = mr.sharedMaterials;
                Matrix4x4 m = mf.transform.localToWorldMatrix; // in a one-node model (the vans) the prefab root is that node, with its scale
                Matrix4x4 nm = m.inverse.transpose;
                bool flip = m.determinant < 0f;
                mesh.GetVertices(vBuf);
                mesh.GetNormals(nBuf);
                mesh.GetUVs(0, uvBuf);
                bool hasN = nBuf.Count == vBuf.Count, hasUv = uvBuf.Count == vBuf.Count;
                if (!hasN) missingNormals = true;

                for (int s = 0; s < mesh.subMeshCount; s++)
                {
                    if (mesh.GetTopology(s) != MeshTopology.Triangles) continue;
                    Material src = s < mats.Length ? mats[s] : (mats.Length > 0 ? mats[mats.Length - 1] : null);
                    Texture tex = src != null ? FirstTexture(src, "baseColorTexture", "_BaseMap", "_MainTex") : null;
                    bool flatEligible = src == null || (tex == null && !IsTransparent(src) && !HasEmission(src));
                    Bucket bucket;
                    Color32 vc = white;
                    if (flatEligible)
                    {
                        if (flat == null) { flat = new Bucket(); buckets.Add(flat); }
                        bucket = flat;
                        anyFlat = true;
                        Color c = src != null ? FirstColor(src, Color.white, "baseColorFactor", "_BaseColor", "_Color") : Color.gray;
                        float gloss = Mathf.Clamp01(1f - FirstFloat(src, 0.6f, "roughnessFactor")) * 0.6f;
                        vc = new Color32((byte)Mathf.RoundToInt(Mathf.Clamp01(c.r) * 255f), (byte)Mathf.RoundToInt(Mathf.Clamp01(c.g) * 255f),
                                         (byte)Mathf.RoundToInt(Mathf.Clamp01(c.b) * 255f), (byte)Mathf.RoundToInt(gloss * 255f));
                    }
                    else if (!bucketOf.TryGetValue(src, out bucket))
                    {
                        bucket = new Bucket { source = src, textured = tex != null };
                        bucketOf[src] = bucket;
                        buckets.Add(bucket);
                    }

                    // the vertex range this sub-mesh uses (from its indices: descriptors may not carry it)
                    mesh.GetIndices(iBuf, s, true);
                    if (iBuf.Count < 3) continue;
                    int first = int.MaxValue, last = -1;
                    for (int i = 0; i < iBuf.Count; i++) { int ix = iBuf[i]; if (ix < first) first = ix; if (ix > last) last = ix; }
                    if (first < 0 || last >= vBuf.Count) continue;
                    int baseOut = positions.Count - first;
                    for (int i = first; i <= last; i++)
                    {
                        positions.Add(m.MultiplyPoint3x4(vBuf[i]));
                        normals.Add(hasN ? nm.MultiplyVector(nBuf[i]).normalized : Vector3.up);
                        // untextured parts get uv = 0: without a texture the shader reads uv as its masks
                        uvs.Add(bucket.textured && hasUv ? uvBuf[i] : Vector2.zero);
                        colors.Add(vc);
                    }
                    var outIdx = bucket.indices;
                    for (int i = 0; i + 2 < iBuf.Count; i += 3)
                    {
                        outIdx.Add(iBuf[i] + baseOut);
                        outIdx.Add(iBuf[flip ? i + 2 : i + 1] + baseOut);
                        outIdx.Add(iBuf[flip ? i + 1 : i + 2] + baseOut);
                    }
                }
            }
            if (positions.Count == 0) return null;

            // centre along the length (z) and the width (x); the lowest point on the rail
            Vector3 min = positions[0], max = positions[0];
            for (int i = 1; i < positions.Count; i++) { min = Vector3.Min(min, positions[i]); max = Vector3.Max(max, positions[i]); }
            var shift = new Vector3(-(min.x + max.x) * 0.5f, -min.y, -(min.z + max.z) * 0.5f);
            if (onlyNode != null) shift = nodeShift;
            for (int i = 0; i < positions.Count; i++) positions[i] += shift;

            var model = new GlbModel { file = stem, shift = shift };
            model.bounds = new Bounds(new Vector3(0f, (max.y - min.y) * 0.5f, 0f), max - min);
            if (measureLamps) MeasureLampAnchors(positions, model);

            var mesh2 = new Mesh { name = "Glb_" + stem };
            if (positions.Count > 65535) mesh2.indexFormat = IndexFormat.UInt32;
            mesh2.SetVertices(positions);
            mesh2.SetNormals(normals);
            mesh2.SetUVs(0, uvs);
            if (anyFlat) mesh2.SetColors(colors);
            mesh2.subMeshCount = buckets.Count;
            model.materials = new Material[buckets.Count];
            // opaque sub-meshes first, glass last (one renderer: the order inside it is the sub-mesh order)
            buckets.Sort((a, b) => (a.source != null && IsTransparent(a.source) ? 1 : 0) - (b.source != null && IsTransparent(b.source) ? 1 : 0));
            for (int b = 0; b < buckets.Count; b++)
            {
                mesh2.SetTriangles(buckets[b].indices, b, false);
                model.triangles += buckets[b].indices.Count / 3;
                model.materials[b] = buckets[b].source == null ? FlatDoubleSidedMaterial : Convert(buckets[b].source, stem, coach);
                if (buckets[b].source != null) sourceOf[model.materials[b]] = buckets[b].source;
            }
            if (missingNormals) mesh2.RecalculateNormals();
            if (onlyNode != null) mesh2.RecalculateBounds();
            else mesh2.bounds = model.bounds;
            mesh2.UploadMeshData(!KeepMeshesReadable);
            model.mesh = mesh2;
            return model;
        }

        // ---- reading glTFast's (or any) source material

        private static Texture FirstTexture(Material m, params string[] names)
        {
            foreach (var n in names) if (m.HasProperty(n)) { var t = m.GetTexture(n); if (t != null) return t; }
            return null;
        }

        private static Color FirstColor(Material m, Color fallback, params string[] names)
        {
            if (m != null) foreach (var n in names) if (m.HasProperty(n)) return m.GetColor(n);
            return fallback;
        }

        private static float FirstFloat(Material m, float fallback, params string[] names)
        {
            if (m != null) foreach (var n in names) if (m.HasProperty(n)) return m.GetFloat(n);
            return fallback;
        }

        private static bool IsTransparent(Material m) => m.renderQueue >= (int)RenderQueue.Transparent;

        private static bool HasEmission(Material m) => m.IsKeywordEnabled("_EMISSIVE") || m.IsKeywordEnabled("_EMISSION");

        /// <summary>glTFast material -> BharatRail/Vehicle with the same texture, colours, blending and culling.
        /// glTFast stores baseColorFactor already gamma-encoded; the (linear) emissive factor is encoded here.</summary>
        private static Material Convert(Material src, string stem, bool coach)
        {
            bool transparent = IsTransparent(src);
            bool doubleSided = !src.HasProperty("_Cull") || src.GetFloat("_Cull") < 0.5f;
            float gloss = Mathf.Clamp01(1f - FirstFloat(src, 0.6f, "roughnessFactor")) * 0.6f;
            var m = NewVehicleMaterial(src.name, false, doubleSided, transparent ? Mathf.Max(gloss, 0.5f) : gloss);
            Texture tex = FirstTexture(src, "baseColorTexture", "_BaseMap", "_MainTex");
            if (tex != null)
            {
                m.SetTexture("_BaseMap", tex);
                m.EnableKeyword("_BASEMAP");
            }
            m.SetColor("_BaseColor", FirstColor(src, Color.white, "baseColorFactor", "_BaseColor", "_Color"));

            Color emission = Color.black;
            Texture emissionMap = null;
            if (HasEmission(src))
            {
                emission = FirstColor(src, Color.black, "emissiveFactor", "_EmissionColor");
                if (QualitySettings.activeColorSpace == ColorSpace.Gamma) emission = emission.gamma;
                emissionMap = FirstTexture(src, "emissiveTexture", "_EmissionMap");
            }
            float strength = EmissiveStrength(stem, src.name);
            Color always = emission * strength, withLamps = Color.black;
            if (coach)
            {
                // web Train.jsx (coach models): saloon lights (emissive strength > 1) come on with the lamps;
                // see-through window glass glows warm (#ffd49a x 0.9) after dark, without the emissive map
                if (strength > 1f) { withLamps = always; always = Color.black; }
                else if (transparent) { withLamps = Hex(0xffd49a) * 0.9f; always = Color.black; emissionMap = null; }
            }
            always.a = 1f; withLamps.a = 1f;
            m.SetColor("_EmissionColor", always);
            m.SetColor("_EmissionLamp", withLamps);
            if (emissionMap != null && (always.maxColorComponent > 0f || withLamps.maxColorComponent > 0f))
            {
                m.SetTexture("_EmissionMap", emissionMap);
                m.EnableKeyword("_EMISSIONMAP");
            }

            if (transparent) SetTransparent(m);
            return m;
        }

        /// <summary>Web measureLampAnchors(parts): the head lamp above the windscreen and the two marker lamps
        /// on the model's real nose. Unity frame: forward = z, right = x.</summary>
        private static void MeasureLampAnchors(List<Vector3> p, GlbModel model)
        {
            const float headY = 4.05f, markerY = 2.35f, markerX = 1.05f;
            float maxZ = float.NegativeInfinity;
            for (int i = 0; i < p.Count; i++) if (p[i].z > maxZ) maxZ = p[i].z;
            float frontTop = float.NegativeInfinity, mR = float.NegativeInfinity, mL = float.NegativeInfinity;
            for (int i = 0; i < p.Count; i++)
            {
                Vector3 v = p[i];
                // top of the cab front (ignore the pantograph and roof equipment above 4.8 m)
                if (v.z > maxZ - 1.2f && Mathf.Abs(v.x) < 0.6f && v.y < 4.8f && v.y > frontTop) frontTop = v.y;
                if (Mathf.Abs(v.y - markerY) < 0.3f)
                {
                    if (Mathf.Abs(v.x - markerX) < 0.35f && v.z > mR) mR = v.z;
                    if (Mathf.Abs(v.x + markerX) < 0.35f && v.z > mL) mL = v.z;
                }
            }
            float hy = Mathf.Min(headY, frontTop - 0.2f);
            float hz = float.NegativeInfinity;
            for (int i = 0; i < p.Count; i++)
            {
                Vector3 v = p[i];
                if (Mathf.Abs(v.x) < 0.6f && Mathf.Abs(v.y - hy) < 0.3f && v.z > hz) hz = v.z;
            }
            if (float.IsInfinity(hz)) hz = maxZ;
            if (float.IsInfinity(mR)) mR = maxZ;
            if (float.IsInfinity(mL)) mL = maxZ;
            model.headAnchor = new Vector3(0f, hy, hz + 0.05f);
            model.markerRight = new Vector3(markerX, markerY, mR + 0.05f);
            model.markerLeft = new Vector3(-markerX, markerY, mL + 0.05f);
            model.hasAnchors = true;
        }

        // ---------------------------------------------------------------- vehicles

        /// <summary>A new vehicle GameObject under <paramref name="parent"/> in the Unity vehicle frame
        /// (VehicleContract.cs). Never returns null: a missing model falls back to the procedural body.</summary>
        public static VehicleVisual Create(in VehicleSpec spec, Transform parent)
        {
            var go = new GameObject(spec.kind == VehicleKind.Locomotive ? $"Loco_{spec.locoId}" : $"Vehicle_{spec.type}");
            go.transform.SetParent(parent, false);
            var v = go.AddComponent<VehicleVisual>();
            try
            {
                v.Init(in spec);
            }
            catch (Exception e)
            {
                Debug.LogError($"VehicleModels.Create({go.name}) failed: {e}");
                v.spec = spec;
            }
            return v;
        }

        internal static GameObject NewPart(string name, Transform parent, Mesh mesh, Material material, ShadowCastingMode shadows)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = material;
            mr.shadowCastingMode = shadows;
            mr.receiveShadows = true; // BharatRail/Vehicle + Livery take the sun's shadow (Medium/High)
            mr.lightProbeUsage = LightProbeUsage.Off;
            mr.reflectionProbeUsage = ReflectionProbeUsage.Off;
            mr.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
            return go;
        }

        /// <summary>One instance of a loaded model: a single renderer, one material per sub-mesh; casts no shadow
        /// (as on the web, a cheap stand-in casts it).</summary>
        public static GameObject Instantiate(GlbModel model, Transform parent, string name)
        {
            var go = NewPart(name, parent, model.mesh, null, ShadowCastingMode.Off);
            go.GetComponent<MeshRenderer>().sharedMaterials = model.materials;
            return go;
        }

        /// <summary>The detailed body of a vehicle, or null when it has none (then the procedural body is all there is).
        /// ownGear: the model brings its own bogies and wheels.</summary>
        internal static GameObject BuildNearBody(VehicleVisual v, Transform parent, out bool ownGear, out GlbModel model)
        {
            ownGear = false;
            model = null;
            VehicleSpec spec = v.spec;
            bool shadows = !spec.parked;
            switch (spec.kind)
            {
                case VehicleKind.Locomotive:
                {
                    var loco = ConfigLoader.LocoFor(spec.locoId);
                    if (loco == null || string.IsNullOrEmpty(loco.model)) return null;
                    model = Load("Locomotive", loco.model);
                    if (model == null) return null;
                    ownGear = loco.ownRunningGear;
                    var go = Instantiate(model, parent, "Body_" + model.file);
                    // models that bring their own wheels (VB): the treads on the rail, not the flanges
                    if (loco.treadDrop > 0f) go.transform.localPosition = new Vector3(0f, -loco.treadDrop, 0f);
                    // web locoShadowProxy: the player's GLB loco casts its shadow through a cheap silhouette
                    if (shadows && spec.isPlayer)
                    {
                        var sh = NewPart("Shadow", go.transform, RunningGear.LocomotiveShadow(), ProceduralMaterial, ShadowCastingMode.ShadowsOnly);
                        float len = spec.length > 0f ? spec.length : loco.length;
                        sh.transform.localScale = new Vector3(1f, 1f, len / (2f * RunningGear.LocoHalfLength));
                    }
                    return go;
                }
                case VehicleKind.Coach:
                {
                    if (!GlbCoaches) return null;
                    string key = RakeLayout.CoachVariantKey(spec.type, spec.livery, spec.van);
                    var cm = ConfigLoader.CoachModelFor(key);
                    if (cm == null || string.IsNullOrEmpty(cm.file)) return null;
                    model = Load("Stock", cm.file, true);
                    if (model == null) return null;
                    ownGear = true; // the model has its own bogies, wheelsets, buffers and couplers
                    // the Utkrisht SLR: the game's own body on the blue coach model's running gear; other vans are whole models
                    var go = cm.vanOuter != 0 && !cm.vanBody ? VanModels.CreateIcfBody(key, model, cm.treadDrop, parent) : Instantiate(model, parent, "Body_" + cm.id);
                    if (go == null) return null;
                    // the loader sits the lowest point (the wheel flanges) on the rail; the treads belong there
                    go.transform.localPosition = new Vector3(0f, -cm.treadDrop, 0f);
                    CoachLiveries.Apply(go, cm);
                    if (cm.vanBody) VanModels.AddLettering(key, go.transform, cm.treadDrop);
                    if (shadows)
                    {
                        // web shadowBox: an invisible coach-sized box casts the detailed body's shadow
                        Vector3 size = model.bounds.size;
                        float top = size.y - cm.treadDrop;
                        var box = RunningGear.BoxMesh("CoachShadow",
                            new Vector3(0f, (top + 0.95f) * 0.5f + cm.treadDrop, 0f),
                            new Vector3(Mathf.Min(size.x, 3.3f) * 0.97f, top - 1.0f, size.z - 1.2f));
                        v.Own(box);
                        NewPart("Shadow", go.transform, box, ProceduralMaterial, ShadowCastingMode.ShadowsOnly);
                    }
                    return go;
                }
                default:
                {
                    var ct = ConfigLoader.CoachTypeFor(spec.type);
                    if (ct == null || string.IsNullOrEmpty(ct.model)) return null;
                    model = Load("Stock", ct.model);
                    if (model == null) return null;
                    ownGear = true;
                    var go = Instantiate(model, parent, "Body_" + model.file);
                    // web: castShadow = type !== 'bcna' && type !== 'btpn' (here through the cheap stand-in)
                    if (shadows && spec.type != "bcna" && spec.type != "btpn")
                        NewPart("Shadow", go.transform, RunningGear.WagonProxy(spec.type, v.Length), ProceduralMaterial, ShadowCastingMode.ShadowsOnly);
                    return go;
                }
            }
        }

        /// <summary>The procedural body: the far level of detail and the fallback without a model.</summary>
        internal static GameObject BuildFarBody(VehicleVisual v, Transform parent)
        {
            VehicleSpec spec = v.spec;
            switch (spec.kind)
            {
                case VehicleKind.Locomotive:
                {
                    // the class livery (LOCOMOTIVES[id].livery; spec.livery is "wap7" for every loco, as on the web)
                    var loco = ConfigLoader.LocoFor(spec.locoId);
                    string livery = loco != null && !string.IsNullOrEmpty(loco.livery) ? loco.livery : "wap7";
                    // web: only the player's stand-in body casts a shadow
                    return NewPart("Body_procedural", parent, RunningGear.Locomotive(livery), ProceduralMaterial,
                        spec.isPlayer && !spec.parked ? ShadowCastingMode.On : ShadowCastingMode.Off);
                }
                case VehicleKind.Coach:
                {
                    var go = CoachBodies.CreateProcedural(spec.type, spec.livery, spec.van, parent);
                    if (go != null && spec.parked)
                        foreach (var r in go.GetComponentsInChildren<Renderer>(true)) r.shadowCastingMode = ShadowCastingMode.Off;
                    return go;
                }
                default:
                    return NewPart("Body_proxy", parent, RunningGear.WagonProxy(spec.type, v.Length), ProceduralMaterial,
                        !spec.parked && spec.type != "bcna" && spec.type != "btpn" ? ShadowCastingMode.On : ShadowCastingMode.Off);
            }
        }
    }
}
