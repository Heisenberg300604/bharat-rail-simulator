// GfxStats — self-test graphics numbers, only with "-gfxstats" on the command line (dev/test builds).
//
// While driving it logs, once:
//   [GfxStats] ambient ...   RenderSettings trilight colours, the ambient probe evaluated for up / side / down
//                            (full L2 and L0+L1 as read from script — STALE at runtime, not what the GPU uses,
//                            see Core/AmbientGlobals.cs), the trilight value the BharatRail/* shaders use and
//                            the globals AmbientGlobals pushed.
//   [GfxStats] tier ...      averages over 90 frames: draw calls, SetPass calls, batches, triangles, vertices,
//                            shadow casters (Unity's render counters, shadow pass included) and the render time.
//   [GfxStats] parts ...     where the triangles go, counted once at the end: every enabled renderer inside the
//                            camera's frustum and far plane (no occlusion), grouped by its scene part (the root
//                            object, and for the trains the vehicle), with its triangles and sub-mesh draws
//                            (camera pass only: shadow-pass triangles are in the tier line, not here).
// The measuring window starts 12 s into the drive (before the -autodrive camera tour, which starts at -drive).
// In -batchmode the player draws nothing by itself, so the main camera is rendered once per frame here, and
// the time is cam.Render() + a 1-pixel read-back (= CPU submit + GPU finish, the whole frame's rendering).
// Windowed, the counters of the normal frames are used and the time is the frame time.
// "-gfxcam <Mode>" (with -gfxstats): switch to that camera (Cab, Orbit, Chase ...) 2 s before measuring.
// Cost when the flag is absent: nothing (no object is created).

using System.Diagnostics;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.Rendering;
using Debug = UnityEngine.Debug;

namespace BharatRailSim.Core
{
    public class GfxStats : MonoBehaviour
    {
        private const float StartAfter = 12f;
        private const int ProbeFrames = 20, MeasureFrames = 90;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void Install()
        {
            foreach (var a in System.Environment.GetCommandLineArgs())
            {
                if (a != "-gfxstats") continue;
                var go = new GameObject("GfxStats") { hideFlags = HideFlags.HideInHierarchy };
                DontDestroyOnLoad(go);
                go.AddComponent<GfxStats>();
                return;
            }
        }

        private ProfilerRecorder draws, setPass, batches, tris, verts, casters;
        private float drivingT;
        private int frame = -1;
        private bool manual, ambientLogged, done, camSet;
        private double sDraws, sSetPass, sBatches, sTris, sVerts, sCasters, sMs, maxMs;
        private int n;
        private Texture2D pixel;
        private readonly Stopwatch watch = new Stopwatch();

        private void OnEnable()
        {
            draws = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Draw Calls Count");
            setPass = ProfilerRecorder.StartNew(ProfilerCategory.Render, "SetPass Calls Count");
            batches = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Batches Count");
            tris = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Triangles Count");
            verts = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Vertices Count");
            casters = ProfilerRecorder.StartNew(ProfilerCategory.Render, "Shadow Casters Count");
        }

        private void OnDisable()
        {
            draws.Dispose(); setPass.Dispose(); batches.Dispose(); tris.Dispose(); verts.Dispose(); casters.Dispose();
        }

        private void Update()
        {
            var gm = GameManager.Instance;
            if (done || gm == null || gm.State.screen != GameScreen.Driving) return;
            drivingT += Time.unscaledDeltaTime;
            if (!ambientLogged && drivingT > 3f) { ambientLogged = true; LogAmbient(); }
            if (!camSet && drivingT > StartAfter - 2f) { camSet = true; SetCamera(); }
            if (drivingT < StartAfter) return;

            frame++;
            if (frame == 0) return; // counters below are the previous frame's
            long d = draws.Valid ? draws.LastValue : -1;
            if (frame <= ProbeFrames)
            {
                // probe: does the player loop render by itself (windowed) or not (batch mode)?
                if (d > 0) { sDraws += d; n++; }
                if (frame == ProbeFrames)
                {
                    manual = n == 0;
                    sDraws = 0; n = 0;
                }
                return;
            }

            sDraws += d;
            sSetPass += setPass.Valid ? setPass.LastValue : -1;
            sBatches += batches.Valid ? batches.LastValue : -1;
            sTris += tris.Valid ? tris.LastValue : -1;
            sVerts += verts.Valid ? verts.LastValue : -1;
            sCasters += casters.Valid ? casters.LastValue : -1;
            if (!manual) { double ms = Time.unscaledDeltaTime * 1000.0; sMs += ms; if (ms > maxMs) maxMs = ms; }
            n++;
            if (n >= MeasureFrames) Report();
        }

        private void LateUpdate()
        {
            if (done || !manual || frame <= ProbeFrames || drivingT < StartAfter) return;
            var cam = Camera.main;
            if (cam == null) return;
            var rt = cam.targetTexture;
            watch.Restart();
            cam.Render();
            if (rt != null)
            {
                if (pixel == null) pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false);
                var prev = RenderTexture.active;
                RenderTexture.active = rt;
                pixel.ReadPixels(new Rect(0, 0, 1, 1), 0, 0, false); // waits for the GPU
                RenderTexture.active = prev;
            }
            watch.Stop();
            double ms = watch.Elapsed.TotalMilliseconds;
            sMs += ms;
            if (ms > maxMs) maxMs = ms;
        }

        private void Report()
        {
            done = true;
            var cam = Camera.main;
            var urp = QualitySettings.renderPipeline;
            string where = cam != null ? $"cam pos={cam.transform.position} fwd={cam.transform.forward}" : "no camera";
            Debug.Log($"[GfxStats] tier={QualityTier.Current} level={QualitySettings.names[QualitySettings.GetQualityLevel()]} urp={(urp != null ? urp.name : "-")} " +
                      $"frames={n} draws={sDraws / n:0} setpass={sSetPass / n:0} batches={sBatches / n:0} tris={sTris / n:0} verts={sVerts / n:0} " +
                      $"shadowCasters={sCasters / n:0} {(manual ? "renderMs" : "frameMs")}={sMs / n:0.00} max={maxMs:0.00} " +
                      $"screen={Screen.width}x{Screen.height} target={(cam != null && cam.targetTexture != null ? $"{cam.targetTexture.width}x{cam.targetTexture.height} msaa{cam.targetTexture.antiAliasing}" : "screen")} " +
                      $"gpu={SystemInfo.graphicsDeviceName} {where}");
            if (pixel != null) Destroy(pixel);
            if (cam != null) LogParts(cam);
        }

        private static void SetCamera()
        {
            var args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
            {
                if (args[i] != "-gfxcam") continue;
                if (!System.Enum.TryParse(args[i + 1], true, out BharatRailSim.Cameras.CameraMode mode)) return;
                var rig = FindFirstObjectByType<BharatRailSim.Cameras.CameraRig>();
                if (rig != null) { rig.SetMode(mode); Debug.Log($"[GfxStats] camera {mode}"); }
            }
        }

        // ---- per-part breakdown (once, at the end: allocations here do not matter)

        private static void LogParts(Camera cam)
        {
            var planes = GeometryUtility.CalculateFrustumPlanes(cam);
            float far = cam.farClipPlane;
            Vector3 cp = cam.transform.position;
            var tris = new System.Collections.Generic.Dictionary<string, long>();
            var draws = new System.Collections.Generic.Dictionary<string, int>();
            long total = 0; int totalDraws = 0;
            foreach (var r in FindObjectsByType<Renderer>(FindObjectsSortMode.None))
            {
                if (!r.enabled || !r.gameObject.activeInHierarchy || r.forceRenderingOff) continue;
                if (r.shadowCastingMode == ShadowCastingMode.ShadowsOnly) continue;
                if ((cam.cullingMask & (1 << r.gameObject.layer)) == 0) continue;
                Bounds b = r.bounds;
                if (!GeometryUtility.TestPlanesAABB(planes, b)) continue;
                if (b.SqrDistance(cp) > far * far) continue;
                long t = 0; int d = 0;
                Mesh mesh = null;
                if (r is MeshRenderer) { var mf = r.GetComponent<MeshFilter>(); mesh = mf != null ? mf.sharedMesh : null; }
                else if (r is SkinnedMeshRenderer smr) mesh = smr.sharedMesh;
                if (mesh != null)
                {
                    int subs = Mathf.Min(mesh.subMeshCount, Mathf.Max(1, r.sharedMaterials.Length));
                    for (int s = 0; s < subs; s++)
                    {
                        var topo = mesh.GetTopology(s);
                        long n = (long)mesh.GetIndexCount(s);
                        t += topo == MeshTopology.Triangles ? n / 3 : topo == MeshTopology.Quads ? n / 2 : 0;
                        d++;
                    }
                }
                else d = 1;
                string key = PartName(r.transform);
                tris[key] = (tris.TryGetValue(key, out var a) ? a : 0) + t;
                draws[key] = (draws.TryGetValue(key, out var c) ? c : 0) + d;
                total += t; totalDraws += d;
            }
            var keys = new System.Collections.Generic.List<string>(tris.Keys);
            keys.Sort((x, y) => tris[y].CompareTo(tris[x]));
            var sb = new System.Text.StringBuilder();
            sb.Append($"[GfxStats] parts tier={QualityTier.Current} visible tris={total} draws={totalDraws}:");
            foreach (var k in keys) sb.Append($"\n    {k,-48} tris={tris[k],8} draws={draws[k],4}");
            Debug.Log(sb.ToString());
        }

        /// <summary>The scene part a renderer belongs to: its root, plus the vehicle / child under the big roots.</summary>
        private static string PartName(Transform t)
        {
            Transform root = t.root;
            // a vehicle (VehicleModels.Create names them Loco_<id> / Vehicle_<type>): root/vehicle/(Body_*|other)
            for (var p = t; p != null; p = p.parent)
            {
                if (p.name.StartsWith("Loco_") || p.name.StartsWith("Vehicle_"))
                {
                    string owner = p.parent != null ? p.parent.name : root.name;
                    string body = "";
                    for (var q = t; q != null && q != p; q = q.parent)
                        if (q.name.StartsWith("Body_")) { body = q.name; break; }
                    if (body == "") body = "gear/other";
                    string kind = p.name.StartsWith("Loco_") ? p.name : "Vehicle_*";
                    return $"{owner}/{kind}/{body}";
                }
            }
            if (t == root) return root.name;
            Transform child = t;
            while (child.parent != root) child = child.parent;
            if (child == t) return $"{root.name}/{child.name}";
            // one level deeper (e.g. World/Track/Sleepers), numbers stripped so chunks group together
            Transform grand = t;
            while (grand.parent != child) grand = grand.parent;
            return $"{root.name}/{child.name}/{grand.name.TrimEnd('0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '_', ' ')}";
        }

        private static void LogAmbient()
        {
            Color s = RenderSettings.ambientSkyColor, e = RenderSettings.ambientEquatorColor, g = RenderSettings.ambientGroundColor;
            var probe = RenderSettings.ambientProbe;
            var dirs = new[] { Vector3.up, Vector3.right, Vector3.forward, Vector3.down };
            var full = new Color[dirs.Length];
            probe.Evaluate(dirs, full);
            var sb = new System.Text.StringBuilder();
            sb.Append($"[GfxStats] ambient mode={RenderSettings.ambientMode} sky={Fmt(s)} equator={Fmt(e)} ground={Fmt(g)} intensity={RenderSettings.ambientIntensity:0.###}");
            string[] names = { "up", "side+x", "side+z", "down" };
            for (int k = 0; k < dirs.Length; k++)
            {
                Vector3 nrm = dirs[k];
                // what unity_SHAr/g/b give: (c3, c1, c2, c0 - c6) . (n, 1)  (Unity's packing of the L2 probe)
                var l01 = new Color(L01(probe, 0, nrm), L01(probe, 1, nrm), L01(probe, 2, nrm));
                float t = nrm.y;
                Color tri = Color.Lerp(e, t > 0 ? s : g, Mathf.Abs(t));
                sb.Append($" | {names[k]}: probeL2={Fmt(full[k])} probeL0L1={Fmt(l01)} trilight={Fmt(tri)}");
            }
            sb.Append($" | globals sky={Shader.GetGlobalVector("_BharatAmbSky")} equator={Shader.GetGlobalVector("_BharatAmbEquator")} ground={Shader.GetGlobalVector("_BharatAmbGround")} pushes={AmbientGlobals.Pushes}");
            if (sunLight(out Light sun))
                sb.Append($" | sun colour={Fmt(sun.color)} intensity={sun.intensity:0.###} shadows={sun.shadows} strength={sun.shadowStrength:0.##} rot={sun.transform.eulerAngles}");
            Debug.Log(sb.ToString());
        }

        private static bool sunLight(out Light sun)
        {
            sun = RenderSettings.sun;
            if (sun != null) return true;
            foreach (var l in FindObjectsByType<Light>(FindObjectsSortMode.None))
                if (l.type == LightType.Directional) { sun = l; return true; }
            return false;
        }

        private static float L01(SphericalHarmonicsL2 sh, int c, Vector3 n) =>
            Mathf.Max(0f, sh[c, 3] * n.x + sh[c, 1] * n.y + sh[c, 2] * n.z + sh[c, 0] - sh[c, 6]);

        private static string Fmt(Color c) => $"({c.r:0.000},{c.g:0.000},{c.b:0.000})";
    }
}
