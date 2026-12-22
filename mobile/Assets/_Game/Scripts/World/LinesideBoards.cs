// LinesideBoards — Rich scenery's lineside boards (web components/Environment/LinesideBoards.jsx, T3 and A2):
//  • kilometre posts and gradient posts on the cess, painted black on white (IRPWM 2020, para 643). Km count
//    from the start of the route (game assumption: the routes carry no real chainage).
//  • OHE mast number plates "km/serial" on both masts of a pair (IRPWM 2020, para 643; the style is a game
//    assumption).
//  • neutral-section boards for each direction, on the driver's left (rules and sources: World/NeutralSection.cs;
//    the yellow look is a game assumption).
// One merged mesh and one atlas for the whole route: 1 draw call, about 3-4k triangles.
//
// Differences from the web: digits are drawn once and copied (fast on Android, where each drawn text crosses JNI);
// no plate where an extra line's turnout moves the mast out (the web leaves that plate in the air).
// The drawing is a part of StationSigns, which owns the canvas and the text engines.

using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    /// <summary>Where the boards stand (web planBoards).</summary>
    public sealed class LinesideBoardPlan
    {
        public struct Km { public double s; public string label; }
        public struct Grad { public double s, before, after; }
        public struct Mast { public float s; public string label; public bool up, down; }

        public readonly List<Km> km = new();
        public readonly List<Grad> grad = new();
        public readonly List<Mast> masts = new();
        public readonly List<NeutralBoard> neutral = new();

        public static LinesideBoardPlan For(Route geo, RunGeometry run, RouteJson r, List<TrackLine> lines, IReadOnlyList<TrackLine> extra)
        {
            var p = new LinesideBoardPlan();
            double len = geo.length;
            bool Clear(double s, float m) => !TrackLayout.TunnelAt(r, (float)s, m) && !TrackLayout.BridgeAt(r, (float)s, m);
            for (int s = 1000; s < len - 20; s += 1000)
                if (Clear(s, 5)) p.km.Add(new Km { s = s, label = (s / 1000).ToString(CultureInfo.InvariantCulture) });
            bool NearKm(double s) { foreach (var k in p.km) if (Math.Abs(k.s - s) < 12) return true; return false; }

            var pts = new List<ProfilePointJson>(r.profile ?? Array.Empty<ProfilePointJson>());
            pts.Sort((a, b) => a.s.CompareTo(b.s));
            double G(ProfilePointJson a, ProfilePointJson b) =>
                (b.z - a.z) / Math.Max(1e-6, b.s - a.s);
            for (int i = 1; i < pts.Count - 1; i++)
            {
                double before = G(pts[i - 1], pts[i]), after = G(pts[i], pts[i + 1]);
                if (Math.Abs(before - after) < 1e-5) continue;
                double s = pts[i].s;
                if (NearKm(s)) s += 12; // not on top of a km post
                if (s > 10 && s < len - 10 && Clear(s, 5)) p.grad.Add(new Grad { s = s, before = before, after = after });
            }

            var zones = TrackLayout.StationZones(r, lines);
            for (float s = 20f; s < geo.length; s += TrackLayout.OheSpacing)
            {
                if (TrackLayout.TunnelAt(r, s, 6f)) continue;
                bool yard = false;
                foreach (var z in zones) yard |= s >= z.from && s <= z.to;
                if (yard) continue;
                int k = Mathf.FloorToInt(s / 1000f);
                int serial = Mathf.FloorToInt((s - k * 1000f) / TrackLayout.OheSpacing) + 1;
                p.masts.Add(new Mast { s = s, label = k + "/" + serial, up = !MovedOut(extra, s, 0), down = r.@double && !MovedOut(extra, s, -5.3f) });
            }

            double? at = NeutralSection.Pick(run, r);
            if (at.HasValue)
                foreach (var b0 in NeutralSection.Boards(at.Value))
                {
                    var b = b0;
                    if (NearKm(b.s)) b.s += 12 * b.dir;
                    p.neutral.Add(b);
                }
            return p;
        }

        private static bool MovedOut(IReadOnlyList<TrackLine> extra, float s, float track)
        {
            if (extra == null) return false;
            foreach (var l in extra)
            {
                if (Mathf.Abs((float)l.baseLat - track) > 0.01f || s <= l.from || s >= l.to) continue;
                float sep = Mathf.Abs(l.OffsetAt(s) - track);
                if (sep >= 1.5f && sep < 6f) return true;
            }
            return false;
        }
    }

    public sealed class LinesideBoards : MonoBehaviour
    {
        private const float PostLat = 3.95f; // on the cess, just outside the OHE masts (3.6 m)
        private GameObject go;
        private readonly List<UnityEngine.Object> owned = new();

        public void Build(Route geo, RunGeometry run, RouteJson r, List<TrackLine> lines, IReadOnlyList<TrackLine> extra)
        {
            Clear();
            var plan = LinesideBoardPlan.For(geo, run, r, lines, extra);
            var art = StationSigns.BuildLinesideAtlas(plan, QualityTier.Current == Tier.High ? 1f : 0.75f);
            owned.Add(art.tex);
            var mat = LinesideModel.NewTrackMaterial("LinesideBoards", art.tex);
            if (mat == null) return;
            owned.Add(mat);
            var mb = new TrackMeshBuilder(1);

            for (int i = 0; i < plan.km.Count; i++) Post(mb, At(geo, plan.km[i].s, PostLat), 0.55f, 0.42f, 1.25f, art.plain, art.km[i], art.km[i]);
            for (int i = 0; i < plan.grad.Count; i++) Post(mb, At(geo, plan.grad[i].s, PostLat), 0.85f, 0.42f, 1.25f, art.plain, art.grad[i * 2], art.grad[i * 2 + 1]);
            float downLat = r.@double ? TrackLayout.MastDown - 0.35f : -PostLat;
            foreach (var b in plan.neutral)
            {
                Vector4 cell = art.neutral[b.kind];
                Post(mb, At(geo, b.s, b.dir > 0 ? PostLat : downLat), 0.9f, 0.45f, 2.1f, art.plain, b.dir > 0 ? cell : art.plain, b.dir > 0 ? art.plain : cell);
            }
            for (int i = 0; i < plan.masts.Count; i++)
            {
                if (plan.masts[i].up) Plate(mb, At(geo, plan.masts[i].s, TrackLayout.MastUp), 1f, art.mast[i]);
                if (plan.masts[i].down) Plate(mb, At(geo, plan.masts[i].s, TrackLayout.MastDown), -1f, art.mast[i]);
            }

            Mesh mesh = mb.ToMesh("LinesideBoards", true);
            owned.Add(mesh);
            go = new GameObject("LinesideBoards");
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = mat;
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            Debug.Log($"[boards] {plan.km.Count} km posts, {plan.grad.Count} gradient posts, {plan.masts.Count} mast numbers, " +
                      $"neutral section {(plan.neutral.Count > 0 ? "at " + ((plan.neutral[2].s + plan.neutral[7].s) / 2).ToString("0", CultureInfo.InvariantCulture) : "none")}, {mb.VertexCount} vertices");
        }

        public void Clear()
        {
            if (go != null) Destroy(go);
            go = null;
            foreach (var o in owned) if (o != null) Destroy(o);
            owned.Clear();
        }

        private void OnDestroy() => Clear();

        /// <summary>Web frameAt: ax = forward along the track, ay = up, az = to the right; origin on the formation.</summary>
        private static TrackFrame At(Route geo, double s, float lat)
        {
            RouteSampleData p = Sample(geo, s);
            return new TrackFrame
            {
                o = new Vector3(p.x + p.lx * lat, p.y, -(p.z + p.lz * lat)),
                ax = new Vector3(Mathf.Cos(p.heading), 0f, -Mathf.Sin(p.heading)),
                ay = Vector3.up,
                az = new Vector3(-p.lx, 0f, p.lz),
            };
        }

        private struct RouteSampleData { public float x, y, z, heading, lx, lz; }
        private static RouteSampleData Sample(Route geo, double s)
        {
            var q = geo.Sample((float)s);
            return new RouteSampleData { x = q.x, y = q.y, z = q.z, heading = q.heading, lx = Mathf.Sin(q.heading), lz = -Mathf.Cos(q.heading) };
        }

        private static Vector2 U(Vector4 r, bool right, bool top) => new(right ? r.z : r.x, top ? r.w : r.y);

        /// <summary>A post with a slab board, a face for each direction of travel (web boardPost).</summary>
        private static void Post(TrackMeshBuilder mb, in TrackFrame f, float w, float h, float top, Vector4 plain, Vector4 up, Vector4 down)
        {
            var body = new Vector2((plain.x + plain.z) / 2f, (plain.y + plain.w) / 2f);
            float y0 = top - h, b = w / 2f - 0.03f;
            const float e = 0.055f;
            mb.BoxExt(0, f, -0.07f, 0.07f, 0f, y0, -0.07f, 0.07f, body);
            mb.BoxExt(0, f, -0.05f, 0.05f, y0, top, -w / 2f, w / 2f, body);
            mb.Quad(0, f.P(-e, y0, -b), f.P(-e, y0, b), f.P(-e, top - 0.03f, b), f.P(-e, top - 0.03f, -b), -f.ax,
                U(up, false, false), U(up, true, false), U(up, true, true), U(up, false, true));
            mb.Quad(0, f.P(e, y0, b), f.P(e, y0, -b), f.P(e, top - 0.03f, -b), f.P(e, top - 0.03f, b), f.ax,
                U(down, false, false), U(down, true, false), U(down, true, true), U(down, false, true));
        }

        /// <summary>Mast number plate on the track side of its mast; toTrack +1 = the track is on the right of it.</summary>
        private static void Plate(TrackMeshBuilder mb, in TrackFrame f, float toTrack, Vector4 r)
        {
            const float w = 0.17f, y0 = 2.45f, y1 = 2.62f;
            float b = toTrack * 0.165f, a = toTrack * w;
            mb.Quad(0, f.P(-a, y0, b), f.P(a, y0, b), f.P(a, y1, b), f.P(-a, y1, b), f.az * toTrack,
                U(r, false, false), U(r, true, false), U(r, true, true), U(r, false, true));
        }
    }

    public static partial class StationSigns
    {
        public sealed class LinesideArt
        {
            public Texture2D tex;
            public Vector4 plain;                 // u0, v0, u1, v1
            public Vector4[] km, grad, mast;      // grad: two per post (up, down direction)
            public readonly Dictionary<string, Vector4> neutral = new();
        }

        /// <summary>Digits drawn once by the text engine, then copied.</summary>
        private sealed class DigitSet
        {
            private readonly Canvas[] glyph = new Canvas[13];
            private readonly float[] advance = new float[13];
            private const string Set = "0123456789/L";
            private readonly int cw, ch;

            public DigitSet(float px)
            {
                cw = Mathf.CeilToInt(px * 1.2f); ch = Mathf.CeilToInt(px * 1.4f);
                for (int i = 0; i < Set.Length; i++)
                {
                    glyph[i] = new Canvas(cw, ch, 1f);
                    string s = Set[i].ToString();
                    FitText(glyph[i], s, null, px, cw / 2f, ch / 2f, 9999f, Hex(0xffffff));
                    try { advance[i] = Engine().Measure(s, null, px); } catch (Exception) { advance[i] = px * 0.56f; }
                }
            }

            /// <summary>Centred at (cx, cy), web pixels.</summary>
            public void Draw(Canvas c, string text, float cx, float cy, Color32 col)
            {
                float total = 0f;
                foreach (char t in text) total += advance[Set.IndexOf(t)];
                float x = cx * c.k - total / 2f;
                foreach (char t in text)
                {
                    int i = Set.IndexOf(t);
                    int ox = Mathf.RoundToInt(x + advance[i] / 2f - cw / 2f), oy = Mathf.RoundToInt(cy * c.k - ch / 2f);
                    var g = glyph[i];
                    for (int y = 0; y < ch; y++)
                        for (int q = 0; q < cw; q++)
                        {
                            byte a = g.px[y * cw + q].a;
                            if (a > 0) c.Blend(ox + q, oy + y, col, a / 255f);
                        }
                    x += advance[i];
                }
            }
        }

        private static readonly (string kind, string hi, string[] en)[] NeutralText =
        {
            ("warn500", "न्यूट्रल सेक्शन", new[] { "NEUTRAL SECTION", "500 m" }),
            ("warn250", "न्यूट्रल सेक्शन", new[] { "NEUTRAL SECTION", "250 m" }),
            ("open", "डीजे खोलें", new[] { "OPEN DJ" }),
            ("close", "डीजे बंद करें", new[] { "CLOSE DJ" }),
            ("closeEmu", "डीजे बंद करें", new[] { "CLOSE DJ", "EMU" }),
        };

        private static string GradeText(double g) =>
            Math.Abs(g) < 1.0 / 5000 ? "L" : "1/" + TrackLayout.JsRound(1 / Math.Abs(g)).ToString(CultureInfo.InvariantCulture);

        /// <summary>Web LinesideBoards buildAtlas: 128x64 cells (km, gradient, neutral section), then 64x32 mast plates.</summary>
        public static LinesideArt BuildLinesideAtlas(LinesideBoardPlan plan, float k)
        {
            const int W = 1024, BW = 128, BH = 64, SW = 64, SH = 32;
            int nBig = 1 + plan.km.Count + plan.grad.Count * 2 + NeutralText.Length;
            int bigH = (nBig + 7) / 8 * BH;
            int H = bigH + (Math.Max(1, plan.masts.Count) + 15) / 16 * SH;
            H = (H + 15) / 16 * 16;
            var c = new Canvas(W, H, k);
            Color32 black = Hex(0x111111), edge = Hex(0x1a1a1a);
            c.FillRect(0, 0, W, H, Hex(0xf1efe8));
            Vector4 Uv(float x, float y, float w, float h) => new((x + 1) / W, 1f - (y + h - 1) / H, (x + w - 1) / W, 1f - (y + 1) / H);
            int bi = 0;
            Vector4 Cell(out float x, out float y)
            {
                x = bi % 8 * BW; y = bi / 8 * BH; bi++;
                return Uv(x, y, BW, BH);
            }
            var art = new LinesideArt { km = new Vector4[plan.km.Count], grad = new Vector4[plan.grad.Count * 2], mast = new Vector4[plan.masts.Count] };
            art.plain = Cell(out _, out _);

            var big = new DigitSet(44 * k);
            for (int i = 0; i < plan.km.Count; i++)
            {
                art.km[i] = Cell(out float x, out float y);
                c.StrokeRect(x + 3, y + 3, BW - 6, BH - 6, 3, edge);
                big.Draw(c, plan.km[i].label, x + 64, y + 34, black);
            }

            var mid = new DigitSet(17 * k);
            for (int i = 0; i < plan.grad.Count; i++)
                for (int d = 0; d < 2; d++)
                {
                    // seen by a train of each direction: the arm on the right is the track ahead
                    double before = d == 0 ? plan.grad[i].before : -plan.grad[i].after, after = d == 0 ? plan.grad[i].after : -plan.grad[i].before;
                    art.grad[i * 2 + d] = Cell(out float x, out float y);
                    c.StrokeRect(x + 3, y + 3, BW - 6, BH - 6, 3, edge);
                    c.Line(x + 64, y + 10, x + 64, y + 56, 4, black);
                    float Tilt(double g) => Math.Abs(g) < 1.0 / 5000 ? 0 : Math.Sign(g) * 9;
                    c.Line(x + 64, y + 22, x + 12, y + 22 - Tilt(-before), 4, black);
                    c.Line(x + 64, y + 22, x + 116, y + 22 - Tilt(after), 4, black);
                    mid.Draw(c, GradeText(before), x + 34, y + 44, black);
                    mid.Draw(c, GradeText(after), x + 94, y + 44, black);
                }

            foreach (var (kind, hi, en) in NeutralText)
            {
                art.neutral[kind] = Cell(out float x, out float y);
                c.FillRect(x + 1, y + 1, BW - 2, BH - 2, Hex(0xf2c230));
                c.StrokeRect(x + 3, y + 3, BW - 6, BH - 6, 3, edge);
                bool two = en.Length == 1;
                FitText(c, hi, "deva", two ? 19 : 15, x + 64, y + (two ? 20 : 14), BW - 16, black, 1, 8);
                for (int i = 0; i < en.Length; i++)
                    FitText(c, en[i], null, two ? 22 : i == 1 ? 18 : 14, x + 64, y + (two ? 44 : 32 + i * 18), BW - 16, black, 1, 8);
            }

            DigitSet s20 = new(20 * k), s17 = mid;
            for (int i = 0; i < plan.masts.Count; i++)
            {
                float x = i % 16 * SW, y = bigH + i / 16 * SH;
                c.FillRect(x + 1, y + 1, SW - 2, SH - 2, Hex(0xf7f6f0));
                (plan.masts[i].label.Length > 5 ? s17 : s20).Draw(c, plan.masts[i].label, x + 32, y + 17, black);
                art.mast[i] = Uv(x, y, SW, SH);
            }
            art.tex = c.ToTexture("LinesideBoards", false, true);
            return art;
        }
    }
}
