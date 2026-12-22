// VehicleVisual — one drawn vehicle (loco, coach, wagon). Built by VehicleModels.Create; placed and
// animated by the rake (TrainController / OtherTrains). Owned by the vehicle-models agent: keep the
// public signatures below (the rake codes against them); add anything else you need.
// Frame: see VehicleContract.cs.
//
// Hierarchy:
//   <vehicle>                 (the rake's transform; other agents parent the cab / interior here)
//     Exterior                everything drawn outside: SetBodyVisible switches only this
//       Body_<glb>            the detailed GLB body (built on the first SetDetail(true)), 1 renderer
//       Body_procedural/...   the procedural body (far level of detail, and the fallback)
//       Gear                  2 bogie frames, each with its wheelsets (hidden under a model with its own)
//       RearEnd               last vehicle: X / LV board / tail lamp bracket + bulb
//       *Glow                 head, marker and tail lamp glow sprites (made when first lit)
//     Headlight               the night spot light (made when first needed; not under Exterior)

using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using BharatRailSim.Core;

namespace BharatRailSim.Train
{
    public sealed class VehicleVisual : MonoBehaviour
    {
        public VehicleSpec spec;

        /// <summary>Bogie frames, children at local z = +bogieSpacing/2 (front) and -bogieSpacing/2 (rear).
        /// The rake sets each one's WORLD rotation to the track heading at its own route distance.
        /// Empty when the model brings its own running gear.</summary>
        public Transform[] bogies = new Transform[0];

        /// <summary>Wheelsets (children of the bogies, or of the body). The rake spins them through
        /// <see cref="SpinWheels"/>; nothing else rotates them.</summary>
        public Transform[] wheelsets = new Transform[0];

        /// <summary>Distance from the camera within which the detailed (GLB) body is drawn
        /// (web COACH_MODEL_LOD_M / COACH_MODELS[x].lodM). 0 = always the same body.</summary>
        public float lodDistance;

        /// <summary>Spot light strength at full night (game assumption: URP's inverse-square falloff needs a
        /// different figure from three's `70 + 90 x night` with decay 1; this lights the track ~50 m ahead).</summary>
        public static float HeadlightIntensity = 2500f;

        // web Train.jsx HEADLAMP / MARKERS (the procedural stand-in), Unity frame
        private static readonly Vector3 DefaultHead = new Vector3(0f, 4.05f, 10.3f);
        private static readonly Vector3 DefaultMarkerRight = new Vector3(1.05f, 2.35f, 10.32f);
        private static readonly Vector3 DefaultMarkerLeft = new Vector3(-1.05f, 2.35f, 10.32f);

        private Transform exterior;
        private GameObject nearBody, farBody, gearRoot;
        private MeshRenderer farLocoRenderer, tailBulb;
        private bool nearTried, nearOwnGear, isNear, detailSet, gearActive;
        private float wheelAngle, appliedWheelAngle = float.NaN;

        private Vector3 headAnchor = DefaultHead, markerRight = DefaultMarkerRight, markerLeft = DefaultMarkerLeft;
        private Vector3 tailRight = DefaultMarkerRight, tailLeft = DefaultMarkerLeft; // the red lamps (parked, or a rear cab)
        private bool hasMarkers = true, hasTails = true; // the WDM-3D's model has neither
        private GameObject headGlow, markerGlowR, markerGlowL, tailGlow;
        private Light headlight;
        private LampState lamps;
        private bool lampsSet;
        private List<Mesh> owned;

        /// <summary>True while the detailed GLB body is the one shown.</summary>
        public bool IsDetailed => isNear;
        /// <summary>The body shown now (GLB or procedural); null before Init.</summary>
        public GameObject Body => isNear ? nearBody : farBody;
        /// <summary>The container of every exterior renderer.</summary>
        public Transform Exterior => exterior;
        /// <summary>Where the head lamp is on the body shown (vehicle frame): the cab / camera agents may use it.</summary>
        public Vector3 HeadLampAnchor => headAnchor;

        internal float Length => spec.length;

        internal void Own(Mesh mesh) { (owned ?? (owned = new List<Mesh>())).Add(mesh); }

        internal void Init(in VehicleSpec s)
        {
            spec = s;
            FillSpec();
            var ext = new GameObject("Exterior");
            ext.transform.SetParent(transform, false);
            exterior = ext.transform;

            if (spec.kind == VehicleKind.Coach && VehicleModels.GlbCoaches)
            {
                var cm = ConfigLoader.CoachModelFor(RakeLayout.CoachVariantKey(spec.type, spec.livery, spec.van));
                if (cm != null) lodDistance = cm.lodM > 0f ? cm.lodM : ConfigLoader.CoachModelLodM;
            }

            // the player's loco is always the detailed one; everything else starts as its cheap body
            // and loads its model on the first SetDetail(true)
            Show(spec.kind == VehicleKind.Locomotive && spec.isPlayer);
            if (spec.lastVehicle && !spec.rearCab) BuildRearEnd(); // a trainset's rear driving car has its own lamps
        }

        /// <summary>Dimensions the rake left out, from the config (web locoSpec / COACH_TYPES).</summary>
        private void FillSpec()
        {
            if (spec.kind == VehicleKind.Locomotive)
            {
                var loco = ConfigLoader.LocoFor(spec.locoId);
                var f = ConfigLoader.Formation != null ? ConfigLoader.Formation.locomotive : null;
                float baseLength = f != null && f.length > 0f ? f.length : 20.56f;
                if (spec.length <= 0f) spec.length = loco != null && loco.length > 0f ? loco.length : baseLength;
                if (spec.bogieSpacing <= 0f) spec.bogieSpacing = (f != null && f.bogieSpacing > 0f ? f.bogieSpacing : 12f) * (spec.length / baseLength);
                if (spec.wheelRadius <= 0f) spec.wheelRadius = f != null && f.wheelRadius > 0f ? f.wheelRadius : 0.546f;
                if (spec.axleOffsets == null || spec.axleOffsets.Length == 0)
                    spec.axleOffsets = f != null && f.axleOffsets != null && f.axleOffsets.Length > 0 ? f.axleOffsets : new[] { -1.85f, 0f, 1.85f };
            }
            else
            {
                var ct = ConfigLoader.CoachTypeFor(spec.type);
                if (spec.length <= 0f) spec.length = ct != null ? ct.length : 23.54f;
                if (spec.bogieSpacing <= 0f) spec.bogieSpacing = ct != null ? ct.bogieSpacing : 14.9f;
                if (spec.wheelRadius <= 0f) spec.wheelRadius = ct != null ? ct.wheelRadius : 0.4575f;
                if (spec.axleOffsets == null || spec.axleOffsets.Length == 0)
                    spec.axleOffsets = ct != null && ct.axleOffsets != null && ct.axleOffsets.Length > 0 ? ct.axleOffsets : new[] { -1.28f, 1.28f };
            }
        }

        // ------------------------------------------------------------------ level of detail

        /// <summary>Near = the detailed GLB body, far = the procedural stand-in (web Train.jsx LOD).</summary>
        public void SetDetail(bool near)
        {
            if (exterior == null || (detailSet && near == isNear)) return;
            // a vehicle without a model stays procedural: remember the answer, don't retry every call
            if (near && nearTried && nearBody == null) return;
            Show(near);
        }

        private void Show(bool near)
        {
            detailSet = true;
            if (near)
            {
                EnsureNear();
                if (nearBody == null) near = false;
            }
            if (!near && farBody == null)
            {
                farBody = VehicleModels.BuildFarBody(this, exterior);
                if (spec.kind == VehicleKind.Locomotive && farBody != null)
                {
                    farLocoRenderer = farBody.GetComponent<MeshRenderer>();
                    if (lampsSet && lamps.head && farLocoRenderer != null) farLocoRenderer.sharedMaterial = VehicleModels.ProceduralLampOnMaterial;
                }
            }
            isNear = near;
            if (nearBody != null && nearBody.activeSelf != near) nearBody.SetActive(near);
            if (farBody != null && farBody.activeSelf == near) farBody.SetActive(!near);

            // near: a model with its own bogies and wheels needs no procedural running gear under it
            bool gear = !(near && nearOwnGear);
            if (gear && gearRoot == null) BuildGear();
            if (gearRoot != null && gearRoot.activeSelf != gear) gearRoot.SetActive(gear);
            gearActive = gear && gearRoot != null;
            if (gearActive) ApplySpin();
        }

        private void EnsureNear()
        {
            if (nearTried) return;
            nearTried = true;
            nearBody = VehicleModels.BuildNearBody(this, exterior, out nearOwnGear, out GlbModel model);
            if (nearBody == null)
            {
                if (spec.kind != VehicleKind.Coach) lodDistance = 0f;
                return;
            }
            if (spec.kind != VehicleKind.Locomotive || model == null || !model.hasAnchors) return;
            // the glows sit on the model's own lamp housings (web LOCOMOTIVES[id].lamps); without them, a guess on its nose
            var l = ConfigLoader.LocoFor(spec.locoId)?.lamps;
            if (l != null && l.head != null && l.head.Length == 3)
            {
                headAnchor = At(l.head);
                hasMarkers = Pair(l.markers, ref markerRight, ref markerLeft);
                hasTails = Pair(l.tails, ref tailRight, ref tailLeft);
            }
            else
            {
                headAnchor = model.headAnchor;
                tailRight = markerRight = model.markerRight;
                tailLeft = markerLeft = model.markerLeft;
            }
            if (headlight != null) AimHeadlight();
            if (!lampsSet) return;
            lampsSet = false; // the lamps moved: apply the last state again
            SetLamps(lamps);
        }

        /// <summary>Web [x forward, y up, z right] to the Unity vehicle frame.</summary>
        private static Vector3 At(float[] p) => new Vector3(p[2], p[1], p[0]);

        private static bool Pair(LampAtJson[] at, ref Vector3 a, ref Vector3 b)
        {
            if (at == null || at.Length < 2) return false;
            a = At(at[0].at);
            b = At(at[1].at);
            return true;
        }

        /// <summary>Where the marker lamps glow (vehicle frame); false = this loco has none. red = the tail lamps.</summary>
        public bool MarkerLamps(bool red, out Vector3 right, out Vector3 left)
        {
            right = red ? tailRight : markerRight;
            left = red ? tailLeft : markerLeft;
            return red ? hasTails : hasMarkers;
        }

        // ------------------------------------------------------------------ running gear

        /// <summary>Web Train.jsx: loco bogies under locos, LHB (FIAT) bogies under LHB coaches, ICF bogies under ICF
        /// coaches and under every wagon; loco wheelsets (FORMATION.locomotive.wheelRadius) or the coach wheelset
        /// (COACH_TYPES.lhb.wheelRadius) for everything else. Bogies cast shadows (not when parked), wheels don't.</summary>
        private void BuildGear()
        {
            var root = new GameObject("Gear");
            root.transform.SetParent(exterior, false);
            gearRoot = root;
            bool loco = spec.kind == VehicleKind.Locomotive;
            string kind = loco ? "loco" : spec.type == "icf" ? "icf" : spec.kind == VehicleKind.Coach && spec.type != "boxn" ? "coach" : "icf";
            float meshRadius;
            if (loco)
            {
                var f = ConfigLoader.Formation != null ? ConfigLoader.Formation.locomotive : null;
                meshRadius = f != null && f.wheelRadius > 0f ? f.wheelRadius : 0.546f;
            }
            else
            {
                var lhb = ConfigLoader.CoachTypeFor("lhb");
                meshRadius = lhb != null && lhb.wheelRadius > 0f ? lhb.wheelRadius : 0.4575f;
            }
            Mesh bogieMesh = RunningGear.BogieFrame(kind), wheelMesh = RunningGear.Wheelset(meshRadius);
            Material mat = VehicleModels.ProceduralMaterial;
            var shadow = spec.parked ? ShadowCastingMode.Off : ShadowCastingMode.On;
            int nAx = spec.axleOffsets.Length;
            var b = new Transform[2];
            var w = new Transform[2 * nAx];
            for (int i = 0; i < 2; i++)
            {
                var bogie = VehicleModels.NewPart(i == 0 ? "BogieFront" : "BogieRear", root.transform, bogieMesh, mat, shadow).transform;
                bogie.localPosition = new Vector3(0f, 0f, (i == 0 ? 0.5f : -0.5f) * spec.bogieSpacing);
                b[i] = bogie;
                for (int a = 0; a < nAx; a++)
                {
                    var wheel = VehicleModels.NewPart("Wheelset", bogie, wheelMesh, mat, ShadowCastingMode.Off).transform;
                    wheel.localPosition = new Vector3(0f, spec.wheelRadius, spec.axleOffsets[a]);
                    w[i * nAx + a] = wheel;
                }
            }
            bogies = b;
            wheelsets = w;
            appliedWheelAngle = float.NaN;
        }

        /// <summary>Wheel roll angle in radians (distance / radius, accumulated by the rake).</summary>
        public void SpinWheels(float angleRad)
        {
            wheelAngle = angleRad;
            if (gearActive) ApplySpin();
        }

        private void ApplySpin()
        {
            if (wheelAngle == appliedWheelAngle) return;
            appliedWheelAngle = wheelAngle;
            // about the axle (local +X): positive = rolling towards +Z
            Quaternion q = Quaternion.AngleAxis(wheelAngle * Mathf.Rad2Deg, Vector3.right);
            var w = wheelsets;
            for (int i = 0; i < w.Length; i++) w[i].localRotation = q;
        }

        // ------------------------------------------------------------------ rear end

        private void BuildRearEnd()
        {
            string type = RunningGear.RearEndType(in spec);
            var root = new GameObject("RearEnd");
            root.transform.SetParent(exterior, false);
            root.transform.localPosition = new Vector3(0f, 0f, (spec.turned ? 0.5f : -0.5f) * spec.length);
            if (spec.turned) root.transform.localRotation = Quaternion.Euler(0f, 180f, 0f); // a van that runs backwards
            Material mat = VehicleModels.ProceduralMaterial;
            VehicleModels.NewPart("Markings", root.transform, RunningGear.RearEnd(type), mat, spec.parked ? ShadowCastingMode.Off : ShadowCastingMode.On);
            Vector3 lamp = RunningGear.TailLampPosition(type);
            var bulb = VehicleModels.NewPart("TailLamp", root.transform, RunningGear.TailBulb(), mat, ShadowCastingMode.Off);
            bulb.transform.localPosition = lamp + new Vector3(0f, 0f, 0.03f);
            tailBulb = bulb.GetComponent<MeshRenderer>();
            // web: uIntensity = flash ? 0.35 + 1.3 x lamps : 0
            Material glow = VehicleModels.GlowMaterial(0xff2a1a, 1.1f, 0.35f, 1.65f);
            if (glow != null)
            {
                tailGlow = NewGlow("TailGlow", root.transform, lamp + new Vector3(0f, 0f, -0.05f));
                tailGlow.GetComponent<MeshRenderer>().sharedMaterial = glow;
                tailGlow.SetActive(false);
            }
        }

        // ------------------------------------------------------------------ lamps

        private GameObject NewGlow(string name, Transform parent, Vector3 at)
        {
            var go = VehicleModels.NewPart(name, parent, VehicleModels.GlowQuad, null, ShadowCastingMode.Off);
            go.transform.localPosition = at;
            return go;
        }

        private void Glow(ref GameObject go, string name, bool on, Vector3 at, uint color, float size, float day, float night)
        {
            if (!on)
            {
                if (go != null && go.activeSelf) go.SetActive(false);
                return;
            }
            Material m = VehicleModels.GlowMaterial(color, size, day, night);
            if (m == null) return;
            if (go == null) go = NewGlow(name, exterior, at);
            var mr = go.GetComponent<MeshRenderer>();
            if (mr.sharedMaterial != m) mr.sharedMaterial = m;
            go.transform.localPosition = at;
            if (!go.activeSelf) go.SetActive(true);
        }

        /// <summary>Head/marker/tail lamps and the night headlight.</summary>
        public void SetLamps(in LampState state)
        {
            VehicleModels.SetLampLevel(state.night);
            if (exterior == null) return;
            if (lampsSet && lamps.head == state.head && lamps.markers == state.markers && lamps.markersRed == state.markersRed
                && lamps.tail == state.tail && lamps.tailOn == state.tailOn && Mathf.Abs(lamps.night - state.night) < 0.005f) return;
            lamps = state;
            lampsSet = true;

            if (spec.kind == VehicleKind.Locomotive)
            {
                bool player = spec.isPlayer;
                // web: the player's glows are hand-driven (0.25 + 1.4 x lamps); other trains' use the day 0.15 /
                // night 1.2 layer. Sizes and colours: Train.jsx lamps.head / addLocoGlows.
                if (player) Glow(ref headGlow, "HeadGlow", state.head, headAnchor, 0xfff6e0, 2.2f, 0.25f, 1.65f);
                else Glow(ref headGlow, "HeadGlow", state.head, headAnchor, 0xfff4dc, 2.4f, 0.15f, 1.2f);
                uint mc = state.markersRed ? 0xff3b2au : 0xfff2d0u;
                float ms = player ? 0.8f : 0.7f, md = player && !state.markersRed ? 0.25f : 0.15f, mn = player && !state.markersRed ? 1.65f : 1.2f;
                bool marks = MarkerLamps(state.markersRed, out Vector3 right, out Vector3 left) && state.markers;
                Glow(ref markerGlowR, "MarkerGlowR", marks, right, mc, ms, md, mn);
                Glow(ref markerGlowL, "MarkerGlowL", marks, left, mc, ms, md, mn);
                // the stand-in body's own lamp lenses (web locoMats.lamp emissiveIntensity 4)
                if (farLocoRenderer != null)
                    farLocoRenderer.sharedMaterial = state.head ? VehicleModels.ProceduralLampOnMaterial : VehicleModels.ProceduralMaterial;

                // web preset headlightLight 'night': the real-time spot only after dark with the headlight on
                bool spot = state.head && state.night > 0.5f && !spec.parked && (player || !VehicleModels.HeadlightPlayerOnly);
                if (spot)
                {
                    if (headlight == null) BuildHeadlight();
                    headlight.intensity = HeadlightIntensity * (70f + 90f * state.night) / 160f;
                    if (!headlight.enabled) headlight.enabled = true;
                }
                else if (headlight != null && headlight.enabled) headlight.enabled = false;
            }

            if (tailBulb != null)
            {
                // Indian Railways tail lamp: the rake flashes it (75 per minute); lit = bulb emissive + red glow
                bool on = state.tail && state.tailOn;
                tailBulb.sharedMaterial = on ? VehicleModels.ProceduralLampOnMaterial : VehicleModels.ProceduralMaterial;
                if (tailGlow != null && tailGlow.activeSelf != on) tailGlow.SetActive(on);
            }
        }

        /// <summary>Web spotLight: angle 0.2 rad (half), penumbra 0.6, distance 320, #fff6dd, aimed at (90, 0, 0).</summary>
        private void BuildHeadlight()
        {
            var go = new GameObject("Headlight");
            go.transform.SetParent(transform, false);
            headlight = go.AddComponent<Light>();
            headlight.type = LightType.Spot;
            headlight.color = VehicleModels.Hex(0xfff6dd);
            headlight.range = 320f;
            headlight.spotAngle = 2f * 0.2f * Mathf.Rad2Deg;
            headlight.innerSpotAngle = headlight.spotAngle * (1f - 0.6f);
            headlight.shadows = LightShadows.None;
            AimHeadlight();
        }

        private void AimHeadlight()
        {
            Vector3 at = headAnchor + new Vector3(0f, -0.05f, 0.1f);
            headlight.transform.localPosition = at;
            headlight.transform.localRotation = Quaternion.LookRotation(new Vector3(0f, 0f, 90f) - at, Vector3.up);
        }

        // ------------------------------------------------------------------ visibility

        /// <summary>Hide or show the whole exterior (cab view hides the loco body, as on the web). Only the
        /// renderers made here: whatever else is parented to the vehicle (the cab) is untouched, and the
        /// headlight keeps lighting the track.</summary>
        public void SetBodyVisible(bool visible)
        {
            if (exterior != null && exterior.gameObject.activeSelf != visible) exterior.gameObject.SetActive(visible);
        }

        private void OnDestroy()
        {
            if (owned == null) return;
            for (int i = 0; i < owned.Count; i++) if (owned[i] != null) Destroy(owned[i]);
        }
    }
}
