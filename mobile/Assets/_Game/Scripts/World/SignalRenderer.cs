// SignalRenderer — renders signal posts along the route with live lamp colours.
// Uses instanced signal post meshes with dynamic lamp materials that change
// to reflect the current signal aspect (green/yellow/red/off).

using UnityEngine;
using BharatRailSim.Simulation;

namespace BharatRailSim.World
{
    public class SignalRenderer : MonoBehaviour
    {
        [Header("Prefabs")]
        public GameObject signalPostPrefab;  // post + 3 lamp positions

        [Header("Lamp Materials")]
        public Material lampRed;
        public Material lampYellow;
        public Material lampGreen;
        public Material lampOff;

        [Header("Placement")]
        public float lateralOffset = 3f;     // metres from track centre (left side)
        public float postHeight = 7f;        // signal post height

        // Runtime
        private Route route;
        private Signal[] signals;
        private SignalInstance[] instances;

        private struct SignalInstance
        {
            public GameObject go;
            public Renderer[] lamps; // top, middle, bottom
            public float s;
        }

        public void Build(Route route, Signal[] signals)
        {
            this.route = route;
            this.signals = signals;
            Clear();

            if (signals == null) return;
            instances = new SignalInstance[signals.Length];

            for (int i = 0; i < signals.Length; i++)
            {
                var sig = signals[i];
                var sample = route.Sample(sig.s);

                Vector3 pos = new(
                    sample.x + sample.lx * lateralOffset,
                    sample.y,
                    sample.z + sample.lz * lateralOffset);
                Quaternion rot = Quaternion.Euler(0f, -sample.heading * Mathf.Rad2Deg + 90f, 0f);

                GameObject go = null;
                Renderer[] lamps = null;

                if (signalPostPrefab != null)
                {
                    go = Instantiate(signalPostPrefab, pos, rot, transform);
                    go.name = $"Signal_{sig.name ?? i.ToString()}";

                    // Find lamp renderers by naming convention: Lamp_Top, Lamp_Mid, Lamp_Bot
                    var top = go.transform.Find("Lamp_Top");
                    var mid = go.transform.Find("Lamp_Mid");
                    var bot = go.transform.Find("Lamp_Bot");

                    lamps = new Renderer[3];
                    if (top != null) lamps[0] = top.GetComponent<Renderer>();
                    if (mid != null) lamps[1] = mid.GetComponent<Renderer>();
                    if (bot != null) lamps[2] = bot.GetComponent<Renderer>();
                }

                instances[i] = new SignalInstance { go = go, lamps = lamps, s = sig.s };
            }
        }

        public void Clear()
        {
            if (instances != null)
            {
                foreach (var inst in instances)
                    if (inst.go != null) Destroy(inst.go);
            }
            instances = null;
        }

        /// <summary>
        /// Update lamp colours from live signal state. Called periodically (~5 Hz).
        /// </summary>
        public void UpdateLamps(Signal[] signalState)
        {
            if (instances == null || signalState == null) return;

            for (int i = 0; i < instances.Length && i < signalState.Length; i++)
            {
                var lamps = instances[i].lamps;
                if (lamps == null) continue;

                string aspect = signalState[i].aspect;
                SetAspect(lamps, aspect);
            }
        }

        private void SetAspect(Renderer[] lamps, string aspect)
        {
            // MACLS aspects: G (green), YY (double yellow), Y (yellow), R (red)
            Material top, mid, bot;

            switch (aspect)
            {
                case Aspect.GREEN:
                    top = lampOff; mid = lampOff; bot = lampGreen;
                    break;
                case Aspect.YY:
                    top = lampYellow; mid = lampYellow; bot = lampOff;
                    break;
                case Aspect.YELLOW:
                    top = lampOff; mid = lampYellow; bot = lampOff;
                    break;
                case Aspect.RED:
                    top = lampRed; mid = lampOff; bot = lampOff;
                    break;
                default: // off
                    top = lampOff; mid = lampOff; bot = lampOff;
                    break;
            }

            if (lamps[0] != null) lamps[0].sharedMaterial = top;
            if (lamps[1] != null) lamps[1].sharedMaterial = mid;
            if (lamps[2] != null) lamps[2].sharedMaterial = bot;
        }

        /// <summary>
        /// Cull signal posts by camera distance.
        /// </summary>
        public void CullByDistance(float cameraS, float viewDistance)
        {
            if (instances == null) return;
            for (int i = 0; i < instances.Length; i++)
            {
                if (instances[i].go == null) continue;
                float dist = Mathf.Abs(instances[i].s - cameraS);
                instances[i].go.SetActive(dist < viewDistance);
            }
        }
    }
}
