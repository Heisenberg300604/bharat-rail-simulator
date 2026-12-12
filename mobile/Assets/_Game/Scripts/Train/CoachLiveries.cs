// CoachLiveries — repaint a GLB coach body's own colours (web world/models/coachLiveries.js:
// recolour by position with a livery, colour swaps; Tejas/Duronto sample liveryArt.js artwork).
// Owned by the coach-bodies agent; keep this signature (VehicleModels calls it).
//
// HOW. The owner's coach models (icf-blue.glb, lhb-red.glb) colour every part from a tiny palette texture
// (128 x 4 / 256 x 4, nearest filtering); glTFast imports it uncompressed as the material's
// `baseColorTexture` (base colour factor 1, no vertex colours). The web matches palette colours in the
// fragment shader; here the match is done ONCE on the CPU, on a copy of the palette per variant:
//   swap      the texel is overwritten with the new colour;
//   recolour  the texel is flagged (alpha 0) and shader BharatRail/Livery paints it from the position on
//             the coach in the web vehicle frame (bands, hills, lace, or the Tejas/Duronto artwork).
// A swap-only variant (lhb-blue) keeps glTFast's own material and shader, with the repainted palette: it
// costs exactly what the unpainted coach costs. A livery variant gets BharatRail/Livery materials.
// Transparent materials (glass) and materials without a palette are left alone, as on the web.
// Materials are shared: one per variant and source material (and, for a livery, per distinct mesh
// placement in the vehicle: object space -> vehicle frame is a material constant, so there are no
// per-renderer property blocks and the SRP batcher still applies). Draw calls and triangles are unchanged.
// Extra memory per variant: one palette copy (4 KB); Tejas/Duronto: the 2048 x 256 artwork (2.67 MB).

using System;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;

namespace BharatRailSim.Train
{
    public static class CoachLiveries
    {
        private const string BaseTex = "baseColorTexture";
        private const string BaseTexSt = "baseColorTexture_ST";
        private const string BaseFactor = "baseColorFactor";
        private const string MrTex = "metallicRoughnessTexture";
        private const string MetallicFactor = "metallicFactor";
        private const string RoughnessFactor = "roughnessFactor";
        private const string EmissiveTex = "emissiveTexture";
        private const string EmissiveFactor = "emissiveFactor";
        private const string LampScale = "_LampScale";
        private const string LivToVehicle = "_LivToVehicle";

        private static readonly Dictionary<string, Material> materials = new Dictionary<string, Material>();
        private static readonly Dictionary<string, Texture2D> palettes = new Dictionary<string, Texture2D>();
        /// <summary>Materials whose emissive is the saloon lighting (emissive strength > 1): they follow the lamps.</summary>
        private static readonly List<KeyValuePair<Material, Color>> lampMaterials = new List<KeyValuePair<Material, Color>>();
        private static readonly HashSet<string> failed = new HashSet<string>();
        private static Shader shader;
        private static float lampLevel = 1f;

        /// <summary>Apply <paramref name="model"/>'s livery/recolour/swap to the renderers under
        /// <paramref name="glbBody"/> (an instance of its GLB). No-op when the model keeps its own colours.
        /// The livery is painted by position in the vehicle frame, taken to be the frame glbBody sits in
        /// (its parent's): call this once glbBody has its final local position/rotation/scale, or use the
        /// overload that names the vehicle transform.</summary>
        public static void Apply(GameObject glbBody, CoachModelJson model) => Apply(glbBody, model, null);

        /// <summary>As above, with the vehicle's root transform (Unity vehicle frame, VehicleContract.cs)
        /// given explicitly; glbBody must already be placed under it.</summary>
        public static void Apply(GameObject glbBody, CoachModelJson model, Transform vehicleFrame)
        {
            if (glbBody == null || model == null) return;
            string livery = string.IsNullOrEmpty(model.livery) ? null : model.livery;
            bool recolour = livery != null && model.recolour != null && model.recolour.Length > 0;
            bool swap = model.swap != null && model.swap.Length > 0;
            if (!recolour && !swap) return;
            if (recolour && Keyword(livery) == null)
            {
                Debug.LogWarning("[CoachLiveries] unknown coach livery " + livery);
                recolour = false;
                if (!swap) return;
            }

            Transform body = glbBody.transform;
            Matrix4x4 toFrame = vehicleFrame != null
                ? vehicleFrame.worldToLocalMatrix
                : Matrix4x4.TRS(body.localPosition, body.localRotation, body.localScale) * body.worldToLocalMatrix;

            foreach (var r in glbBody.GetComponentsInChildren<Renderer>(true))
            {
                Material[] shared = r.sharedMaterials;
                bool changed = false;
                Matrix4x4 m = toFrame * r.transform.localToWorldMatrix;
                for (int i = 0; i < shared.Length; i++)
                {
                    Material repl = Repainted(shared[i], model, recolour ? livery : null, m);
                    if (repl == null || repl == shared[i]) continue;
                    shared[i] = repl;
                    changed = true;
                }
                if (changed) r.sharedMaterials = shared;
            }
        }

        /// <summary>The lamps level (web env.lamps, 0 day .. 1 night): the saloon lights of repainted coaches
        /// come on with it, like the web's `emissiveIntensity = lampIntensity × env.lamps`. Called by
        /// CoachBodies.SetLampLevel; only touches materials when the value changes.</summary>
        public static void SetLampLevel(float lamps)
        {
            if (lamps == lampLevel) return;
            lampLevel = lamps;
            foreach (var kv in lampMaterials) SetLamp(kv.Key, kv.Value);
        }

        /// <summary>Destroy every cached material and palette copy.</summary>
        public static void ReleaseAll()
        {
            foreach (var m in materials.Values) if (m != null) UnityEngine.Object.Destroy(m);
            foreach (var t in palettes.Values) if (t != null) UnityEngine.Object.Destroy(t);
            materials.Clear(); palettes.Clear(); lampMaterials.Clear(); failed.Clear(); serials.Clear();
        }

        // ------------------------------------------------------------------ materials

        /// <summary>A stable number per source object for the cache keys.</summary>
        private static readonly Dictionary<UnityEngine.Object, int> serials = new Dictionary<UnityEngine.Object, int>();
        private static int Serial(UnityEngine.Object o)
        {
            if (!serials.TryGetValue(o, out int n)) { n = serials.Count + 1; serials[o] = n; }
            return n;
        }

        private static string Keyword(string livery)
        {
            switch (livery)
            {
                case "icfUtkrisht": return "_LIV_UTKRISHT";
                case "humsafar": return "_LIV_HUMSAFAR";
                case "tejas":
                case "duronto": return "_LIV_ART";
                default: return null;
            }
        }

        private static void SetLamp(Material m, Color baseEmissive)
        {
            if (m == null) return;
            if (m.HasProperty(LampScale)) m.SetFloat(LampScale, lampLevel);
            else m.SetColor(EmissiveFactor, baseEmissive * lampLevel);
        }

        private static Material Repainted(Material src, CoachModelJson model, string livery, Matrix4x4 toVehicle)
        {
            // every opaque palette part; everything else keeps the model's own material (web Train.jsx)
            if (src == null || src.renderQueue > 2450) return null;
            // The merged GLB bodies use BharatRail/Vehicle materials (VehicleModels.Convert): the palette texture and
            // the glTF factors are read from the glTFast material each one was converted from.
            Material gl = VehicleModels.SourceOf(src) ?? src;
            bool converted = gl != src;
            if (!gl.HasProperty(BaseTex)) return null;
            var palette = gl.GetTexture(BaseTex) as Texture2D;
            if (palette == null) return null;

            string baseKey = model.id + "|" + Serial(src);
            string key = livery == null ? baseKey : baseKey + "|" + MatrixKey(toVehicle);
            if (materials.TryGetValue(key, out var done) && done != null) return done;

            Texture2D painted = Palette(model, livery != null, palette);
            if (painted == null) return null;

            Material m;
            // converted materials carry the strength-scaled emission: always-on, or the saloon lights (with the lamps)
            Color emissive = converted
                ? (src.HasProperty("_EmissionLamp") && src.GetColor("_EmissionLamp").maxColorComponent > 0f
                    ? src.GetColor("_EmissionLamp") : (src.HasProperty("_EmissionColor") ? src.GetColor("_EmissionColor") : Color.black))
                : (gl.HasProperty(EmissiveFactor) ? gl.GetColor(EmissiveFactor) : Color.black);
            if (livery == null)
            {
                m = new Material(src) { name = src.name + ":swap" };
                m.SetTexture(converted ? "_BaseMap" : BaseTex, painted);
            }
            else
            {
                if (shader == null) shader = Resources.Load<Shader>("BharatRailLivery");
                if (shader == null) shader = Shader.Find("BharatRail/Livery");
                if (shader == null)
                {
                    if (failed.Add("shader")) Debug.LogWarning("[CoachLiveries] shader BharatRail/Livery not found; coaches keep their own colours");
                    return null;
                }
                m = new Material(shader) { name = src.name + ":" + livery };
                m.SetTexture(BaseTex, painted);
                m.SetVector(BaseTexSt, gl.HasProperty(BaseTexSt) ? gl.GetVector(BaseTexSt) : new Vector4(1, 1, 0, 0));
                m.SetColor(BaseFactor, gl.HasProperty(BaseFactor) ? gl.GetColor(BaseFactor) : Color.white);
                if (gl.HasProperty(MrTex) && gl.GetTexture(MrTex) != null) m.SetTexture(MrTex, gl.GetTexture(MrTex));
                m.SetFloat(MetallicFactor, gl.HasProperty(MetallicFactor) ? gl.GetFloat(MetallicFactor) : 1f);
                m.SetFloat(RoughnessFactor, gl.HasProperty(RoughnessFactor) ? gl.GetFloat(RoughnessFactor) : 1f);
                if (gl.HasProperty(EmissiveTex) && gl.GetTexture(EmissiveTex) != null) m.SetTexture(EmissiveTex, gl.GetTexture(EmissiveTex));
                m.SetColor(EmissiveFactor, emissive);
                m.SetFloat(LampScale, 1f);
                m.SetMatrix(LivToVehicle, toVehicle);
                m.EnableKeyword(Keyword(livery));
                if (LiveryArt.Has(livery))
                {
                    // artwork is painted on first use, i.e. only once a coach in this livery is built
                    m.SetTexture("_LivArt", LiveryArt.Get(livery));
                    m.SetColor("_LivRoof", Hex(livery == "tejas" ? 0xc9ccce : 0xb8bbbd)); // Tejas: silver roof; Duronto: grey roof
                    m.SetColor("_LivEnd", Hex(0x9a9ea2));
                }
            }
            // saloon lights (emissive strength > 1) come on with the lamps at dusk, like the procedural windows
            if (emissive.maxColorComponent > 1.001f)
            {
                lampMaterials.Add(new KeyValuePair<Material, Color>(m, emissive));
                SetLamp(m, emissive);
            }
            materials[key] = m;
            return m;
        }

        private static Color Hex(int rgb) => new Color(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, 1f);

        private static string MatrixKey(Matrix4x4 m)
        {
            var sb = new System.Text.StringBuilder(96);
            for (int i = 0; i < 12; i++) // the bottom row of a TRS is constant
                sb.Append(Mathf.RoundToInt(m[i / 4, i % 4] * 2000f)).Append(',');
            return sb.ToString();
        }

        // ------------------------------------------------------------------ the palette

        /// <summary>Does a palette texel (sRGB bytes) equal a model colour "#rrggbb"? The web compares within
        /// 0.0018 in linear light, i.e. the exact 8-bit colour; ±2 here absorbs a read-back rounding.</summary>
        public static bool Near(Color32 c, int rgb) =>
            Math.Abs(c.r - ((rgb >> 16) & 255)) <= 2 && Math.Abs(c.g - ((rgb >> 8) & 255)) <= 2 && Math.Abs(c.b - (rgb & 255)) <= 2;

        public static int ParseHex(string hex)
        {
            if (string.IsNullOrEmpty(hex)) return -1;
            try { return Convert.ToInt32(hex.TrimStart('#'), 16); }
            catch (Exception) { return -1; }
        }

        /// <summary>The model's palette with this variant's repaint (pure: no Unity objects). Web order:
        /// a recolour match wins over a swap. Recoloured texels get alpha 0, everything else alpha 255.</summary>
        public static Color32[] RepaintPalette(Color32[] source, CoachModelJson model, bool recolour)
        {
            var px = new Color32[source.Length];
            int nr = recolour && model.recolour != null ? model.recolour.Length : 0;
            int ns = model.swap != null ? model.swap.Length : 0;
            var rec = new int[nr];
            for (int i = 0; i < nr; i++) rec[i] = ParseHex(model.recolour[i]);
            var from = new int[ns];
            var to = new int[ns];
            for (int i = 0; i < ns; i++) { from[i] = ParseHex(model.swap[i].from); to[i] = ParseHex(model.swap[i].to); }
            for (int p = 0; p < source.Length; p++)
            {
                Color32 c = source[p];
                c.a = 255;
                bool hit = false;
                for (int i = 0; i < nr && !hit; i++)
                    if (rec[i] >= 0 && Near(c, rec[i])) { c.a = 0; hit = true; }
                for (int i = 0; i < ns && !hit; i++)
                    if (from[i] >= 0 && to[i] >= 0 && Near(c, from[i]))
                    {
                        c = new Color32((byte)((to[i] >> 16) & 255), (byte)((to[i] >> 8) & 255), (byte)(to[i] & 255), 255);
                        hit = true;
                    }
                px[p] = c;
            }
            return px;
        }

        private static Texture2D Palette(CoachModelJson model, bool recolour, Texture2D source)
        {
            string key = model.id + "|" + Serial(source) + (recolour ? "|r" : "|s");
            if (palettes.TryGetValue(key, out var t) && t != null) return t;
            if (failed.Contains(key)) return null;
            Color32[] px;
            try { px = ReadPixels(source); }
            catch (Exception e)
            {
                failed.Add(key);
                Debug.LogWarning("[CoachLiveries] could not read the palette of " + model.file + " (" + e.Message + "); " + model.id + " keeps the model's own colours");
                return null;
            }
            t = new Texture2D(source.width, source.height, TextureFormat.RGBA32, false)
            {
                name = source.name + ":" + model.id,
                filterMode = FilterMode.Point,   // the models' sampler is nearest: one texel = one colour
                wrapMode = source.wrapMode,
                anisoLevel = 0,
            };
            t.SetPixels32(RepaintPalette(px, model, recolour));
            t.Apply(false, true);
            palettes[key] = t;
            return t;
        }

        /// <summary>The texture's pixels; imported GLB textures are not readable, so they are copied through
        /// a render texture (needs a GPU: not available with -nographics).</summary>
        private static Color32[] ReadPixels(Texture2D tex)
        {
            if (tex.isReadable) return tex.GetPixels32();
            bool linear = QualitySettings.activeColorSpace == ColorSpace.Linear;
            var rt = RenderTexture.GetTemporary(tex.width, tex.height, 0, RenderTextureFormat.ARGB32,
                linear ? RenderTextureReadWrite.sRGB : RenderTextureReadWrite.Linear);
            var prev = RenderTexture.active;
            var prevFilter = tex.filterMode;
            Texture2D copy = null;
            try
            {
                tex.filterMode = FilterMode.Point;
                Graphics.Blit(tex, rt);
                RenderTexture.active = rt;
                copy = new Texture2D(tex.width, tex.height, TextureFormat.RGBA32, false);
                copy.ReadPixels(new Rect(0, 0, tex.width, tex.height), 0, 0, false);
                Color32[] px = copy.GetPixels32();
                bool any = false;
                for (int i = 0; i < px.Length && !any; i++) any = px[i].r != 0 || px[i].g != 0 || px[i].b != 0;
                if (!any) throw new Exception("read back all black");
                return px;
            }
            finally
            {
                tex.filterMode = prevFilter;
                RenderTexture.active = prev;
                RenderTexture.ReleaseTemporary(rt);
                if (copy != null) UnityEngine.Object.Destroy(copy);
            }
        }
    }
}
