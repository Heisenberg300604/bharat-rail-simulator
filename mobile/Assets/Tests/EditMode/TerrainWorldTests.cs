// TerrainWorldTests — the P3 world port of terrain, sky/weather numbers and rain layout must match the web.
// Expected values: TestData/terrain.json, computed by web/scripts/golden/terrain.mjs from the web's own
// world/terrain.js, Terrain.jsx builders, world/environment.js and Weather.jsx (never typed by hand).
//
// Heights are compared in route coordinates (s, lat); mesh vertices in WEB world space (the C# grid is in
// Unity space: z is flipped back here). C# takes the track height from the float Route, the web from
// doubles, so heights agree to millimetres, not bits.

using System;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using BharatRailSim.Core;
using BharatRailSim.Simulation;
using BharatRailSim.World;

namespace BharatRailSim.Tests
{
    [Serializable]
    public class TerrainGoldenFile
    {
        public double corridor;
        public TerrainGoldenBore boreSingle, boreDouble;
        public TerrainGoldenRoute[] terrain;
        public EnvGoldenCase[] environment;
        public EnvGoldenBlend[] blends;
        public double[] rainDrops;
    }

    [Serializable] public class TerrainGoldenBore { public double c, hw, wall, crown; }

    [Serializable]
    public class TerrainGoldenRoute
    {
        public string id, biome;
        public double length, baseLevel, roadBase, formationLo, formationHi, boreC, boreHw;
        public int hasWater, nr, nc, rowsEvery, chunks, quads, holes;
        public double[] cols, rows;
        public double rowSum, farSize, farX, farZ, farY;
        public double[] farColor, waterColor, waterX, waterZ, waterY, waterHeading, waterLen;
        public double[] hs, hlat, ground, natural;
        public int[] under;
        public double[] limS, limL, limR;
        public int[] vk;
        public double[] vx, vy, vz, vny, vr, vg, vb;
    }

    [Serializable]
    public class EnvGolden
    {
        public double[] sunDir, sunColor, hemiSky, hemiGround, horizon, zenith, fogColor, sunGlow;
        public double sunIntensity, hemiIntensity, fogNear, fogFar, sunVisible, night, lamps, exposure, stars, envIntensity;
        public double rain, halo, speedLimitKmh, fog, cloud;
    }

    [Serializable]
    public class EnvGoldenCase
    {
        public string timeKey, weatherKey;
        public double far, liveFog, liveRain, liveCloud;
        public EnvGolden env;
    }

    [Serializable] public class EnvGoldenStep { public int step, moving; public EnvGolden env; }

    [Serializable]
    public class EnvGoldenBlend
    {
        public string fromTime, fromWeather, toTime, toWeather;
        public double far, k;
        public int movingUntil;
        public EnvGoldenStep[] steps;
    }

    [TestFixture]
    public class TerrainWorldTests
    {
        private const double HeightTol = 0.02;   // m: ground / natural height at (s, lat)
        private const double VertexTol = 0.03;   // m: mesh vertex position
        private const double ColourTol = 0.012;  // linear rgb (a normal a hair either side of a threshold moves the rock blend)
        private const double NormalTol = 0.01;

        private static TerrainGoldenFile file;

        private static TerrainGoldenFile Load()
        {
            if (file != null) return file;
            string path = Path.Combine(Application.dataPath, "Tests", "EditMode", "TestData", "terrain.json");
            Assert.IsTrue(File.Exists(path), "golden file not found: " + path);
            file = JsonUtility.FromJson<TerrainGoldenFile>(File.ReadAllText(path));
            Assert.IsNotNull(file?.terrain, "terrain.json has no terrain cases");
            return file;
        }

        private static TerrainField Field(string id, out RouteJson data)
        {
            data = RouteLoader.LoadById(id);
            Assert.IsNotNull(data, "route not exported: " + id);
            return new TerrainField(data, RouteLoader.BuildRoute(data));
        }

        [Test]
        public void Constants_MatchWeb()
        {
            var f = Load();
            Assert.AreEqual(f.corridor, TerrainField.Corridor, 0, "CORRIDOR");
            Assert.AreEqual(f.boreSingle.c, TunnelBore.Single.c, 0); Assert.AreEqual(f.boreSingle.hw, TunnelBore.Single.hw, 0);
            Assert.AreEqual(f.boreSingle.wall, TunnelBore.Single.wall, 0); Assert.AreEqual(f.boreSingle.crown, TunnelBore.Single.crown, 0);
            Assert.AreEqual(f.boreDouble.c, TunnelBore.Double.c, 0); Assert.AreEqual(f.boreDouble.hw, TunnelBore.Double.hw, 0);
            Assert.AreEqual(f.boreDouble.wall, TunnelBore.Double.wall, 0); Assert.AreEqual(f.boreDouble.crown, TunnelBore.Double.crown, 0);
        }

        [Test]
        public void Heights_MatchWeb()
        {
            double worst = 0; string worstAt = "";
            int n = 0;
            foreach (var c in Load().terrain)
            {
                var T = Field(c.id, out _);
                Assert.AreEqual(c.baseLevel, T.baseLevel, 0.01, c.id + " baseLevel");
                Assert.AreEqual(c.roadBase, T.roadBase, 0.01, c.id + " roadBase");
                Assert.AreEqual(c.formationLo, T.formationLo, 1e-9, c.id + " formation lo");
                Assert.AreEqual(c.formationHi, T.formationHi, 1e-9, c.id + " formation hi");
                Assert.AreEqual(c.boreC, T.bore.c, 1e-9, c.id + " bore c");
                Assert.AreEqual(c.boreHw, T.bore.hw, 1e-9, c.id + " bore hw");
                Assert.AreEqual(c.hasWater != 0, T.hasWater, c.id + " hasWater");
                var row = new TerrainRow();
                for (int i = 0; i < c.hs.Length; i++)
                {
                    double s = c.hs[i], lat = c.hlat[i];
                    string at = $"{c.id} s={s} lat={lat}";
                    double g = T.GroundY(s, lat);
                    T.Row(s, row);
                    double nat = T.NaturalAt(row, lat);
                    double e = Math.Max(Math.Abs(g - c.ground[i]), Math.Abs(nat - c.natural[i]));
                    if (e > worst) { worst = e; worstAt = at; }
                    Assert.AreEqual(c.ground[i], g, HeightTol, at + " groundY");
                    Assert.AreEqual(c.natural[i], nat, HeightTol, at + " natural");
                    // underwater is a threshold on the natural height: skip points within the tolerance of it
                    bool nearEdge = row.river > 0.45 && row.river < 0.55 || Math.Abs(nat - (row.riverBed + 2.5)) < HeightTol;
                    if (!nearEdge) Assert.AreEqual(c.under[i] != 0, T.Underwater(s, lat), at + " underwater");
                    n++;
                }
                for (int i = 0; i < c.limS.Length; i++)
                {
                    Assert.AreEqual(c.limL[i], T.CorridorLimit(c.limS[i], 1), 0.01, $"{c.id} corridorLimit left s={c.limS[i]}");
                    Assert.AreEqual(c.limR[i], T.CorridorLimit(c.limS[i], -1), 0.01, $"{c.id} corridorLimit right s={c.limS[i]}");
                }
            }
            TestContext.WriteLine($"terrain heights: {n} points, worst error {worst * 1000:0.00} mm at {worstAt}");
        }

        [Test]
        public void MeshGrid_MatchesWeb()
        {
            double worstPos = 0, worstCol = 0, worstN = 0;
            int n = 0;
            foreach (var c in Load().terrain)
            {
                var T = Field(c.id, out _);
                var pal = GroundPalette.For(c.biome);
                var g = TerrainGrid.Build(T, pal);
                Assert.AreEqual(c.nr, g.nr, c.id + " rows");
                Assert.AreEqual(c.nc, g.nc, c.id + " columns");
                for (int j = 0; j < g.nc; j++) Assert.AreEqual(c.cols[j], g.cols[j], 1e-9, $"{c.id} col {j}");
                double sum = 0;
                for (int i = 0; i < g.nr; i++) sum += g.rows[i];
                Assert.AreEqual(c.rowSum, sum, 0.05, c.id + " row sum");
                for (int i = 0; i < c.rows.Length; i++) Assert.AreEqual(c.rows[i], g.rows[i * c.rowsEvery], 1e-3, $"{c.id} row {i * c.rowsEvery}");

                // chunks, quads and portal holes exactly as the web index loop counts them
                int quads = 0, holes = 0, chunks = 0;
                for (int r0 = 0; r0 < g.nr - 1; r0 += TerrainGrid.ChunkRows)
                {
                    int r1 = Math.Min(g.nr - 1, r0 + TerrainGrid.ChunkRows);
                    chunks++;
                    for (int i = r0; i < r1; i++)
                        for (int j = 0; j < g.nc - 1; j++)
                            if (g.holeRow[i] && g.InBore(j, T.bore)) holes++; else quads++;
                }
                Assert.AreEqual(c.chunks, chunks, c.id + " chunks");
                Assert.AreEqual(c.chunks, g.ChunkCount, c.id + " ChunkCount");
                Assert.AreEqual(c.quads, quads, c.id + " quads");
                Assert.AreEqual(c.holes, holes, c.id + " portal holes");

                for (int i = 0; i < c.vk.Length; i++)
                {
                    int k = c.vk[i];
                    string at = $"{c.id} vertex {k} (row {k / g.nc} s={g.rows[k / g.nc]:0.0}, lat {g.lats[k]:0.0})";
                    double ex = Math.Abs(g.pos[k * 3] - c.vx[i]), ey = Math.Abs(g.pos[k * 3 + 1] - c.vy[i]), ez = Math.Abs(-g.pos[k * 3 + 2] - c.vz[i]);
                    worstPos = Math.Max(worstPos, Math.Max(ex, Math.Max(ey, ez)));
                    Assert.AreEqual(c.vx[i], g.pos[k * 3], VertexTol, at + " x");
                    Assert.AreEqual(c.vy[i], g.pos[k * 3 + 1], VertexTol, at + " y");
                    Assert.AreEqual(c.vz[i], -g.pos[k * 3 + 2], VertexTol, at + " z (web)");
                    worstN = Math.Max(worstN, Math.Abs(g.nrm[k * 3 + 1] - c.vny[i]));
                    Assert.AreEqual(c.vny[i], g.nrm[k * 3 + 1], NormalTol, at + " normal y");
                    double ec = Math.Max(Math.Abs(g.col[k * 3] - c.vr[i]), Math.Max(Math.Abs(g.col[k * 3 + 1] - c.vg[i]), Math.Abs(g.col[k * 3 + 2] - c.vb[i])));
                    worstCol = Math.Max(worstCol, ec);
                    Assert.AreEqual(c.vr[i], g.col[k * 3], ColourTol, at + " red");
                    Assert.AreEqual(c.vg[i], g.col[k * 3 + 1], ColourTol, at + " green");
                    Assert.AreEqual(c.vb[i], g.col[k * 3 + 2], ColourTol, at + " blue");
                    n++;
                }

                // far plane and river strips
                Assert.AreEqual(c.farSize, g.farSize, 0.1, c.id + " far plane size");
                Assert.AreEqual(c.farX, (g.minX + g.maxX) / 2, 0.05, c.id + " far plane x");
                Assert.AreEqual(c.farZ, -(g.minZ + g.maxZ) / 2, 0.05, c.id + " far plane z (web)");
                Assert.AreEqual(c.farY, T.baseLevel - 0.25, 0.01, c.id + " far plane y");
                Assert.AreEqual(c.farColor[0], pal.far.r, 1e-5); Assert.AreEqual(c.farColor[1], pal.far.g, 1e-5); Assert.AreEqual(c.farColor[2], pal.far.b, 1e-5);
                Assert.AreEqual(c.waterColor[0], pal.water.r, 1e-5); Assert.AreEqual(c.waterColor[1], pal.water.g, 1e-5); Assert.AreEqual(c.waterColor[2], pal.water.b, 1e-5);
                var strips = TerrainGrid.RiverStrips(T);
                Assert.AreEqual(c.waterX.Length, strips.Count, c.id + " river strips");
                for (int i = 0; i < strips.Count; i++)
                {
                    Assert.AreEqual(c.waterX[i], strips[i].x, 0.05, $"{c.id} river {i} x");
                    Assert.AreEqual(c.waterZ[i], strips[i].zWeb, 0.05, $"{c.id} river {i} z");
                    Assert.AreEqual(c.waterY[i], strips[i].level, 1e-3, $"{c.id} river {i} level");
                    Assert.AreEqual(c.waterHeading[i], strips[i].heading, 1e-4, $"{c.id} river {i} heading");
                    Assert.AreEqual(c.waterLen[i], strips[i].length, 1e-3, $"{c.id} river {i} length");
                }
            }
            TestContext.WriteLine($"terrain mesh: {n} vertices, worst position {worstPos * 1000:0.0} mm, normal y {worstN:0.0000}, colour {worstCol:0.00000}");
        }

        private static void Rgb(double[] exp, LinearRgb got, double tol, string what)
        {
            Assert.AreEqual(exp[0], got.r, tol, what + " r"); Assert.AreEqual(exp[1], got.g, tol, what + " g"); Assert.AreEqual(exp[2], got.b, tol, what + " b");
        }

        private static void SameEnv(EnvGolden x, EnvironmentState e, double tol, string at)
        {
            Assert.AreEqual(x.sunDir[0], e.sunX, tol, at + " sunDir x"); Assert.AreEqual(x.sunDir[1], e.sunY, tol, at + " sunDir y"); Assert.AreEqual(x.sunDir[2], e.sunZ, tol, at + " sunDir z");
            Rgb(x.sunColor, e.sunColor, tol, at + " sunColor"); Rgb(x.hemiSky, e.hemiSky, tol, at + " hemiSky"); Rgb(x.hemiGround, e.hemiGround, tol, at + " hemiGround");
            Rgb(x.horizon, e.horizon, tol, at + " horizon"); Rgb(x.zenith, e.zenith, tol, at + " zenith"); Rgb(x.fogColor, e.fogColor, tol, at + " fogColor"); Rgb(x.sunGlow, e.sunGlow, tol, at + " sunGlow");
            Assert.AreEqual(x.sunIntensity, e.sunIntensity, tol, at + " sunIntensity"); Assert.AreEqual(x.hemiIntensity, e.hemiIntensity, tol, at + " hemiIntensity");
            Assert.AreEqual(x.fogNear, e.fogNear, tol * 300, at + " fogNear"); Assert.AreEqual(x.fogFar, e.fogFar, tol * 2000, at + " fogFar");
            Assert.AreEqual(x.sunVisible, e.sunVisible, tol, at + " sunVisible"); Assert.AreEqual(x.night, e.night, tol, at + " night");
            Assert.AreEqual(x.lamps, e.lamps, tol, at + " lamps"); Assert.AreEqual(x.exposure, e.exposure, tol, at + " exposure");
            Assert.AreEqual(x.stars, e.stars, tol, at + " stars"); Assert.AreEqual(x.envIntensity, e.envIntensity, tol, at + " envIntensity");
            Assert.AreEqual(x.rain, e.rain, tol, at + " rain"); Assert.AreEqual(x.halo, e.halo, tol, at + " halo");
            Assert.AreEqual(x.speedLimitKmh, e.speedLimitKmh, 0, at + " speedLimitKmh");
            Assert.AreEqual(x.fog, e.fog, tol, at + " fog"); Assert.AreEqual(x.cloud, e.cloud, tol, at + " cloud");
        }

        [Test]
        public void Environment_MatchesWeb()
        {
            var f = Load();
            Assert.Greater(f.environment.Length, 0);
            foreach (var c in f.environment)
            {
                string at = $"{c.timeKey}/{c.weatherKey} far {c.far} live {c.liveFog}/{c.liveRain}/{c.liveCloud}";
                var e = EnvironmentModel.Compute(c.timeKey, c.weatherKey, c.far, c.liveFog, c.liveRain, c.liveCloud);
                SameEnv(c.env, e, 2e-6, at);
            }
        }

        [Test]
        public void EnvironmentBlend_MatchesWeb()
        {
            foreach (var b in Load().blends)
            {
                string name = $"{b.fromTime}/{b.fromWeather} -> {b.toTime}/{b.toWeather}";
                var e = new EnvironmentState();
                EnvironmentModel.Snap(e, EnvironmentModel.Compute(b.fromTime, b.fromWeather, b.far));
                var target = EnvironmentModel.Compute(b.toTime, b.toWeather, b.far);
                Assert.AreEqual(b.k, EnvironmentModel.Damp(1.6, 1.0 / 60), 1e-15, name + " damp");
                int si = 0, movingUntil = -1;
                for (int i = 1; i <= 900; i++)
                {
                    bool moving = EnvironmentModel.Blend(e, target, b.k);
                    if (moving) movingUntil = i;
                    if (si < b.steps.Length && b.steps[si].step == i)
                    {
                        SameEnv(b.steps[si].env, e, 3e-6, $"{name} step {i}");
                        Assert.AreEqual(b.steps[si].moving != 0, moving, $"{name} step {i} moving");
                        si++;
                    }
                }
                Assert.AreEqual(b.steps.Length, si, name + " steps checked");
                Assert.AreEqual(b.movingUntil, movingUntil, name + " settles on the same frame");
            }
        }

        [Test]
        public void RainDrops_MatchWeb()
        {
            var exp = Load().rainDrops;
            var got = EnvironmentModel.RainOffsets(exp.Length / 3);
            for (int i = 0; i < exp.Length; i++) Assert.AreEqual(exp[i], got[i], 1e-4, "rain offset " + i);
        }
    }
}
