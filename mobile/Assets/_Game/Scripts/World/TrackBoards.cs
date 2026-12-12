// TrackBoards — lineside boards. Ports of web components/Environment/SpeedBoards.jsx and IncidentBoards.jsx;
// where each board stands is TrackLayout.SpeedBoards / TrackLayout.IncidentBoards (golden-tested).
//  • Speed boards (GR 15.09; IRFCA signalling FAQ): a yellow triangle with the speed in km/h 30 m before a
//    lower speed restriction, a yellow disc with "T" where normal speed resumes.
//  • This run's caution order (GR 15.09(1)(d)): the arrow-shaped yellow caution indicator on a post banded
//    black and white, the speed indicator, and the T/P and T/G termination discs.
// All stand 4.6 m left of the line on a 2.6 m post and face the approaching train.
//
// Draw calls: 1 for all speed boards of the route, 1 for the caution-order boards (0 when there is none).
// Each set is one mesh with one small atlas texture (faces + post colours).
//
// Differences from the web, on purpose:
//  • The web cuts the board shape out of a square with alphaTest. Here the mesh itself has the shape
//    (triangle, disc, arrow, rectangle), so no alpha-test shader variant is needed; both sides are drawn, the
//    back mirrored, as the web's double-sided plane.
//  • Lettering: the web draws "bold Helvetica/Arial" with the browser's fonts. Here digits and the letters
//    A P T G / are drawn by a small built-in bold stroke font at the same size and position (no font file,
//    no OS font needed, identical on every phone). The shapes are close to, not the same as, Helvetica.
//  • Atlas cells are 128 px (web: 256 px per board): a 1.1 m board never fills more on a phone screen.

using System;
using System.Collections.Generic;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public class TrackBoards : MonoBehaviour
    {
        private const int Cell = 128;            // atlas cell size in pixels
        private const float PlaneSize = 1.1f;    // web PlaneGeometry(1.1, 1.1)
        private const float PostRadius = 0.05f;  // web CylinderGeometry(0.05, 0.05, BOARD_Y, 6)

        private Route route;
        private GameObject speedGo, incidentGo;
        private readonly List<UnityEngine.Object> speedOwned = new();
        private readonly List<UnityEngine.Object> incidentOwned = new();

        /// <summary>Build the route's speed boards. Caution-order boards: call SetIncidentBoards after each run setup.</summary>
        public void Build(Route route, RouteJson r)
        {
            this.route = route;
            Clear(ref speedGo, speedOwned);
            Clear(ref incidentGo, incidentOwned);
            if (route == null || r == null) return;
            speedGo = BuildSet("SpeedBoards", TrackLayout.SpeedBoards(route, r), 0f, speedOwned);
        }

        /// <summary>
        /// This run's caution-order boards (GameState.incidents.boards, planned by Simulation/Incidents.cs).
        /// Call after Build and again whenever a new run plans its incidents (web: incidentsVersion); null or
        /// an empty list removes them.
        /// </summary>
        public void SetIncidentBoards(IList<TsrBoard> boards)
        {
            Clear(ref incidentGo, incidentOwned);
            if (route == null || boards == null || boards.Count == 0) return;
            // web IncidentBoards.jsx: the face hangs 0.06 m in front of the post
            incidentGo = BuildSet("IncidentBoards", TrackLayout.IncidentBoards(route, boards), 0.06f, incidentOwned);
        }

        public void Clear()
        {
            Clear(ref speedGo, speedOwned);
            Clear(ref incidentGo, incidentOwned);
        }

        private void OnDestroy() => Clear();

        private static void Clear(ref GameObject go, List<UnityEngine.Object> owned)
        {
            if (go != null) Destroy(go);
            go = null;
            foreach (var o in owned)
                if (o != null) Destroy(o);
            owned.Clear();
        }

        private GameObject BuildSet(string name, List<BoardPlace> boards, float faceZ, List<UnityEngine.Object> owned)
        {
            if (boards.Count == 0) return null;

            // one atlas cell per distinct face; cell 0 = post colours (left half grey, right half banded)
            var keys = new List<string> { "post" };
            foreach (var b in boards)
            {
                string key = b.kind + ":" + b.label;
                if (!keys.Contains(key)) keys.Add(key);
            }
            const int cols = 4;
            int rows = (keys.Count + cols - 1) / cols;
            int w = cols * Cell, h = Mathf.NextPowerOfTwo(rows * Cell);
            var atlas = new Color32[w * h];
            Color32 yellow = TrackMaterials.Hex("#f2c230");
            for (int i = 0; i < atlas.Length; i++) atlas[i] = yellow;
            var painter = new BoardPainter(Cell);
            for (int i = 0; i < keys.Count; i++)
            {
                if (i == 0) TrackSignArt.DrawPostCell(painter);
                else
                {
                    int sep = keys[i].IndexOf(':');
                    TrackSignArt.DrawBoard(painter, keys[i].Substring(0, sep), keys[i].Substring(sep + 1));
                }
                painter.CopyTo(atlas, w, (i % cols) * Cell, (i / cols) * Cell);
            }
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, true)
            {
                name = name + "Atlas", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Trilinear, anisoLevel = 4,
            };
            tex.SetPixels32(atlas);
            tex.Apply(true, true);
            owned.Add(tex);
            var mat = TrackMaterials.NewLit(name, tex, Color.white);
            owned.Add(mat);

            var mb = new TrackMeshBuilder(1);
            foreach (var b in boards)
            {
                TrackFrame f = TrackFrame.FromWeb(b.x, b.y, b.z, b.yaw);
                int cell = keys.IndexOf(b.kind + ":" + b.label);
                // post: 6-sided, 2.6 m; caution indicators stand on a post banded black and white
                AddPost(mb, f, b.kind == "caution", w, h);
                AddFace(mb, f, b.kind, faceZ, (cell % cols) * Cell, (cell / cols) * Cell, w, h);
            }
            Mesh mesh = mb.ToMesh(name);
            owned.Add(mesh);
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return go;
        }

        private static void AddPost(TrackMeshBuilder mb, in TrackFrame f, bool banded, int w, int h)
        {
            // cell 0: x 8..56 solid grey, x 72..120 the 8 bands (top band light), rows 0..127 from the top
            float u = (banded ? 96f : 32f) / w;
            float vTop = 1f / h, vBot = (Cell - 1f) / h;   // atlas rows are stored top row first, see BoardPainter.CopyTo
            if (!banded) vTop = vBot = (Cell / 2f) / h;
            const int segs = 6;
            for (int i = 0; i < segs; i++)
            {
                float a0 = i * 2f * Mathf.PI / segs, a1 = (i + 1) * 2f * Mathf.PI / segs;
                float x0 = Mathf.Cos(a0) * PostRadius, z0 = Mathf.Sin(a0) * PostRadius;
                float x1 = Mathf.Cos(a1) * PostRadius, z1 = Mathf.Sin(a1) * PostRadius;
                mb.Quad(0, f.P(x0, 0f, z0), f.P(x1, 0f, z1), f.P(x1, TrackLayout.BoardY, z1), f.P(x0, TrackLayout.BoardY, z0),
                    f.D(x0 + x1, 0f, z0 + z1),
                    new Vector2(u, 1f - vBot), new Vector2(u, 1f - vBot), new Vector2(u, 1f - vTop), new Vector2(u, 1f - vTop));
                mb.Tri(0, f.P(0f, TrackLayout.BoardY, 0f), f.P(x0, TrackLayout.BoardY, z0), f.P(x1, TrackLayout.BoardY, z1), f.ay,
                    new Vector2(u, 1f - vTop), new Vector2(u, 1f - vTop), new Vector2(u, 1f - vTop));
            }
        }

        /// <summary>The board face as a cut-out polygon in the web canvas's 256 px space, on both sides.</summary>
        private static void AddFace(TrackMeshBuilder mb, in TrackFrame f, string kind, float faceZ, int cellX, int cellY, int w, int h)
        {
            Vector2[] poly = TrackSignArt.Outline(kind);
            int[] tris = TrackSignArt.Triangles(kind, poly.Length);
            Vector3 front = f.az;
            for (int t = 0; t < tris.Length; t += 3)
            {
                Vector3 p0 = default, p1 = default, p2 = default;
                Vector2 u0 = default, u1 = default, u2 = default;
                for (int k = 0; k < 3; k++)
                {
                    Vector2 px = poly[tris[t + k]];
                    // web PlaneGeometry(1.1, 1.1) with the canvas on it: canvas x -> local +x, canvas y (down) -> local -y
                    Vector3 p = f.P((px.x / 256f - 0.5f) * PlaneSize, TrackLayout.BoardY + (0.5f - px.y / 256f) * PlaneSize, faceZ);
                    var uv = new Vector2((cellX + px.x * Cell / 256f) / w, 1f - (cellY + px.y * Cell / 256f) / h);
                    if (k == 0) { p0 = p; u0 = uv; } else if (k == 1) { p1 = p; u1 = uv; } else { p2 = p; u2 = uv; }
                }
                mb.Tri(0, p0, p1, p2, front, u0, u1, u2);
                mb.Tri(0, p0, p1, p2, -front, u0, u1, u2);
            }
        }
    }

    /// <summary>What is painted on boards and marker plates (web canvas drawings), and the boards' outlines.</summary>
    public static class TrackSignArt
    {
        private static readonly Color32 Yellow = TrackMaterials.Hex("#f2c230");
        private static readonly Color32 Black = TrackMaterials.Hex("#111111");

        /// <summary>
        /// web boardTexture(kind, label) (SpeedBoards.jsx: "speed", "end") and drawBoard(kind, label)
        /// (IncidentBoards.jsx: "caution", "tsrSpeed", "termination"), in the web's 256 px coordinates.
        /// The area outside the shape is filled with the board's own colour (the mesh is the cut-out).
        /// </summary>
        public static void DrawBoard(BoardPainter g, string kind, string label)
        {
            switch (kind)
            {
                case "speed":
                    g.Clear(Yellow);
                    g.StrokePolygon(SpeedTriangle, 12f, Black);
                    g.Text(label, 128f, 160f, label.Length > 2 ? 64f : 84f, Black);
                    break;
                case "end":
                    g.Clear(Yellow);
                    g.StrokeCircle(128f, 128f, 112f, 12f, Black);
                    g.Text(label, 128f, 136f, 130f, Black);
                    break;
                case "caution":
                    // arrow pointing right — towards our track, which is to the board's right as the driver sees it
                    g.Clear(Yellow);
                    g.StrokePolygon(CautionArrow, 10f, Black);
                    g.FillRect(30f, 112f, 150f, 32f, Black);
                    break;
                case "tsrSpeed":
                    g.Clear(TrackMaterials.Hex("#f7f7f2"));
                    for (int i = 0; i < 4; i++)
                    {
                        g.FillRect(30f + i * 49f, 10f, 25f, 36f, Black);
                        g.FillRect(30f + i * 49f + 24f, 210f, 25f, 36f, Black);
                    }
                    g.StrokePolygon(TsrRect, 10f, Black);
                    g.Text(label, 128f, 132f, 104f, Black);
                    break;
                default: // "termination": T/P, T/G
                    g.Clear(Yellow);
                    g.StrokeCircle(128f, 128f, 112f, 10f, Black);
                    g.Text(label, 128f, 134f, 84f, Black);
                    break;
            }
        }

        /// <summary>Post colours: left half plain #2f3336 (web postMat), right half web bandedPostTexture (8 bands, top one light).</summary>
        public static void DrawPostCell(BoardPainter g)
        {
            g.Clear(TrackMaterials.ColorOf(TrackColor.BoardPost));
            Color32 light = TrackMaterials.Hex("#f4f4f0");
            for (int i = 0; i < 8; i++)
                g.FillRect(128f, i * 32f, 128f, 32f, i % 2 == 1 ? Black : light);
        }

        /// <summary>web makePlateTexture('A' | 'P', 128 x 128, bold 96 px): both letters side by side, 256 x 128.</summary>
        public static Texture2D MakePlateAtlas()
        {
            const int size = 128;
            var atlas = new Color32[size * 2 * size];
            var g = new BoardPainter(size, 128f);   // the plate canvas is 128 px wide: draw in its own coordinates
            for (int i = 0; i < 2; i++)
            {
                g.Clear(TrackMaterials.Hex("#f2f2ee"));
                g.StrokePolygon(new[] { new Vector2(6f, 6f), new Vector2(122f, 6f), new Vector2(122f, 122f), new Vector2(6f, 122f) }, 12f, Black);
                g.Text(i == 0 ? "A" : "P", 64f, 70f, 96f, Black);
                g.CopyTo(atlas, size * 2, i * size, 0);
            }
            var tex = new Texture2D(size * 2, size, TextureFormat.RGBA32, true)
            {
                name = "SignalPlates", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Trilinear,
            };
            tex.SetPixels32(atlas);
            tex.Apply(true, true);
            return tex;
        }

        private static readonly Vector2[] SpeedTriangle = { new(128f, 18f), new(242f, 230f), new(14f, 230f) };
        private static readonly Vector2[] CautionArrow =
        {
            new(14f, 70f), new(170f, 70f), new(170f, 26f), new(244f, 128f), new(170f, 230f), new(170f, 186f), new(14f, 186f),
        };
        private static readonly Vector2[] TsrRect = { new(30f, 10f), new(226f, 10f), new(226f, 246f), new(30f, 246f) };

        /// <summary>
        /// The board's outer edge in canvas pixels: the drawn path grown by half its outline width (mitred
        /// corners, as the canvas strokes them), clockwise on the canvas.
        /// </summary>
        public static Vector2[] Outline(string kind)
        {
            switch (kind)
            {
                case "speed": return Grow(SpeedTriangle, 6f);
                case "caution": return Grow(CautionArrow, 5f);
                case "tsrSpeed": return Grow(TsrRect, 5f);
                default:
                {
                    float r = 112f + (kind == "end" ? 6f : 5f);
                    var pts = new Vector2[24];
                    for (int i = 0; i < pts.Length; i++)
                    {
                        float a = i * 2f * Mathf.PI / pts.Length;
                        pts[i] = new Vector2(128f + r * Mathf.Cos(a), 128f + r * Mathf.Sin(a));
                    }
                    return pts;
                }
            }
        }

        /// <summary>Triangle indices into Outline(kind).</summary>
        public static int[] Triangles(string kind, int count)
        {
            if (kind == "caution") return new[] { 0, 1, 5, 0, 5, 6, 2, 3, 4 };   // shaft + arrow head
            var t = new int[(count - 2) * 3];                                     // convex: a fan
            for (int i = 0; i < count - 2; i++) { t[i * 3] = 0; t[i * 3 + 1] = i + 1; t[i * 3 + 2] = i + 2; }
            return t;
        }

        /// <summary>Offset a polygon (clockwise on a y-down canvas) outwards by d with mitred corners; clamped to the canvas.</summary>
        private static Vector2[] Grow(Vector2[] p, float d)
        {
            int n = p.Length;
            var o = new Vector2[n];
            for (int i = 0; i < n; i++)
            {
                Vector2 e0 = (p[i] - p[(i + n - 1) % n]).normalized;
                Vector2 e1 = (p[(i + 1) % n] - p[i]).normalized;
                // outward normal of an edge direction (dx, dy) for a clockwise (y-down) polygon: (dy, -dx)
                var n0 = new Vector2(e0.y, -e0.x);
                var n1 = new Vector2(e1.y, -e1.x);
                Vector2 m = (n0 + n1) / (1f + Vector2.Dot(n0, n1));
                Vector2 q = p[i] + m * d;
                o[i] = new Vector2(Mathf.Clamp(q.x, 0f, 256f), Mathf.Clamp(q.y, 0f, 256f));
            }
            return o;
        }
    }

    /// <summary>
    /// A tiny software canvas for board faces: fills, outlines and bold lettering with soft (anti-aliased)
    /// edges. Coordinates are the web canvas's pixels (y down), scaled to the cell size.
    /// </summary>
    public sealed class BoardPainter
    {
        private readonly int size;
        private readonly float k;           // canvas px -> cell px
        private readonly Color32[] px;

        public BoardPainter(int cellSize, float canvasSize = 256f)
        {
            size = cellSize;
            k = cellSize / canvasSize;
            px = new Color32[cellSize * cellSize];
        }

        public void Clear(Color32 c)
        {
            for (int i = 0; i < px.Length; i++) px[i] = c;
        }

        /// <summary>Copy into an atlas whose row 0 is the BOTTOM row of the texture (Texture2D), at cell (x, y from the top).</summary>
        public void CopyTo(Color32[] atlas, int atlasWidth, int cellX, int cellYFromTop)
        {
            int atlasHeight = atlas.Length / atlasWidth;
            for (int y = 0; y < size; y++)
            {
                int row = atlasHeight - 1 - (cellYFromTop + y);
                Array.Copy(px, y * size, atlas, row * atlasWidth + cellX, size);
            }
        }

        private void Blend(int x, int y, Color32 c, float a)
        {
            if (a <= 0f || x < 0 || y < 0 || x >= size || y >= size) return;
            if (a > 1f) a = 1f;
            Color32 d = px[y * size + x];
            px[y * size + x] = new Color32(
                (byte)(d.r + (c.r - d.r) * a + 0.5f), (byte)(d.g + (c.g - d.g) * a + 0.5f), (byte)(d.b + (c.b - d.b) * a + 0.5f), 255);
        }

        public void FillRect(float x, float y, float w, float h, Color32 c)
        {
            float x0 = x * k, y0 = y * k, x1 = (x + w) * k, y1 = (y + h) * k;
            for (int py = Mathf.FloorToInt(y0); py < Mathf.CeilToInt(y1); py++)
                for (int qx = Mathf.FloorToInt(x0); qx < Mathf.CeilToInt(x1); qx++)
                {
                    float cx = Mathf.Min(qx + 1f, x1) - Mathf.Max(qx, x0);
                    float cy = Mathf.Min(py + 1f, y1) - Mathf.Max(py, y0);
                    Blend(qx, py, c, cx * cy);
                }
        }

        /// <summary>A thick line from a to b (round ends), width in canvas px.</summary>
        public void Line(Vector2 a, Vector2 b, float width, Color32 c)
        {
            a *= k; b *= k;
            float hw = width * k / 2f;
            int x0 = Mathf.FloorToInt(Mathf.Min(a.x, b.x) - hw - 1f), x1 = Mathf.CeilToInt(Mathf.Max(a.x, b.x) + hw + 1f);
            int y0 = Mathf.FloorToInt(Mathf.Min(a.y, b.y) - hw - 1f), y1 = Mathf.CeilToInt(Mathf.Max(a.y, b.y) + hw + 1f);
            Vector2 ab = b - a;
            float len2 = Mathf.Max(1e-6f, ab.sqrMagnitude);
            for (int py = Mathf.Max(0, y0); py <= Mathf.Min(size - 1, y1); py++)
                for (int qx = Mathf.Max(0, x0); qx <= Mathf.Min(size - 1, x1); qx++)
                {
                    var p = new Vector2(qx + 0.5f, py + 0.5f);
                    float t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / len2);
                    float dist = (p - (a + ab * t)).magnitude;
                    Blend(qx, py, c, hw + 0.5f - dist);
                }
        }

        public void Polyline(IList<Vector2> pts, bool closed, float width, Color32 c)
        {
            for (int i = 0; i + 1 < pts.Count; i++) Line(pts[i], pts[i + 1], width, c);
            if (closed && pts.Count > 2) Line(pts[pts.Count - 1], pts[0], width, c);
        }

        public void StrokePolygon(IList<Vector2> pts, float width, Color32 c) => Polyline(pts, true, width, c);

        public void StrokeCircle(float cx, float cy, float r, float width, Color32 c)
        {
            float hw = width * k / 2f, rr = r * k;
            var o = new Vector2(cx * k, cy * k);
            for (int py = 0; py < size; py++)
                for (int qx = 0; qx < size; qx++)
                {
                    float dist = Mathf.Abs((new Vector2(qx + 0.5f, py + 0.5f) - o).magnitude - rr);
                    Blend(qx, py, c, hw + 0.5f - dist);
                }
        }

        // ── lettering: bold stroke glyphs. Each glyph is a set of polylines in a unit box (x 0..1 across the
        //    letter's ink, y 0 = baseline .. 1 = cap height), drawn with a pen 0.15 em wide. Metrics follow
        //    Helvetica Bold: cap height 0.72 em, advance widths below, "middle" baseline 0.28 em above the
        //    alphabetic baseline (so capitals sit about 0.08 em above the given centre, as on the web canvas).
        private const float CapHeight = 0.72f, Pen = 0.15f, Bearing = 0.06f, MiddleToBaseline = 0.28f;

        private static float Advance(char ch)
        {
            switch (ch)
            {
                case 'T': return 0.611f;
                case 'A': return 0.722f;
                case 'P': return 0.667f;
                case 'G': return 0.778f;
                case '/': return 0.42f;   // wider than Helvetica's 0.278 so the bold stroke has room to slant
                case '1': return 0.556f;
                default: return 0.556f;
            }
        }

        private static readonly Dictionary<char, Vector2[][]> Glyphs = MakeGlyphs();

        private static Vector2[] Arc(float cx, float cy, float rx, float ry, float fromDeg, float toDeg, int n = 14)
        {
            var p = new Vector2[n + 1];
            for (int i = 0; i <= n; i++)
            {
                float a = Mathf.Deg2Rad * (fromDeg + (toDeg - fromDeg) * i / n);
                p[i] = new Vector2(cx + rx * Mathf.Cos(a), cy + ry * Mathf.Sin(a));
            }
            return p;
        }

        private static Vector2[] Join(params Vector2[][] parts)
        {
            var l = new List<Vector2>();
            foreach (var p in parts) l.AddRange(p);
            return l.ToArray();
        }

        private static Vector2[] L(params float[] xy)
        {
            var p = new Vector2[xy.Length / 2];
            for (int i = 0; i < p.Length; i++) p[i] = new Vector2(xy[i * 2], xy[i * 2 + 1]);
            return p;
        }

        private static Dictionary<char, Vector2[][]> MakeGlyphs() => new()
        {
            ['0'] = new[] { Arc(0.5f, 0.5f, 0.5f, 0.5f, 0f, 360f, 24) },
            ['1'] = new[] { L(0.15f, 0.72f, 0.62f, 1f, 0.62f, 0f) },
            ['2'] = new[] { Join(Arc(0.5f, 0.72f, 0.5f, 0.28f, 170f, -35f), L(0f, 0f, 1f, 0f)) },
            ['3'] = new[] { Arc(0.47f, 0.75f, 0.47f, 0.25f, 160f, -90f), Arc(0.47f, 0.25f, 0.53f, 0.25f, 90f, -160f) },
            ['4'] = new[] { L(0.74f, 0f, 0.74f, 1f, 0f, 0.3f, 1f, 0.3f) },
            ['5'] = new[] { Join(L(0.92f, 1f, 0.14f, 1f, 0.05f, 0.52f), Arc(0.47f, 0.32f, 0.53f, 0.32f, 140f, -150f)) },
            ['6'] = new[] { Arc(0.5f, 0.31f, 0.5f, 0.31f, 0f, 360f, 20), L(0f, 0.31f, 0.03f, 0.62f, 0.2f, 0.88f, 0.5f, 1f, 0.86f, 0.9f) },
            ['7'] = new[] { L(0f, 1f, 1f, 1f, 0.36f, 0f) },
            ['8'] = new[] { Arc(0.5f, 0.75f, 0.43f, 0.25f, 0f, 360f, 20), Arc(0.5f, 0.26f, 0.5f, 0.26f, 0f, 360f, 20) },
            ['9'] = new[] { Arc(0.5f, 0.69f, 0.5f, 0.31f, 0f, 360f, 20), L(1f, 0.69f, 0.97f, 0.38f, 0.8f, 0.12f, 0.5f, 0f, 0.14f, 0.1f) },
            ['T'] = new[] { L(0f, 1f, 1f, 1f), L(0.5f, 1f, 0.5f, 0f) },
            ['A'] = new[] { L(0f, 0f, 0.5f, 1f, 1f, 0f), L(0.17f, 0.32f, 0.83f, 0.32f) },
            ['P'] = new[] { Join(L(0f, 0f, 0f, 1f, 0.55f, 1f), Arc(0.55f, 0.72f, 0.45f, 0.28f, 90f, -90f), L(0f, 0.44f)) },
            ['G'] = new[] { Join(Arc(0.5f, 0.5f, 0.5f, 0.5f, 45f, 350f, 22), L(1f, 0.47f, 0.55f, 0.47f)) },
            ['/'] = new[] { L(0f, -0.08f, 1f, 1.08f) },
        };

        /// <summary>web g.fillText(text, cx, cy) with textAlign center, textBaseline middle, "bold {fontPx}px Helvetica".</summary>
        public void Text(string text, float cx, float cy, float fontPx, Color32 c)
        {
            if (string.IsNullOrEmpty(text)) return;
            float total = 0f;
            foreach (char ch in text) total += Advance(ch) * fontPx;
            float x = cx - total / 2f;
            float baseline = cy + MiddleToBaseline * fontPx;
            float pen = Pen * fontPx;
            var pts = new List<Vector2>();
            foreach (char ch in text)
            {
                float adv = Advance(ch) * fontPx;
                if (Glyphs.TryGetValue(ch, out var strokes))
                {
                    // ink box, inset by half the pen so the strokes' outer edges touch it
                    float ix = x + Bearing * fontPx + pen / 2f;
                    float iw = adv - 2f * Bearing * fontPx - pen;
                    float iy = baseline - pen / 2f;
                    float ih = CapHeight * fontPx - pen;
                    foreach (var stroke in strokes)
                    {
                        pts.Clear();
                        foreach (var p in stroke) pts.Add(new Vector2(ix + p.x * iw, iy - p.y * ih));
                        Polyline(pts, false, pen, c);
                    }
                }
                x += adv;
            }
        }
    }
}
