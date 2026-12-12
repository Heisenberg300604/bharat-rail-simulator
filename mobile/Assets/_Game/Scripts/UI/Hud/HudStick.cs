// HudStick — a virtual thumb stick (drone Fly, photo mode): touch anywhere on it and drag; the knob follows the
// finger inside the ring and Value is the offset (x right, y UP = forward), length ≤ 1. Let go and it springs back
// to the centre. It captures its own pointer, so the levers and the horn keep working with other fingers.
//
// HudSlider — a horizontal slider for one number (photo mode lens): drag along it or tap a point.

using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Hud
{
    public class HudStick : VisualElement
    {
        private const float DeadZone = 0.08f;
        private int pointerId = -1;
        private Vector2 knob;   // -1..1, panel y down
        public string Caption;

        /// <summary>x = right (+), y = forward / up (+); zero while untouched.</summary>
        public Vector2 Value
        {
            get
            {
                float m = knob.magnitude;
                if (m < DeadZone) return Vector2.zero;
                // rescale past the dead zone so the edge is still 1
                Vector2 v = knob / m * Mathf.Clamp01((m - DeadZone) / (1f - DeadZone));
                return new Vector2(v.x, -v.y);
            }
        }

        public bool Held => pointerId >= 0;

        public HudStick(params string[] classes)
        {
            AddToClassList("hud-stick");
            AddToClassList(HudButton.HitClass);
            foreach (var c in classes) AddToClassList(c);
            pickingMode = PickingMode.Position;
            generateVisualContent += Draw;
            RegisterCallback<PointerDownEvent>(OnDown);
            RegisterCallback<PointerMoveEvent>(OnMove);
            RegisterCallback<PointerUpEvent>(OnUp);
            RegisterCallback<PointerCancelEvent>(e => { if (e.pointerId == pointerId) End(); });
            RegisterCallback<PointerCaptureOutEvent>(_ => { if (pointerId >= 0) End(); });
        }

        private float Radius => Mathf.Max(1f, Mathf.Min(layout.width, layout.height) * 0.5f - KnobR * 0.5f);
        private float KnobR => Mathf.Min(layout.width, layout.height) * 0.22f;

        private void Set(Vector2 local)
        {
            Vector2 c = new Vector2(layout.width, layout.height) * 0.5f;
            Vector2 v = (local - c) / Radius;
            if (v.sqrMagnitude > 1f) v.Normalize();
            knob = v;
            MarkDirtyRepaint();
        }

        private void OnDown(PointerDownEvent e)
        {
            if (pointerId >= 0) return;
            pointerId = e.pointerId;
            this.CapturePointer(pointerId);
            AddToClassList("is-down");
            Set(e.localPosition);
            e.StopPropagation();
        }

        private void OnMove(PointerMoveEvent e)
        {
            if (e.pointerId != pointerId) return;
            Set(e.localPosition);
            e.StopPropagation();
        }

        private void OnUp(PointerUpEvent e)
        {
            if (e.pointerId != pointerId) return;
            e.StopPropagation();
            End();
        }

        /// <summary>Let go (also when the HUD hides).</summary>
        public void End()
        {
            if (pointerId >= 0 && this.HasPointerCapture(pointerId)) this.ReleasePointer(pointerId);
            pointerId = -1;
            knob = Vector2.zero;
            RemoveFromClassList("is-down");
            MarkDirtyRepaint();
        }

        /// <summary>Self-test: hold the knob at v (x right, y forward), or let go with zero.</summary>
        public void Simulate(Vector2 v)
        {
            knob = new Vector2(v.x, -v.y);
            if (knob.sqrMagnitude > 1f) knob.Normalize();
            MarkDirtyRepaint();
        }

        private void Draw(MeshGenerationContext mgc)
        {
            var p = mgc.painter2D;
            float w = layout.width, h = layout.height;
            if (w <= 0f || h <= 0f) return;
            Vector2 c = new Vector2(w, h) * 0.5f;
            float outer = Mathf.Min(w, h) * 0.5f - 1.5f;
            // ring + faint cross
            p.fillColor = new Color(0.04f, 0.055f, 0.08f, 0.55f);
            p.BeginPath(); p.Arc(c, outer, Angle.Degrees(0f), Angle.Degrees(360f)); p.ClosePath(); p.Fill();
            p.strokeColor = Held ? HudColors.WithAlpha(HudColors.Accent, 0.9f) : new Color(1f, 1f, 1f, 0.28f);
            p.lineWidth = 2f;
            p.BeginPath(); p.Arc(c, outer, Angle.Degrees(0f), Angle.Degrees(360f)); p.ClosePath(); p.Stroke();
            p.strokeColor = new Color(1f, 1f, 1f, 0.12f);
            p.lineWidth = 1.5f;
            HudDraw.Line(p, c + new Vector2(0f, -outer * 0.62f), c + new Vector2(0f, outer * 0.62f));
            HudDraw.Line(p, c + new Vector2(-outer * 0.62f, 0f), c + new Vector2(outer * 0.62f, 0f));
            // direction ticks
            p.fillColor = new Color(1f, 1f, 1f, 0.45f);
            float a = outer * 0.84f, t = 5f;
            Tri(p, c + new Vector2(0f, -a), new Vector2(0f, -1f), t);
            Tri(p, c + new Vector2(0f, a), new Vector2(0f, 1f), t);
            Tri(p, c + new Vector2(-a, 0f), new Vector2(-1f, 0f), t);
            Tri(p, c + new Vector2(a, 0f), new Vector2(1f, 0f), t);
            // knob
            Vector2 k = c + knob * Radius;
            HudDraw.FillCircle(p, k, KnobR, Held ? HudColors.Accent : HudColors.Thumb);
            HudDraw.FillCircle(p, k, KnobR * 0.42f, HudColors.ThumbGrip);
        }

        private static void Tri(Painter2D p, Vector2 tip, Vector2 dir, float s)
        {
            Vector2 side = new Vector2(-dir.y, dir.x);
            p.BeginPath();
            p.MoveTo(tip);
            p.LineTo(tip - dir * s * 1.3f + side * s);
            p.LineTo(tip - dir * s * 1.3f - side * s);
            p.ClosePath();
            p.Fill();
        }
    }

    public class HudSlider : VisualElement
    {
        private readonly float min, max, step;
        private float value;
        private int pointerId = -1;
        private readonly VisualElement track, fill, thumb;
        public event Action<float> Changed;

        public float Value => value;

        public HudSlider(float min, float max, float step, float value, string cls = null)
        {
            this.min = min; this.max = max; this.step = step;
            AddToClassList("hud-slider");
            AddToClassList(HudButton.HitClass);
            if (cls != null) AddToClassList(cls);
            pickingMode = PickingMode.Position;
            track = UiKit.El("hud-slider__track", this);
            fill = UiKit.El("hud-slider__fill", track);
            thumb = UiKit.El("hud-slider__thumb", this);
            RegisterCallback<PointerDownEvent>(e =>
            {
                if (pointerId >= 0) return;
                pointerId = e.pointerId;
                this.CapturePointer(pointerId);
                AddToClassList("is-down");
                FromX(e.localPosition.x);
                e.StopPropagation();
            });
            RegisterCallback<PointerMoveEvent>(e => { if (e.pointerId == pointerId) { FromX(e.localPosition.x); e.StopPropagation(); } });
            RegisterCallback<PointerUpEvent>(e => { if (e.pointerId == pointerId) { End(); e.StopPropagation(); } });
            RegisterCallback<PointerCaptureOutEvent>(_ => End());
            RegisterCallback<GeometryChangedEvent>(_ => Place());
            SetValue(value, false);
        }

        private void End()
        {
            if (pointerId >= 0 && this.HasPointerCapture(pointerId)) this.ReleasePointer(pointerId);
            pointerId = -1;
            RemoveFromClassList("is-down");
        }

        private const float Inset = 14f; // half the thumb: the ends of the track are reachable

        private void FromX(float x)
        {
            float w = Mathf.Max(1f, layout.width - Inset * 2f);
            float f = Mathf.Clamp01((x - Inset) / w);
            SetValue(min + f * (max - min), true);
        }

        public void SetValue(float v, bool notify)
        {
            if (step > 0f) v = Mathf.Round(v / step) * step;
            v = Mathf.Clamp(v, min, max);
            if (Mathf.Approximately(v, value) && notify) return;
            value = v;
            Place();
            if (notify) Changed?.Invoke(v);
        }

        private void Place()
        {
            float f = max > min ? (value - min) / (max - min) : 0f;
            float w = Mathf.Max(0f, layout.width - Inset * 2f);
            thumb.style.left = Inset + f * w - Inset;
            fill.style.width = new Length(f * 100f, LengthUnit.Percent);
        }
    }
}
