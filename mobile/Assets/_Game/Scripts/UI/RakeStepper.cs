// RakeStepper — the − / + picker for the number of coaches (passenger) or wagons (goods) in the player's train.
// Port of web/src/ui/RakeLengthStepper.jsx, sized for a thumb (48-unit buttons). Limits: web RAKE_LIMITS through
// ConfigLoader.RakeLimits. A trainset (Vande Bharat) has a fixed length: the value is shown, the buttons are off.
// Holding a button repeats (40 wagons would be a lot of taps).

using System;
using BharatRailSim.Core;
using BharatRailSim.UI.Hud;
using UnityEngine.UIElements;

namespace BharatRailSim.UI
{
    public sealed class RakeStepper : VisualElement
    {
        public event Action Changed;

        private readonly GameSettings settings;
        private readonly UiButton minus, plus, reset;
        private readonly Label value, unit, hint;
        private IVisualElementScheduledItem repeat;
        private int held;

        public RakeStepper(GameSettings settings)
        {
            this.settings = settings;
            AddToClassList("ui-stepper");
            minus = Btn("−", -1);
            Add(minus);
            var mid = UiKit.El("ui-stepper__mid", this);
            value = UiKit.Text("", "ui-stepper__value", mid);
            unit = UiKit.Text("", "ui-stepper__unit", mid);
            plus = Btn("+", 1);
            Add(plus);
            hint = UiKit.Text("", "ui-stepper__hint", this);
            reset = new UiButton("Reset", HudIconKind.None, 0f, "ui-stepper__reset");
            reset.Clicked += () => { ConfigLoader.SetRakeCount(settings, 0); Refresh(); Changed?.Invoke(); };
            Add(reset);
            Refresh();
        }

        private UiButton Btn(string label, int dir)
        {
            var b = new UiButton(label, HudIconKind.None, 0f, "ui-stepper__btn");
            b.RegisterCallback<PointerDownEvent>(_ =>
            {
                held = 0;
                repeat?.Pause();
                repeat = b.schedule.Execute(() => { held++; Step(dir); }).StartingIn(450).Every(90);
            }, TrickleDown.TrickleDown);
            EventCallback<EventBase> stop = _ => repeat?.Pause();
            b.RegisterCallback<PointerUpEvent>(e => stop(e), TrickleDown.TrickleDown);
            b.RegisterCallback<PointerCancelEvent>(e => stop(e), TrickleDown.TrickleDown);
            b.RegisterCallback<PointerCaptureOutEvent>(e => stop(e), TrickleDown.TrickleDown);
            b.RegisterCallback<DetachFromPanelEvent>(e => stop(e));
            b.Clicked += () => { if (held == 0) Step(dir); };
            return b;
        }

        internal void Step(int dir)
        {
            if (!ConfigLoader.RakeLimits(settings.coachLivery, out int min, out int max)) return;
            int n = ConfigLoader.RakeCount(settings.coachLivery, settings);
            int v = Math.Min(max, Math.Max(min, n + dir));
            if (v == n) { repeat?.Pause(); return; }
            ConfigLoader.SetRakeCount(settings, v);
            Refresh();
            Changed?.Invoke();
        }

        /// <summary>Show the chosen consist's length (call when the consist changes).</summary>
        public void Refresh()
        {
            string id = settings.coachLivery;
            bool free = ConfigLoader.RakeLimits(id, out int min, out int max);
            int n = ConfigLoader.RakeCount(id, settings);
            var c = ConfigLoader.ConsistFor(id);
            bool goods = ConfigLoader.RakeKind(id) == "freight";
            // a trainset counts its two driving cars too
            UiKit.SetText(value, (free || c == null || string.IsNullOrEmpty(c.rearCab) ? n : n + 2).ToString());
            UiKit.SetText(unit, !free ? "cars (fixed)" : goods ? "wagons" : "coaches");
            minus.EnableInClassList("is-disabled", !free || n <= min);
            plus.EnableInClassList("is-disabled", !free || n >= max);
            UiKit.SetText(hint, free ? $"{min}–{max}" : "");
            reset.style.display = free && c != null && n != c.count ? DisplayStyle.Flex : DisplayStyle.None;
        }
    }
}
