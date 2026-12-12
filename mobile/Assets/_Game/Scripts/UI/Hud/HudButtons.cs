// HudButtons — touch buttons for the driving HUD. Each one captures its own pointer (UI Toolkit pointer
// capture is per pointerId), so the horn, the power lever and the brake handle work with different fingers
// at the same time; the mouse works the same way on the Mac build.
//   HudButton           tap (fires on pointer down, the fastest feel on a phone) or hold (IsDown while pressed)
//   HudLongPressButton  fires once after being held for HoldSeconds; a ring fills while it is held

using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Hud
{
    public class HudButton : VisualElement
    {
        public const string HitClass = "hud-hit"; // DrivingHUD.IsOverControl looks for this class

        public readonly HudIcon icon;
        public readonly Label label;
        public event Action Pressed;   // pointer down
        public event Action Released;  // pointer up / cancelled / capture lost
        private int pointerId = -1;

        public bool IsDown => pointerId >= 0;

        public HudButton(string text, HudIconKind iconKind, float iconSize, params string[] classes)
        {
            AddToClassList("hud-btn");
            AddToClassList(HitClass);
            foreach (var c in classes) AddToClassList(c);
            pickingMode = PickingMode.Position;
            if (iconKind != HudIconKind.None)
            {
                icon = new HudIcon(iconKind, iconSize);
                Add(icon);
            }
            if (text != null)
            {
                label = new Label(text) { pickingMode = PickingMode.Ignore };
                label.AddToClassList("hud-btn__label");
                Add(label);
            }
            RegisterCallback<PointerDownEvent>(OnDown);
            RegisterCallback<PointerUpEvent>(OnUp);
            RegisterCallback<PointerCancelEvent>(OnCancel);
            RegisterCallback<PointerCaptureOutEvent>(OnCaptureOut);
        }

        private void OnDown(PointerDownEvent e)
        {
            if (pointerId >= 0) return; // already held by another finger
            pointerId = e.pointerId;
            this.CapturePointer(pointerId);
            AddToClassList("is-down");
            e.StopPropagation();
            OnPress();
            Pressed?.Invoke();
        }

        private void OnUp(PointerUpEvent e)
        {
            if (e.pointerId != pointerId) return;
            e.StopPropagation();
            End();
        }

        private void OnCancel(PointerCancelEvent e)
        {
            if (e.pointerId == pointerId) End();
        }

        private void OnCaptureOut(PointerCaptureOutEvent e)
        {
            if (pointerId >= 0) End();
        }

        /// <summary>Let go (also used when the HUD hides or the game pauses).</summary>
        public void End()
        {
            if (pointerId < 0) return;
            int id = pointerId;
            pointerId = -1;
            if (this.HasPointerCapture(id)) this.ReleasePointer(id);
            RemoveFromClassList("is-down");
            OnRelease();
            Released?.Invoke();
        }

        protected virtual void OnPress() { }
        protected virtual void OnRelease() { }
    }

    /// <summary>Press and hold to fire (emergency brake): a ring fills round the button, firing when full.</summary>
    public class HudLongPressButton : HudButton
    {
        public float HoldSeconds = 0.4f;
        public event Action Fired;
        private float held = -1f; // seconds held, -1 = not pressed
        private bool fired;
        private float shown = -1f;

        public HudLongPressButton(string text, HudIconKind iconKind, float iconSize, params string[] classes)
            : base(text, iconKind, iconSize, classes)
        {
            generateVisualContent += DrawRing;
        }

        protected override void OnPress() { held = 0f; fired = false; }
        protected override void OnRelease() { held = -1f; MarkDirtyRepaint(); }

        /// <summary>Called every frame by the HUD (unscaled time, so it also works while paused).</summary>
        public void Tick(float dt)
        {
            if (held < 0f) return;
            held += dt;
            if (!fired && held >= HoldSeconds)
            {
                fired = true;
                Fired?.Invoke();
            }
            float f = Mathf.Clamp01(held / HoldSeconds);
            if (Mathf.Abs(f - shown) > 0.01f) { shown = f; MarkDirtyRepaint(); }
        }

        private void DrawRing(MeshGenerationContext mgc)
        {
            if (held < 0f) return;
            var r = new Rect(Vector2.zero, layout.size); // whole button, not the padded content box
            float f = Mathf.Clamp01(held / HoldSeconds);
            var p = mgc.painter2D;
            p.lineWidth = 4f;
            p.lineCap = LineCap.Round;
            p.strokeColor = fired ? Color.white : HudColors.WithAlpha(Color.white, 0.9f);
            Vector2 c = r.center;
            float rad = Mathf.Min(r.width, r.height) * 0.5f - 3f;
            p.BeginPath();
            p.Arc(c, rad, Angle.Degrees(-90f), Angle.Degrees(-90f + 360f * Mathf.Max(0.01f, f)));
            p.Stroke();
        }
    }
}
