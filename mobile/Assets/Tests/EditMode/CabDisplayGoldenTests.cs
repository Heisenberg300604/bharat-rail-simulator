// CabDisplayGoldenTests - the loco cab's instruments (Train/CabDisplays.cs, Train/CabInterior.cs) against
// the web (TestData/cab.json, written by web/scripts/golden/cab.mjs from the real cabDisplays.js: every
// expected value is computed by the web code, never typed).
//   - the canvas layout: size, pixels per metre, the ten regions, the Panel A switches, the EMERGENCY STOP
//   - dduLines(): the DDU's five lines, exact text, for 355 inputs (rounding halves, toFixed ties, padding,
//     signs, the message priority, a seeded random spread)
//   - the redraw path (CabDduText buffers) gives the same text as DduLines
// Plus checks that need no web data: the cab meshes are wound for Unity and the panel faces look at the
// driver's eye; a redraw changes only what the values change.

using System;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Train;

namespace BharatRailSim.Tests
{
    [Serializable] public class CabRegion { public string name; public int[] rect; }
    [Serializable] public class CabToggle { public string name; public float x; public float y; }
    [Serializable] public class CabStop { public float x; public float y; public float r; }
    [Serializable]
    public class CabDduCase
    {
        public double speedKmh; public double te; public double oheKv; public double bp; public double bc; public double mr;
        public bool slipping; public bool vcdWarn; public bool tractionCut; public bool emergency;
        public string[] bits;   // speedKmh, te, oheKv, bp, bc, mr as int64 bit patterns: the exact doubles
        public string[] lines;
    }
    [Serializable]
    public class CabFile
    {
        public int canvasW; public int canvasH; public float pxPerM;
        public CabRegion[] regions; public CabToggle[] panelAToggles; public CabStop emergencyStop;
        public CabDduCase[] ddu;
    }

    public class CabDisplayGoldenTests
    {
        private CabFile file;

        [OneTimeSetUp]
        public void Load()
        {
            string path = Path.Combine(Application.dataPath, "Tests/EditMode/TestData/cab.json");
            Assert.IsTrue(File.Exists(path), "cab.json missing: run `node scripts/golden/cab.mjs` in web/ and copy it");
            file = JsonUtility.FromJson<CabFile>(File.ReadAllText(path));
            Assert.IsNotNull(file.ddu, "cab.json has no ddu cases");
        }

        private static int[] RegionByName(string name)
        {
            switch (name)
            {
                case "B": return CabDisplays.RegionB;
                case "A": return CabDisplays.RegionA;
                case "C": return CabDisplays.RegionC;
                case "SPEEDO": return CabDisplays.RegionSpeedo;
                case "DMI": return CabDisplays.RegionDmi;
                case "D": return CabDisplays.RegionD;
                case "ARPR": return CabDisplays.RegionArpr;
                case "PEDALS": return CabDisplays.RegionPedals;
                case "A9": return CabDisplays.RegionA9;
                case "TEBE": return CabDisplays.RegionTebe;
                default: return null;
            }
        }

        [Test]
        public void CanvasLayout_MatchesWeb()
        {
            Assert.AreEqual(file.canvasW, CabDisplays.CanvasW, "CANVAS_W");
            Assert.AreEqual(file.canvasH, CabDisplays.CanvasH, "CANVAS_H");
            Assert.AreEqual(file.pxPerM, CabDisplays.PxPerM, 1e-6f, "PX_PER_M");
            Assert.AreEqual(10, file.regions.Length, "region count");
            Assert.AreEqual(file.regions.Length, CabGeometry.Frames.Length, "one panel frame per region");
            foreach (CabRegion r in file.regions)
            {
                int[] mine = RegionByName(r.name);
                Assert.IsNotNull(mine, "region " + r.name + " is not in CabDisplays");
                for (int i = 0; i < 4; i++) Assert.AreEqual(r.rect[i], mine[i], "region " + r.name + "[" + i + "]");
            }
            Assert.AreEqual(file.panelAToggles.Length, CabDisplays.PanelAToggles.Length, "Panel A switch count");
            for (int i = 0; i < file.panelAToggles.Length; i++)
            {
                Assert.AreEqual(file.panelAToggles[i].name, CabDisplays.PanelAToggles[i], "switch " + i);
                Assert.AreEqual(file.panelAToggles[i].x, CabDisplays.PanelAToggleX0 + i * CabDisplays.PanelAToggleDx, 1e-4f, "switch x " + i);
                Assert.AreEqual(file.panelAToggles[i].y, CabDisplays.PanelAToggleY, 1e-4f, "switch y " + i);
            }
            Assert.AreEqual(file.emergencyStop.x, CabDisplays.EmergencyStopX, 1e-4f, "EMERGENCY_STOP.x");
            Assert.AreEqual(file.emergencyStop.y, CabDisplays.EmergencyStopY, 1e-4f, "EMERGENCY_STOP.y");
            Assert.AreEqual(file.emergencyStop.r, CabDisplays.EmergencyStopR, 1e-4f, "EMERGENCY_STOP.r");
        }

        [Test]
        public void DduLines_MatchWeb()
        {
            Assert.Greater(file.ddu.Length, 300);
            var buffers = new CabDduText();
            for (int c = 0; c < file.ddu.Length; c++)
            {
                CabDduCase k = file.ddu[c];
                // exact inputs (JsonUtility may read a 17-digit double 1 ulp off, which would move a toFixed tie)
                Assert.AreEqual(6, k.bits.Length, "case " + c + ": bits");
                for (int i = 0; i < 6; i++)
                {
                    double x = BitConverter.Int64BitsToDouble(long.Parse(k.bits[i], System.Globalization.CultureInfo.InvariantCulture));
                    double parsed = i == 0 ? k.speedKmh : i == 1 ? k.te : i == 2 ? k.oheKv : i == 3 ? k.bp : i == 4 ? k.bc : k.mr;
                    Assert.AreEqual(parsed, x, Math.Abs(parsed) * 1e-14 + 1e-300, "case " + c + ": bits[" + i + "] is not the decimal value");
                    if (i == 0) k.speedKmh = x; else if (i == 1) k.te = x; else if (i == 2) k.oheKv = x; else if (i == 3) k.bp = x; else if (i == 4) k.bc = x; else k.mr = x;
                }
                string[] got = CabDisplays.DduLines(k.speedKmh, k.te, k.oheKv, k.bp, k.bc, k.mr, k.slipping, k.vcdWarn, k.tractionCut, k.emergency);
                Assert.AreEqual(k.lines.Length, got.Length, "case " + c + ": line count");
                for (int i = 0; i < got.Length; i++)
                    if (k.lines[i] != got[i])
                        Assert.Fail($"DDU case {c} line {i}: expected [{k.lines[i]}] got [{got[i]}] (speed {k.speedKmh:R} te {k.te:R} ohe {k.oheKv:R} bp {k.bp:R} bc {k.bc:R} mr {k.mr:R})");
                // the redraw path reuses one set of buffers: same text, nothing left over from the last case
                buffers.Format(k.speedKmh, k.te, k.oheKv, k.bp, k.bc, k.mr, k.slipping, k.vcdWarn, k.tractionCut, k.emergency);
                for (int i = 0; i < CabDduText.LineCount; i++)
                    Assert.AreEqual(k.lines[i], new string(buffers.text[i], 0, buffers.length[i]), "case " + c + " line " + i + " (reused buffers)");
            }
        }

        private static void AssertWound(CabMeshData m, string name)
        {
            Assert.Greater(m.triangles.Count, 0, name + ": no triangles");
            Assert.AreEqual(m.vertices.Count, m.normals.Count, name + ": normals");
            Assert.AreEqual(m.vertices.Count, m.colors.Count, name + ": colours");
            Assert.AreEqual(m.vertices.Count, m.uvs.Count, name + ": uvs");
            for (int i = 0; i < m.triangles.Count; i += 3)
            {
                Vector3 a = m.vertices[m.triangles[i]], b = m.vertices[m.triangles[i + 1]], c = m.vertices[m.triangles[i + 2]];
                Vector3 face = Vector3.Cross(b - a, c - a);
                if (face.sqrMagnitude < 1e-14f) continue; // the point of a sphere's cap
                Vector3 n = m.normals[m.triangles[i]] + m.normals[m.triangles[i + 1]] + m.normals[m.triangles[i + 2]];
                // Unity's front face is clockwise: cross(b - a, c - a) points out of the surface
                if (Vector3.Dot(face, n) <= 0f) Assert.Fail($"{name}: triangle {i / 3} is wound inside out");
            }
        }

        [Test]
        public void CabMeshes_AreWoundForUnity_AndFaceTheDriver()
        {
            AssertWound(CabGeometry.BuildStatic(), "static cab");
            AssertWound(CabGeometry.BuildThrottle(), "throttle");
            AssertWound(CabGeometry.BuildReverser(), "reverser");
            AssertWound(CabGeometry.BuildA9(), "A9");
            AssertWound(CabGeometry.BuildHorn(), "horn");
            AssertWound(CabGeometry.BuildWiperBlade(), "wiper");
            AssertWound(CabGeometry.BuildLamp(), "lamp");
            CabMeshData panels = CabGeometry.BuildPanelFaces();
            AssertWound(panels, "panel faces");
            Assert.AreEqual(CabGeometry.Frames.Length * 4, panels.vertices.Count, "four corners per panel face");

            // web CAB_EYE = [HL - 1.3, 3.12, -0.6] -> Unity (x right, y up, z forward): LP on the LEFT
            Vector3 eye = CabBuilder.ToUnity(CabGeometry.CabEyeWeb);
            Assert.AreEqual(-0.6f, eye.x, 1e-5f);
            Assert.AreEqual(3.12f, eye.y, 1e-5f);
            Assert.AreEqual(CabGeometry.WebLocoLength / 2f - 1.3f, eye.z, 1e-4f);
            for (int f = 0; f < CabGeometry.Frames.Length; f++)
            {
                if (CabGeometry.Frames[f] == CabGeometry.FramePedals) continue; // in the knee-well, below the desk
                Vector3 centre = (panels.vertices[f * 4] + panels.vertices[f * 4 + 2]) * 0.5f;
                Assert.Greater(Vector3.Dot(panels.normals[f * 4], eye - centre), 0f, "panel face " + f + " looks away from the driver");
                Assert.Less((eye - centre).magnitude, 2.2f, "panel face " + f + " is not near the driver");
                // texture x runs to the driver's right on every upright face (no mirrored lettering):
                // u grows from corner 0 to corner 1, which must be to the right as seen from the eye
                Vector3 uDir = panels.vertices[f * 4 + 1] - panels.vertices[f * 4];
                Vector3 vDir = panels.vertices[f * 4 + 3] - panels.vertices[f * 4];
                Assert.Greater(panels.uvs[f * 4 + 1].x, panels.uvs[f * 4].x, "u direction " + f);
                Assert.Greater(panels.uvs[f * 4 + 3].y, panels.uvs[f * 4].y, "v direction " + f);
                Assert.Greater(Vector3.Dot(Vector3.Cross(vDir, uDir), eye - centre), 0f, "panel face " + f + " would show mirrored");
            }
        }

        [Test]
        public void Redraw_ChangesOnlyLiveParts_AndIsRepeatable()
        {
            var d = new CabDisplays();
            var idle = new CabValues { bp = 5f, mr = 9.3f, fp = 6f, parking = 6f, oheKv = 25f, battV = 110f, kavachPermitted = float.PositiveInfinity };
            d.Draw(idle);
            Color32[] first = (Color32[])d.canvas.pixels.Clone();
            var busy = idle;
            busy.speedKmh = 120f; busy.bc = 3.5f; busy.bp = 1f; busy.te = -200f; busy.LSDJ = true; busy.LSVW = true; busy.emergency = true;
            busy.kavachOn = true; busy.kavachState = 4; busy.kavachPermitted = 90f; busy.night = true; busy.cabLight = true;
            d.Draw(busy);
            int changed = 0, outside = 0;
            for (int i = 0; i < first.Length; i++)
            {
                Color32 a = first[i], b = d.canvas.pixels[i];
                if (a.r == b.r && a.g == b.g && a.b == b.b) continue;
                changed++;
                int x = i % CabDisplays.CanvasW, y = CabDisplays.CanvasH - 1 - i / CabDisplays.CanvasW;
                bool inRegion = false;
                foreach (CabFrame f in CabGeometry.Frames)
                    if (x >= f.region[0] && x < f.region[2] && y >= f.region[1] && y < f.region[3]) inRegion = true;
                if (!inRegion) outside++;
            }
            Assert.Greater(changed, 2000, "the live values did not change the picture");
            Assert.AreEqual(0, outside, "a live part was drawn outside every panel region");
            d.Draw(idle);
            for (int i = 0; i < first.Length; i++)
            {
                Color32 a = first[i], b = d.canvas.pixels[i];
                if (a.r != b.r || a.g != b.g || a.b != b.b) Assert.Fail("redrawing the same values gave a different picture at pixel " + i);
            }
        }
    }
}
