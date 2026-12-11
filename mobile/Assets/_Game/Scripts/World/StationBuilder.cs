// StationBuilder — builds station platforms, canopies and name boards along the route.
// Port of the web "classic" station (web/src/game/world/stationBuild.js buildStation) in a cheap form.
//
// Web numbers used (all heights above the track ground = sample.y; see TrackBuilder):
//   platform top  = rail top + 0.76 m  = 0.66 + 0.76 = 1.42   (high-level platform, ~760 mm above rail)
//   platform edge = 1.78 m from the track centre (stationLayouts.js: lat [1.78, 7.78] for a halt)
//   platform width = 6 m (halt / haltSingle); 9 m for hubs (terminal layouts PF1 = [1.78, 10.78])
//   coping 0.5 m wide on both edges, yellow safety line 0.75 m in from each edge (0.16 m wide)
//   canopy: posts every 10 m, roof at platform top + 4.6 m; canopy length 70 m (halt) / 150 m (hub)
//   colours: body #b9b1a4, surface #d9d3c8, coping #e8e4da, line #f2c230, canopy #2f5d7c, roof #8d9894
//
// Everything is one merged mesh per station (world-space vertices built through RouteSpace, winding
// chosen from outward hints), 6 submeshes = 6 draw calls per station:
//   body, top+coping, yellow line, roof, posts/frames, name-board faces (textured).
// The station name is drawn by a tiny built-in 5x7 pixel font into a small Texture2D, so it needs no
// TextMeshPro essentials, no font asset and no extra shader: it works on any Android GPU.
// Stations further than maxDrawDistance from the camera are hidden (checked twice a second).

using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    [System.Serializable]
    public class StationConfig
    {
        public string name;
        public float s;             // route distance of station centre
        public float platformLength = 300f;
        public int platformSide = 1; // +1 = left of the direction of travel (web lat > 0), -1 = right
        public string style = "standard"; // standard, junction, terminus, halt, or a hub region style

        // Optional web numbers (0 = use the built-in defaults above):
        // the first platform's edges, signed lat from the running line as on the web
        // (route stations[].layout.platforms[0].lat = [edge, far side]; lat > 0 = left). Sets the side and width.
        public float platformInnerLat;
        public float platformOuterLat;
        public float canopyLength;        // web layout.canopy (canopy length = min(canopy, platform length - 60))
        public string code;               // station code (e.g. "NDLS"), for naming/debug
    }

    public class StationBuilder : MonoBehaviour
    {
        // ── web numbers ──
        public const float PlatformTop = TrackBuilder.RailTop + 0.76f;   // 1.42
        private const float InnerLat = 1.78f;
        private const float CanopyH = PlatformTop + 4.6f;
        private const float CopingW = 0.5f;
        private const float Skirt = -1.5f;     // platform walls extend below ground so slopes never show a gap

        [Header("Materials (shader is taken from platformMaterial; colours are the web colours)")]
        public Material platformMaterial;
        public Material edgeMaterial;       // unused: yellow line material is created from the web colour
        public Material roofMaterial;       // unused: see above

        [Header("Prefabs (unused: everything is generated into one mesh per station)")]
        public GameObject nameBoardPrefab;
        public GameObject shelterPrefab;
        public GameObject buildingPrefab;

        [Header("LOD")]
        public float maxDrawDistance = 1500f;

        // Runtime
        private Route route;
        private readonly List<StationObj> built = new();
        private readonly List<Object> owned = new();     // meshes, materials, textures to destroy
        private Material bodyMat, topMat, lineMat, roofMat, postMat;
        private float cullTimer;

        private struct StationObj
        {
            public GameObject go;
            public Bounds bounds;
        }

        public void Build(Route route, StationConfig[] stations)
        {
            this.route = route;
            Clear();
            if (route == null || stations == null) return;

            MakeSharedMaterials();
            foreach (var station in stations)
                if (station != null) BuildStation(station);
        }

        public void Clear()
        {
            foreach (var st in built)
                if (st.go != null) Destroy(st.go);
            built.Clear();
            foreach (var o in owned)
                if (o != null) Destroy(o);
            owned.Clear();
            bodyMat = topMat = lineMat = roofMat = postMat = null;
        }

        private void Update()
        {
            cullTimer -= Time.unscaledDeltaTime;
            if (cullTimer > 0f || built.Count == 0) return;
            cullTimer = 0.5f;
            var cam = Camera.main;
            if (cam == null) return;
            Vector3 p = cam.transform.position;
            float max2 = maxDrawDistance * maxDrawDistance;
            for (int i = 0; i < built.Count; i++)
            {
                var st = built[i];
                if (st.go == null) continue;
                bool visible = st.bounds.SqrDistance(p) < max2;
                if (st.go.activeSelf != visible) st.go.SetActive(visible);
            }
        }

        // ── materials ──

        private Material NewMat(string name, Color color)
        {
            Shader shader = platformMaterial != null ? platformMaterial.shader : null;
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Simple Lit");
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Lit");
            if (shader == null) shader = Shader.Find("Standard");
            var m = new Material(shader) { name = name, color = color };
            owned.Add(m);
            return m;
        }

        private void MakeSharedMaterials()
        {
            bodyMat = NewMat("PlatformBody", Hex(0xb9b1a4));
            topMat = NewMat("PlatformTop", Hex(0xdcd6ca));   // surface #d9d3c8 / coping #e8e4da, in between
            lineMat = NewMat("PlatformLine", Hex(0xf2c230));
            roofMat = NewMat("StationRoof", Hex(0x8d9894));
            postMat = NewMat("StationPosts", Hex(0x2f5d7c));
        }

        private static Color Hex(int rgb) =>
            new(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, 1f);

        // ── station ──

        private static bool IsBig(string style)
        {
            if (string.IsNullOrEmpty(style)) return false;
            return style != "standard" && style != "generic" && style != "halt";
        }

        private void BuildStation(StationConfig cfg)
        {
            float side = cfg.platformSide < 0 ? -1f : 1f;
            bool big = IsBig(cfg.style);
            float width = big ? 9f : 6f;
            float length = Mathf.Max(40f, cfg.platformLength);
            float s0 = Mathf.Max(0f, cfg.s - length * 0.5f);
            float s1 = Mathf.Min(route.length, cfg.s + length * 0.5f);

            float latA = side * InnerLat;
            float latB = side * (InnerLat + width);
            if (cfg.platformInnerLat != 0f && cfg.platformOuterLat != 0f
                && Mathf.Abs(cfg.platformOuterLat - cfg.platformInnerLat) > 0.5f)
            {
                // web layout numbers: edge and far side of platform 1, signed (lat > 0 = left)
                latA = cfg.platformInnerLat;
                latB = cfg.platformOuterLat;
                side = latA < 0f ? -1f : 1f;
            }
            float lo = Mathf.Min(latA, latB), hi = Mathf.Max(latA, latB);

            var mb = new StripMeshBuilder(6);
            const float step = 6f;

            // ── Platform body (submesh 0), top and coping (submesh 1), safety lines (submesh 2) ──
            ProceduralMeshFactory.AddSweep(mb, 0, route, s0, s1, step, new[] { new Vector2(hi, Skirt), new Vector2(hi, PlatformTop) });
            ProceduralMeshFactory.AddSweep(mb, 0, route, s0, s1, step, new[] { new Vector2(lo, PlatformTop), new Vector2(lo, Skirt) });
            ProceduralMeshFactory.AddCapRect(mb, 0, route, s0, lo, hi, Skirt, PlatformTop, false);
            ProceduralMeshFactory.AddCapRect(mb, 0, route, s1, lo, hi, Skirt, PlatformTop, true);
            ProceduralMeshFactory.AddSweep(mb, 1, route, s0, s1, step, new[] { new Vector2(hi, PlatformTop), new Vector2(lo, PlatformTop) });

            AddStrip(mb, 1, s0, s1, step, lo, lo + CopingW, PlatformTop, PlatformTop + 0.04f);   // coping
            AddStrip(mb, 1, s0, s1, step, hi - CopingW, hi, PlatformTop, PlatformTop + 0.04f);
            AddStrip(mb, 2, s0, s1, step, lo + 0.75f - 0.08f, lo + 0.75f + 0.08f, PlatformTop, PlatformTop + 0.03f);  // yellow lines
            AddStrip(mb, 2, s0, s1, step, hi - 0.75f - 0.08f, hi - 0.75f + 0.08f, PlatformTop, PlatformTop + 0.03f);

            // ── Canopy (submesh 3 roof, 4 posts) ──
            float canopyLen = Mathf.Min(cfg.canopyLength > 0f ? cfg.canopyLength : (big ? 150f : 70f), length - 60f);
            if (canopyLen >= 20f)
            {
                float c0 = cfg.s - canopyLen * 0.5f, c1 = cfg.s + canopyLen * 0.5f;
                float r0 = Mathf.Max(0f, c0 - 2f), r1 = Mathf.Min(route.length, c1 + 2f);
                float ra = lo + 0.3f, rb = hi - 0.3f;
                ProceduralMeshFactory.AddSweep(mb, 3, route, r0, r1, step, new[]
                {
                    new Vector2(rb, CanopyH), new Vector2(rb, CanopyH + 0.18f), new Vector2(ra, CanopyH + 0.18f),
                    new Vector2(ra, CanopyH), new Vector2(rb, CanopyH),
                });
                ProceduralMeshFactory.AddCapRect(mb, 3, route, r0, ra, rb, CanopyH, CanopyH + 0.18f, false);
                ProceduralMeshFactory.AddCapRect(mb, 3, route, r1, ra, rb, CanopyH, CanopyH + 0.18f, true);

                float zm = (lo + hi) * 0.5f;
                for (float s = c0; s <= c1 + 0.01f; s += 10f)
                {
                    AddSBox(mb, 4, s, zm - 0.15f, zm + 0.15f, PlatformTop, CanopyH, 0.15f);             // post
                    AddSBox(mb, 4, s, ra + 0.7f, rb - 0.7f, CanopyH - 0.6f, CanopyH, 0.08f);            // cross beam
                }
            }

            // ── Name boards (submesh 5 faces, 4 posts): two, outside the canopy, facing the track ──
            string title = string.IsNullOrEmpty(cfg.name) ? "STATION" : cfg.name;
            var tex = MakeNameTexture(title, out int tw, out int th);
            float pxW = Mathf.Min(0.07f, 6f / tw);
            float pxH = pxW * 1.3f;
            float bw = tw * pxW, bh = th * pxH;
            float boardLat = latA + side * 1.2f;   // 1.2 m in from the platform edge (default: side * (1.78 + 1.2))
            float boardBottom = PlatformTop + 1.9f;
            float boardOff = Mathf.Min(length * 0.3f, length * 0.5f - bw);
            AddBoard(mb, Mathf.Clamp(cfg.s - boardOff, s0, s1), boardLat, boardBottom, bw, bh, side);
            AddBoard(mb, Mathf.Clamp(cfg.s + boardOff, s0, s1), boardLat, boardBottom, bw, bh, side);

            var boardMat = NewMat("StationBoard", Color.white);
            boardMat.mainTexture = tex;

            var mesh = mb.ToMesh($"Station_{title}");
            owned.Add(mesh);
            owned.Add(tex);

            var root = new GameObject($"Station_{title}");
            root.transform.SetParent(transform, false);
            root.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = root.AddComponent<MeshRenderer>();
            mr.sharedMaterials = new[] { bodyMat, topMat, lineMat, roofMat, postMat, boardMat };
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;

            built.Add(new StationObj { go = root, bounds = mesh.bounds });
        }

        /// <summary>Raised strip from lateral x0 to x1 (x1 > x0) between heights h0 and h1 along the route.</summary>
        private void AddStrip(StripMeshBuilder mb, int sub, float s0, float s1, float step,
            float x0, float x1, float h0, float h1)
        {
            // counter-clockwise in (lat, height): up the + side, across the top, down the - side
            ProceduralMeshFactory.AddSweep(mb, sub, route, s0, s1, step, new[]
            {
                new Vector2(x1, h0), new Vector2(x1, h1), new Vector2(x0, h1), new Vector2(x0, h0),
            });
        }

        /// <summary>Axis-aligned (to the track) box at route distance s: lateral lat0..lat1, heights h0..h1, +-halfLen along the track.</summary>
        private void AddSBox(StripMeshBuilder mb, int sub, float s, float lat0, float lat1,
            float h0, float h1, float halfLen)
        {
            SampleResult r = route.Sample(s);
            Vector3 centre = RouteSpace.At(r, (lat0 + lat1) * 0.5f, (h0 + h1) * 0.5f);
            mb.Box(sub, centre, RouteSpace.Left(r), Vector3.up, RouteSpace.Forward(r),
                Mathf.Abs(lat1 - lat0) * 0.5f, Mathf.Abs(h1 - h0) * 0.5f, halfLen, true);
        }

        private void AddBoard(StripMeshBuilder mb, float s, float lat, float bottom, float bw, float bh, float side)
        {
            SampleResult r = route.Sample(s);
            Vector3 left = RouteSpace.Left(r);
            Vector3 fwd = RouteSpace.Forward(r);
            Vector3 centre = RouteSpace.At(r, lat, bottom + bh * 0.5f);

            // face looks across the track (platform on the left => faces to the right)
            Vector3 faceNormal = -side * left;
            Vector3 viewDir = -faceNormal;                           // direction the reader looks
            Vector3 right = Vector3.Cross(Vector3.up, viewDir).normalized;   // reader's right (Unity: right = up x forward)
            Vector3 hw = right * (bw * 0.5f), hh = Vector3.up * (bh * 0.5f);

            // front (read from the track)
            mb.QuadPointsUv(5, centre - hw - hh, centre + hw - hh, centre + hw + hh, centre - hw + hh,
                new Vector2(0, 0), new Vector2(1, 0), new Vector2(1, 1), new Vector2(0, 1), faceNormal);
            // back (read from the platform): mirrored corners so the text reads correctly there too
            mb.QuadPointsUv(5, centre + hw - hh, centre - hw - hh, centre - hw + hh, centre + hw + hh,
                new Vector2(0, 0), new Vector2(1, 0), new Vector2(1, 1), new Vector2(0, 1), -faceNormal);

            // two thin posts, platform floor up to the board
            float off = bw * 0.5f - 0.15f;
            foreach (float sign in new[] { -1f, 1f })
            {
                Vector3 pc = RouteSpace.At(r, lat, (PlatformTop + bottom + bh * 0.5f) * 0.5f) + fwd * (sign * off);
                mb.Box(4, pc, left, Vector3.up, fwd, 0.05f, (bottom + bh * 0.5f - PlatformTop) * 0.5f, 0.05f, true);
            }
        }

        // ── pixel-font station name texture ──

        private static Dictionary<char, string[]> glyphs;

        // 5 wide x 7 tall; first token is the character, then 7 rows ('#' = ink)
        private static readonly string[] GlyphDefs =
        {
            "A .###. #...# #...# ##### #...# #...# #...#",
            "B ####. #...# #...# ####. #...# #...# ####.",
            "C .###. #...# #.... #.... #.... #...# .###.",
            "D ####. #...# #...# #...# #...# #...# ####.",
            "E ##### #.... #.... ####. #.... #.... #####",
            "F ##### #.... #.... ####. #.... #.... #....",
            "G .###. #...# #.... #.### #...# #...# .###.",
            "H #...# #...# #...# ##### #...# #...# #...#",
            "I .###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.",
            "J ..### ...#. ...#. ...#. ...#. #..#. .##..",
            "K #...# #..#. #.#.. ##... #.#.. #..#. #...#",
            "L #.... #.... #.... #.... #.... #.... #####",
            "M #...# ##.## #.#.# #.#.# #...# #...# #...#",
            "N #...# ##..# #.#.# #..## #...# #...# #...#",
            "O .###. #...# #...# #...# #...# #...# .###.",
            "P ####. #...# #...# ####. #.... #.... #....",
            "Q .###. #...# #...# #...# #.#.# #..#. .##.#",
            "R ####. #...# #...# ####. #.#.. #..#. #...#",
            "S .#### #.... #.... .###. ....# ....# ####.",
            "T ##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..",
            "U #...# #...# #...# #...# #...# #...# .###.",
            "V #...# #...# #...# #...# #...# .#.#. ..#..",
            "W #...# #...# #...# #.#.# #.#.# ##.## #...#",
            "X #...# #...# .#.#. ..#.. .#.#. #...# #...#",
            "Y #...# #...# .#.#. ..#.. ..#.. ..#.. ..#..",
            "Z ##### ....# ...#. ..#.. .#... #.... #####",
            "0 .###. #...# #..## #.#.# ##..# #...# .###.",
            "1 ..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.",
            "2 .###. #...# ....# ...#. ..#.. .#... #####",
            "3 ##### ...#. ..#.. ...#. ....# #...# .###.",
            "4 ...#. ..##. .#.#. #..#. ##### ...#. ...#.",
            "5 ##### #.... ####. ....# ....# #...# .###.",
            "6 ..##. .#... #.... ####. #...# #...# .###.",
            "7 ##### ....# ...#. ..#.. .#... .#... .#...",
            "8 .###. #...# #...# .###. #...# #...# .###.",
            "9 .###. #...# #...# .#### ....# ...#. .##..",
            "- ..... ..... ..... ##### ..... ..... .....",
            ". ..... ..... ..... ..... ..... .##.. .##..",
            "' ..#.. ..#.. ..... ..... ..... ..... .....",
            "& .##.. #..#. .##.. .#.#. #..## #..#. .##.#",
        };

        private static void EnsureGlyphs()
        {
            if (glyphs != null) return;
            glyphs = new Dictionary<char, string[]>();
            foreach (var def in GlyphDefs)
            {
                var tok = def.Split(' ');
                var rows = new string[7];
                for (int i = 0; i < 7; i++) rows[i] = tok[i + 1];
                glyphs[tok[0][0]] = rows;
            }
        }

        /// <summary>Yellow board with black pixel-font text (Indian Railways station-board look).</summary>
        private static Texture2D MakeNameTexture(string title, out int w, out int h)
        {
            EnsureGlyphs();
            string text = title.ToUpperInvariant().Trim();
            if (text.Length > 26) text = text.Substring(0, 26);
            const int pad = 5;
            w = pad * 2 + text.Length * 6 - 1;
            h = 13;

            var yellow = new Color32(242, 194, 48, 255);
            var black = new Color32(20, 20, 20, 255);
            var px = new Color32[w * h];
            for (int i = 0; i < px.Length; i++) px[i] = yellow;
            for (int x = 0; x < w; x++) { px[x] = black; px[(h - 1) * w + x] = black; }
            for (int y = 0; y < h; y++) { px[y * w] = black; px[y * w + (w - 1)] = black; }

            for (int c = 0; c < text.Length; c++)
            {
                if (!glyphs.TryGetValue(text[c], out var rows)) continue;   // space / unknown = blank
                int x0 = pad + c * 6;
                for (int r = 0; r < 7; r++)
                {
                    int y = 9 - r;   // row 0 of the glyph is the top; texture row 0 is the bottom
                    for (int col = 0; col < 5; col++)
                        if (rows[r][col] == '#') px[y * w + x0 + col] = black;
                }
            }

            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false)
            {
                name = "StationBoardText",
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp,
            };
            tex.SetPixels32(px);
            tex.Apply(false, true);
            return tex;
        }
    }
}
