// HudSignalHead — a small Indian Railways MACLS signal head for the top bar: four lamps, top to bottom
// yellow / green / yellow / red (web SignalMastCard). "yy" (Attention) lights both yellows.

using BharatRailSim.Simulation;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Hud
{
    public class HudSignalHead : VisualElement
    {
        private string aspect;

        public HudSignalHead()
        {
            pickingMode = PickingMode.Ignore;
            AddToClassList("sig-head");
            generateVisualContent += Draw;
        }

        public void SetAspect(string a)
        {
            if (a == aspect) return;
            aspect = a;
            MarkDirtyRepaint();
        }

        public static Color AspectColor(string a) => a switch
        {
            Aspect.RED => new Color32(0xff, 0x3b, 0x4e, 0xff),
            Aspect.YELLOW => new Color32(0xfb, 0xbf, 0x24, 0xff),
            Aspect.YY => new Color32(0xfb, 0xbf, 0x24, 0xff),
            Aspect.GREEN => new Color32(0x2b, 0xe8, 0x86, 0xff),
            _ => HudColors.Muted,
        };

        private void Draw(MeshGenerationContext mgc)
        {
            var p = mgc.painter2D;
            var r = contentRect;
            HudDraw.FillRounded(p, r, r.width * 0.5f, new Color32(0x0b, 0x0d, 0x11, 0xf0));
            HudDraw.StrokeRounded(p, r, r.width * 0.5f, new Color(1f, 1f, 1f, 0.55f), 1.5f);

            Color yOff = new Color32(0x3e, 0x2a, 0x06, 0xff), gOff = new Color32(0x07, 0x2e, 0x1e, 0xff), rOff = new Color32(0x3b, 0x09, 0x0d, 0xff);
            bool top = aspect == Aspect.YY;
            bool green = aspect == Aspect.GREEN;
            bool yellow = aspect == Aspect.YELLOW || aspect == Aspect.YY;
            bool red = aspect == Aspect.RED;

            float lampR = Mathf.Min(r.width * 0.32f, r.height / 11f);
            float step = (r.height - 8f * lampR) / 4f; // gap between lamps (half a gap at each end)
            float cx = r.center.x;
            float y = r.yMin + step * 0.5f + lampR;
            Lamp(p, new Vector2(cx, y), lampR, top, AspectColor(Aspect.YELLOW), yOff); y += 2f * lampR + step;
            Lamp(p, new Vector2(cx, y), lampR, green, AspectColor(Aspect.GREEN), gOff); y += 2f * lampR + step;
            Lamp(p, new Vector2(cx, y), lampR, yellow, AspectColor(Aspect.YELLOW), yOff); y += 2f * lampR + step;
            Lamp(p, new Vector2(cx, y), lampR, red, AspectColor(Aspect.RED), rOff);
        }

        private static void Lamp(Painter2D p, Vector2 c, float r, bool on, Color lit, Color off)
        {
            if (on)
            {
                HudDraw.FillCircle(p, c, r * 1.75f, HudColors.WithAlpha(lit, 0.22f)); // halo
                HudDraw.FillCircle(p, c, r, lit);
                HudDraw.FillCircle(p, c + new Vector2(-r * 0.3f, -r * 0.3f), r * 0.35f, new Color(1f, 1f, 1f, 0.75f));
            }
            else HudDraw.FillCircle(p, c, r, off);
        }
    }
}
