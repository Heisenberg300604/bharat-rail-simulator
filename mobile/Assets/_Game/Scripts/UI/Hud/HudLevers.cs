// HudLevers — the two driving levers of the touch HUD, drawn with Painter2D.
//
// PowerLever (TE/BE): drag the thumb to set a TARGET from -1 (full regenerative braking) to +1 (full
//   traction). The simulation's lever only moves while W/S is held (TrainSimulation.StepTrain, leverRate per
//   second), so DrivingHUD holds leverUp/leverDown until the real lever reaches the target. The real lever is
//   drawn as a fill from the 0 line, so the player sees it catch up with the thumb. The drag is relative (a
//   touch never jumps the lever) and the thumb clicks into the 0 ("off") detent.
//
// CombinedLever (Trainee, mobile CLAUDE.md §6): one handle for both. Up from the middle = power (TE target 0..1),
//   down = brake: the first fifth regen only, then regen + the A9 air brake together (blended, gentle on the
//   passengers), and an Emergency gate at the very bottom that behaves like the A9's. DrivingHUD turns its value into
//   the same held flags as the two levers (leverUp/Down towards the TE/BE target, brakeApply/Release towards an A9
//   handle target).
//
// BrakeHandle (A9): detents Release / Lap / Service / Emergency, top to bottom. Release holds brakeRelease, Lap
//   holds nothing, Service holds brakeApply, Emergency fires the emergency brake once. The handle stays where the
//   thumb leaves it (snapping to the nearest of Release / Lap / Service). Past Service the handle resists (moves
//   at 30 % of the finger) and only drops into Emergency when the finger reaches the very bottom, so it cannot
//   happen by accident; a short tap on a detent label moves the handle there (never to Emergency).

using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Hud
{
    public enum A9Detent { Release, Lap, Service, Emergency }

    /// <summary>Shared frame: header label, a drawn track with tick labels down its left side, footer label.</summary>
    public abstract class HudLeverBase : VisualElement
    {
        protected const float Pad = 13f;        // track inset top/bottom (half the thumb + a margin)
        protected const float LabelCol = 23f;   // tick label column on the left of the track
        protected const float ThumbW = 34f, ThumbH = 22f; // drawn size; the touch area is the whole lever (>= 48 units)

        public readonly Label header, footer;
        protected readonly VisualElement track;
        protected int pointerId = -1;
        protected float startY, startValue, downTime;
        protected bool moved;

        protected HudLeverBase(string title, string extraClass)
        {
            AddToClassList("lever");
            AddToClassList(extraClass);
            AddToClassList(HudButton.HitClass);
            pickingMode = PickingMode.Position;

            header = new Label(title) { pickingMode = PickingMode.Ignore };
            header.AddToClassList("lever__header");
            track = new VisualElement { pickingMode = PickingMode.Ignore };
            track.AddToClassList("lever__track");
            track.generateVisualContent += Draw;
            track.RegisterCallback<GeometryChangedEvent>(_ => PlaceTickLabels());
            footer = new Label("") { pickingMode = PickingMode.Ignore };
            footer.AddToClassList("lever__footer");
            Add(header);
            Add(track);
            Add(footer);

            RegisterCallback<PointerDownEvent>(OnDown);
            RegisterCallback<PointerMoveEvent>(OnMove);
            RegisterCallback<PointerUpEvent>(OnUp);
            RegisterCallback<PointerCancelEvent>(e => { if (e.pointerId == pointerId) EndDrag(false, 0f); });
            RegisterCallback<PointerCaptureOutEvent>(_ => { if (pointerId >= 0) EndDrag(false, 0f); });
        }

        public bool Dragging => pointerId >= 0;
        protected float TrackH => Mathf.Max(1f, track.layout.height - 2f * Pad);
        protected float GrooveX => LabelCol + (track.layout.width - LabelCol) * 0.5f;

        protected Label TickLabel(string text, string cls = null)
        {
            var l = new Label(text) { pickingMode = PickingMode.Ignore };
            l.AddToClassList("lever__tick");
            if (cls != null) l.AddToClassList(cls);
            track.Add(l);
            return l;
        }

        protected static void PlaceLabel(Label l, float y)
        {
            l.style.top = y - 7f;
        }

        protected abstract void PlaceTickLabels();
        protected abstract void Draw(MeshGenerationContext mgc);
        protected abstract float CurrentValue { get; }
        protected abstract void DragTo(float trackDelta);
        protected abstract void EndDrag(bool tap, float localY);

        private float LocalY(IPointerEvent e) => track.WorldToLocal(e.position).y;

        private void OnDown(PointerDownEvent e)
        {
            if (pointerId >= 0) return;
            pointerId = e.pointerId;
            this.CapturePointer(pointerId);
            startY = LocalY(e);
            startValue = CurrentValue;
            downTime = Time.unscaledTime;
            moved = false;
            AddToClassList("is-dragging");
            track.MarkDirtyRepaint();
            e.StopPropagation();
        }

        private void OnMove(PointerMoveEvent e)
        {
            if (e.pointerId != pointerId) return;
            float y = LocalY(e);
            if (Mathf.Abs(y - startY) > 6f) moved = true;
            if (moved) DragTo((y - startY) / TrackH);
            e.StopPropagation();
        }

        private void OnUp(PointerUpEvent e)
        {
            if (e.pointerId != pointerId) return;
            bool tap = !moved && Time.unscaledTime - downTime < 0.35f;
            e.StopPropagation();
            EndDrag(tap, LocalY(e));
        }

        protected void ReleaseCapture()
        {
            if (pointerId < 0) return;
            int id = pointerId;
            pointerId = -1;
            if (this.HasPointerCapture(id)) this.ReleasePointer(id);
            RemoveFromClassList("is-dragging");
            track.MarkDirtyRepaint();
        }

        /// <summary>Let go of any finger (HUD hidden, game paused).</summary>
        public void Cancel() { if (pointerId >= 0) EndDrag(false, 0f); }

        protected void DrawThumb(Painter2D p, float y, Color border, Color fill)
        {
            float gx = GrooveX;
            float grow = Dragging ? 2f : 0f;
            var r = new Rect(gx - ThumbW * 0.5f - grow, y - ThumbH * 0.5f - grow, ThumbW + 2f * grow, ThumbH + 2f * grow);
            // soft shadow
            HudDraw.FillRounded(p, new Rect(r.x, r.y + 2f, r.width, r.height), 7f, new Color(0f, 0f, 0f, 0.35f));
            HudDraw.FillRounded(p, r, 7f, fill);
            HudDraw.StrokeRounded(p, r, 7f, border, 2f);
            p.strokeColor = HudColors.ThumbGrip;
            p.lineWidth = 2f;
            p.lineCap = LineCap.Round;
            for (int i = -1; i <= 1; i++)
                HudDraw.Line(p, new Vector2(gx - 8f, y + i * 4.5f), new Vector2(gx + 8f, y + i * 4.5f));
        }

        protected void DrawGroove(Painter2D p, float yTop, float yBottom)
        {
            float gx = GrooveX;
            var r = new Rect(gx - 8f, yTop, 16f, yBottom - yTop);
            HudDraw.FillRounded(p, r, 8f, HudColors.Groove);
            HudDraw.StrokeRounded(p, r, 8f, HudColors.GrooveLine, 1f);
        }
    }

    public class PowerLever : HudLeverBase
    {
        public const float ZeroSnap = 0.05f;
        public float Target { get; private set; }
        public float Actual { get; private set; }
        public event Action<float> TargetChanged;
        private readonly Label tTe, tZero, tBe;

        public PowerLever() : base("POWER", "lever--power")
        {
            tTe = TickLabel("TE", "lever__tick--te");
            tZero = TickLabel("0");
            tBe = TickLabel("BE", "lever__tick--be");
        }

        private float Y(float v) => Pad + (1f - (v + 1f) * 0.5f) * TrackH;

        protected override float CurrentValue => Target;

        protected override void PlaceTickLabels()
        {
            PlaceLabel(tTe, Y(1f));
            PlaceLabel(tZero, Y(0f));
            PlaceLabel(tBe, Y(-1f));
        }

        /// <summary>Set the target (drag, tests, or following the real lever when the HUD does not drive).</summary>
        public void SetTarget(float v)
        {
            v = Mathf.Clamp(v, -1f, 1f);
            if (Mathf.Abs(v) < 0.0005f) v = 0f;
            if (Mathf.Abs(v - Target) < 0.0005f) return;
            Target = v;
            track.MarkDirtyRepaint();
            TargetChanged?.Invoke(v);
        }

        public void SetActual(float v)
        {
            if (Mathf.Abs(v - Actual) < 0.002f && !(v == 0f && Actual != 0f)) return;
            Actual = v;
            track.MarkDirtyRepaint();
        }

        /// <summary>The thumb clicked into the 0 ("off") detent during a drag.</summary>
        public event Action Detent;

        protected override void DragTo(float trackDelta)
        {
            // full track = -1..+1, so one track height is a change of 2
            float v = startValue - trackDelta * 2f;
            if (Mathf.Abs(v) < ZeroSnap) v = 0f; // the "off" detent
            bool snapped = v == 0f && Target != 0f;
            SetTarget(v);
            if (snapped) Detent?.Invoke();
        }

        protected override void EndDrag(bool tap, float localY)
        {
            ReleaseCapture();
        }

        protected override void Draw(MeshGenerationContext mgc)
        {
            var p = mgc.painter2D;
            float gx = GrooveX;
            float y0 = Y(0f);
            DrawGroove(p, Y(1f) - 8f, Y(-1f) + 8f);

            // faint zone tints: traction above 0, regen below
            HudDraw.FillRounded(p, new Rect(gx - 7f, Y(1f) - 5f, 14f, y0 - Y(1f) + 5f), 7f, HudColors.WithAlpha(HudColors.Green, 0.08f));
            HudDraw.FillRounded(p, new Rect(gx - 7f, y0, 14f, Y(-1f) - y0 + 5f), 7f, HudColors.WithAlpha(HudColors.Sky, 0.08f));

            // ticks every 25 %
            p.lineWidth = 1.5f;
            p.lineCap = LineCap.Round;
            p.strokeColor = new Color(1f, 1f, 1f, 0.28f);
            for (int i = -4; i <= 4; i++)
            {
                if (i == 0) continue;
                float y = Y(i * 0.25f);
                HudDraw.Line(p, new Vector2(gx + 11f, y), new Vector2(gx + (i % 2 == 0 ? 17f : 14f), y));
            }

            // the real lever: a fill from the 0 line
            if (Mathf.Abs(Actual) > 0.004f)
            {
                float ya = Y(Actual);
                var fill = new Rect(gx - 4.5f, Mathf.Min(y0, ya), 9f, Mathf.Abs(ya - y0));
                HudDraw.FillRounded(p, fill, 4.5f, Actual > 0f ? HudColors.Green : HudColors.Sky);
            }

            // the 0 ("off") detent
            p.strokeColor = new Color(1f, 1f, 1f, 0.7f);
            p.lineWidth = 2f;
            HudDraw.Line(p, new Vector2(gx - 14f, y0), new Vector2(gx + 14f, y0));

            Color border = Target > 0.004f ? HudColors.Green : Target < -0.004f ? HudColors.Sky : HudColors.Muted;
            DrawThumb(p, Y(Target), border, HudColors.Thumb);
        }
    }

    public class BrakeHandle : HudLeverBase
    {
        // positions down the track (0 = top)
        private const float PosRelease = 0f, PosLap = 0.3f, PosService = 0.6f, PosEmergency = 1f;
        private const float Resist = 0.3f;        // handle travel per finger travel past Service
        private const float EmgTrigger = 0.97f;   // the finger must reach the very bottom
        private const float EmgLeave = 0.86f;     // drag up past this to leave Emergency

        public A9Detent Detent { get; private set; } = A9Detent.Lap;
        public event Action<A9Detent> DetentChanged;
        /// <summary>Fired once each time the handle drops into Emergency.</summary>
        public event Action EmergencyRequested;

        private float pos = PosLap;     // drawn position (0..1)
        private bool prompt;            // the brake pipe needs charging: make Release glow
        private float pulse;            // 0..1 glow phase while prompting
        private readonly Label[] ticks = new Label[4];

        public BrakeHandle() : base("BRAKE", "lever--brake")
        {
            ticks[0] = TickLabel("REL");
            ticks[1] = TickLabel("LAP");
            ticks[2] = TickLabel("SRV");
            ticks[3] = TickLabel("EMG", "lever__tick--emg");
            UpdateTickClasses();
        }

        private static float PosOf(A9Detent d) => d switch
        {
            A9Detent.Release => PosRelease,
            A9Detent.Lap => PosLap,
            A9Detent.Service => PosService,
            _ => PosEmergency,
        };

        private float Y(float f) => Pad + f * TrackH;

        protected override float CurrentValue => pos;

        protected override void PlaceTickLabels()
        {
            for (int i = 0; i < 4; i++) PlaceLabel(ticks[i], Y(PosOf((A9Detent)i)));
        }

        private static A9Detent Nearest(float f)
        {
            if (f < (PosRelease + PosLap) * 0.5f) return A9Detent.Release;
            if (f < (PosLap + PosService) * 0.5f) return A9Detent.Lap;
            return A9Detent.Service;
        }

        /// <summary>Put the handle in a detent (tests, restart). Emergency fires the brake like a drag would.</summary>
        public void SetDetent(A9Detent d)
        {
            pos = PosOf(d);
            Apply(d);
            track.MarkDirtyRepaint();
        }

        private void Apply(A9Detent d)
        {
            if (d == Detent) return;
            Detent = d;
            UpdateTickClasses();
            DetentChanged?.Invoke(d);
            if (d == A9Detent.Emergency) EmergencyRequested?.Invoke();
        }

        public void SetPrompt(bool on, float phase)
        {
            on &= Detent != A9Detent.Release;
            phase = Mathf.Round(phase * 8f) / 8f; // a few glow steps: the track redraws ~15 times a second at most
            if (on == prompt && (!on || phase == pulse)) return;
            prompt = on;
            pulse = phase;
            ticks[0].EnableInClassList("is-prompt", on);
            track.MarkDirtyRepaint();
        }

        private void UpdateTickClasses()
        {
            for (int i = 0; i < 4; i++) ticks[i].EnableInClassList("is-active", (int)Detent == i);
        }

        protected override void DragTo(float trackDelta)
        {
            float raw = startValue + trackDelta;
            if (Detent == A9Detent.Emergency)
            {
                if (raw >= EmgLeave) { pos = PosEmergency; track.MarkDirtyRepaint(); return; }
                // pulled out of Emergency: carry on from Service as if the drag started there
                startY += (raw - startValue) * TrackH; // the finger's current y
                startValue = PosService;
                pos = PosService;
                Apply(A9Detent.Service);
                track.MarkDirtyRepaint();
                return;
            }
            raw = Mathf.Clamp01(raw);
            if (raw >= EmgTrigger)
            {
                pos = PosEmergency;
                Apply(A9Detent.Emergency);
            }
            else
            {
                pos = raw <= PosService ? raw : PosService + (raw - PosService) * Resist;
                Apply(Nearest(pos)); // the detents act as the handle passes them, like the real valve
            }
            track.MarkDirtyRepaint();
        }

        protected override void EndDrag(bool tap, float localY)
        {
            ReleaseCapture();
            if (tap)
            {
                float f = (localY - Pad) / TrackH;
                var d = Nearest(f);
                if (Mathf.Abs(f - PosOf(d)) < 0.13f && f < (PosService + PosEmergency) * 0.5f)
                {
                    SetDetent(d);
                    return;
                }
            }
            pos = PosOf(Detent); // snap into the detent
            track.MarkDirtyRepaint();
        }

        protected override void Draw(MeshGenerationContext mgc)
        {
            var p = mgc.painter2D;
            float gx = GrooveX;

            // groove from Release to just past Service, then the Emergency gate below it
            DrawGroove(p, Y(PosRelease) - 8f, Y(PosService + 0.1f));
            var emg = new Rect(gx - 10f, Y(0.86f), 20f, Y(PosEmergency) - Y(0.86f) + 8f);
            HudDraw.FillRounded(p, emg, 9f, HudColors.WithAlpha(HudColors.Red, Detent == A9Detent.Emergency ? 0.55f : 0.22f));
            HudDraw.StrokeRounded(p, emg, 9f, HudColors.WithAlpha(HudColors.Red, 0.7f), 1.5f);
            // dotted gate between Service and Emergency
            p.fillColor = new Color(1f, 1f, 1f, 0.22f);
            for (float f = PosService + 0.14f; f < 0.84f; f += 0.035f)
                HudDraw.FillCircle(p, new Vector2(gx, Y(f)), 1.4f, p.fillColor);

            // Release glows while the brake pipe needs charging
            if (prompt)
            {
                float a = 0.25f + 0.45f * pulse;
                var glow = new Rect(gx - 17f, Y(PosRelease) - 13f, 34f, 26f);
                HudDraw.FillRounded(p, glow, 10f, HudColors.WithAlpha(HudColors.Accent, a * 0.45f));
                HudDraw.StrokeRounded(p, glow, 10f, HudColors.WithAlpha(HudColors.Accent, a + 0.2f), 2f);
            }

            // detent notches
            p.lineWidth = 2f;
            p.lineCap = LineCap.Round;
            p.strokeColor = new Color(1f, 1f, 1f, 0.45f);
            HudDraw.Line(p, new Vector2(gx - 12f, Y(PosRelease)), new Vector2(gx + 12f, Y(PosRelease)));
            HudDraw.Line(p, new Vector2(gx - 12f, Y(PosLap)), new Vector2(gx + 12f, Y(PosLap)));
            HudDraw.Line(p, new Vector2(gx - 12f, Y(PosService)), new Vector2(gx + 12f, Y(PosService)));

            Color border = Detent switch
            {
                A9Detent.Release => HudColors.Green,
                A9Detent.Lap => HudColors.Muted,
                A9Detent.Service => HudColors.Amber,
                _ => HudColors.Red,
            };
            Color fill = Detent == A9Detent.Emergency ? new Color32(0xfc, 0xa5, 0xa5, 0xff) : (Color)HudColors.Thumb;
            DrawThumb(p, Y(pos), border, fill);
        }
    }

    public class CombinedLever : HudLeverBase
    {
        // positions down the track (0 = top): full power, 0, full brake, the emergency gate
        private const float PosZero = 0.46f, PosFull = 0.84f, PosEmergency = 1f;
        private const float Resist = 0.3f, EmgTrigger = 0.97f, EmgLeave = 0.9f;
        public const float ZeroSnap = 0.05f;
        /// <summary>Brake travel that is regen only before the air brake joins in.</summary>
        public const float RegenOnly = 0.2f;

        /// <summary>-1 (full brake) .. 0 (coast) .. +1 (full power).</summary>
        public float Value { get; private set; }
        public bool Emergency { get; private set; }
        public event Action EmergencyRequested;
        /// <summary>Clicked into 0, into full brake, or out of the emergency gate.</summary>
        public event Action Detent;

        private float pos = PosZero;
        private float actualLever, actualBrake;
        private bool prompt;
        private float pulse;
        private readonly Label tPower, tZero, tBrake, tEmg;

        public CombinedLever() : base("DRIVE", "lever--combined")
        {
            tPower = TickLabel("TE", "lever__tick--te");
            tZero = TickLabel("0");
            tBrake = TickLabel("BRK", "lever__tick--brk");
            tEmg = TickLabel("EMG", "lever__tick--emg");
        }

        private float Y(float f) => Pad + f * TrackH;
        private static float PosOf(float v) => v >= 0f ? PosZero * (1f - v) : PosZero + (PosFull - PosZero) * Mathf.Min(1f, -v);

        /// <summary>The TE/BE lever target: power above 0, regen below.</summary>
        public float LeverTarget => Emergency ? 0f : Value;

        /// <summary>The A9 handle target: 0 above 0 and in the regen-only band, then up to full service.</summary>
        public float BrakeTarget => Emergency ? 1f : Value >= 0f ? 0f : Mathf.Clamp01((-Value - RegenOnly) / (1f - RegenOnly));

        protected override float CurrentValue => pos;

        protected override void PlaceTickLabels()
        {
            PlaceLabel(tPower, Y(0f));
            PlaceLabel(tZero, Y(PosZero));
            PlaceLabel(tBrake, Y(PosFull));
            PlaceLabel(tEmg, Y(PosEmergency));
        }

        /// <summary>Set the value (tests, following Kavach): leaves the emergency gate.</summary>
        public void SetValue(float v)
        {
            v = Mathf.Clamp(v, -1f, 1f);
            if (Mathf.Abs(v) < 0.0005f) v = 0f;
            Emergency = false;
            Value = v;
            pos = PosOf(v);
            UpdateTicks();
            track.MarkDirtyRepaint();
        }

        public void SetActual(float lever, float brake)
        {
            if (Mathf.Abs(lever - actualLever) < 0.002f && Mathf.Abs(brake - actualBrake) < 0.004f) return;
            actualLever = lever;
            actualBrake = brake;
            track.MarkDirtyRepaint();
        }

        public void SetPrompt(bool on, float phase)
        {
            on &= Value < 0f || Emergency;
            phase = Mathf.Round(phase * 8f) / 8f;
            if (on == prompt && (!on || phase == pulse)) return;
            prompt = on;
            pulse = phase;
            tZero.EnableInClassList("is-prompt", on);
            track.MarkDirtyRepaint();
        }

        private void UpdateTicks()
        {
            tPower.EnableInClassList("is-active", !Emergency && Value > 0f);
            tZero.EnableInClassList("is-active", !Emergency && Value == 0f);
            tBrake.EnableInClassList("is-active", !Emergency && Value < 0f);
            tEmg.EnableInClassList("is-active", Emergency);
        }

        protected override void DragTo(float trackDelta)
        {
            float raw = startValue + trackDelta;
            if (Emergency)
            {
                if (raw >= EmgLeave) { pos = PosEmergency; track.MarkDirtyRepaint(); return; }
                // pulled out of the gate: carry on from full brake as if the drag started there
                startY += (raw - startValue) * TrackH;
                startValue = PosFull;
                Emergency = false;
                Value = -1f;
                pos = PosFull;
                UpdateTicks();
                Detent?.Invoke();
                track.MarkDirtyRepaint();
                return;
            }
            raw = Mathf.Clamp01(raw);
            if (raw >= EmgTrigger)
            {
                pos = PosEmergency;
                Emergency = true;
                Value = -1f;
                UpdateTicks();
                EmergencyRequested?.Invoke();
                track.MarkDirtyRepaint();
                return;
            }
            float before = Value;
            pos = raw <= PosFull ? raw : PosFull + (raw - PosFull) * Resist;
            float f = Mathf.Min(pos, PosFull);
            float v = f <= PosZero ? 1f - f / PosZero : -(f - PosZero) / (PosFull - PosZero);
            if (Mathf.Abs(v) < ZeroSnap) v = 0f; // the coast detent
            Value = v;
            if ((v == 0f && before != 0f) || (v == -1f && before != -1f)) Detent?.Invoke();
            UpdateTicks();
            track.MarkDirtyRepaint();
        }

        protected override void EndDrag(bool tap, float localY)
        {
            ReleaseCapture();
            if (!Emergency) pos = PosOf(Value); // snap off the resisting band
            track.MarkDirtyRepaint();
        }

        protected override void Draw(MeshGenerationContext mgc)
        {
            var p = mgc.painter2D;
            float gx = GrooveX;
            float y0 = Y(PosZero), yTop = Y(0f), yFull = Y(PosFull);
            DrawGroove(p, yTop - 8f, yFull + 8f);
            HudDraw.FillRounded(p, new Rect(gx - 7f, yTop - 5f, 14f, y0 - yTop + 5f), 7f, HudColors.WithAlpha(HudColors.Green, 0.09f));
            HudDraw.FillRounded(p, new Rect(gx - 7f, y0, 14f, yFull - y0 + 5f), 7f, HudColors.WithAlpha(HudColors.Amber, 0.09f));

            // the emergency gate
            var emg = new Rect(gx - 10f, Y(0.9f), 20f, Y(PosEmergency) - Y(0.9f) + 8f);
            HudDraw.FillRounded(p, emg, 9f, HudColors.WithAlpha(HudColors.Red, Emergency ? 0.55f : 0.22f));
            HudDraw.StrokeRounded(p, emg, 9f, HudColors.WithAlpha(HudColors.Red, 0.7f), 1.5f);

            // ticks every 25 % of each half
            p.lineWidth = 1.5f;
            p.lineCap = LineCap.Round;
            p.strokeColor = new Color(1f, 1f, 1f, 0.28f);
            for (int i = 1; i <= 3; i++)
            {
                float yp = Y(PosZero * (1f - i * 0.25f)), yb = Y(PosZero + (PosFull - PosZero) * i * 0.25f);
                HudDraw.Line(p, new Vector2(gx + 11f, yp), new Vector2(gx + (i == 2 ? 17f : 14f), yp));
                HudDraw.Line(p, new Vector2(gx + 11f, yb), new Vector2(gx + (i == 2 ? 17f : 14f), yb));
            }
            // where the air brake joins in
            float ya = Y(PosZero + (PosFull - PosZero) * RegenOnly);
            p.strokeColor = HudColors.WithAlpha(HudColors.Amber, 0.55f);
            HudDraw.Line(p, new Vector2(gx - 12f, ya), new Vector2(gx - 9f, ya));

            // what the train is doing: power (green) up from 0, regen (sky) and air brake (amber) down from 0
            if (actualLever > 0.004f)
            {
                float yl = Y(PosOf(actualLever));
                HudDraw.FillRounded(p, new Rect(gx - 4.5f, yl, 9f, y0 - yl), 4.5f, HudColors.Green);
            }
            else if (actualLever < -0.004f)
            {
                float yl = Y(PosOf(actualLever));
                HudDraw.FillRounded(p, new Rect(gx - 4.5f, y0, 4f, yl - y0), 2f, HudColors.Sky);
            }
            if (actualBrake > 0.004f)
            {
                float yb = Y(PosZero + (PosFull - PosZero) * (RegenOnly + (1f - RegenOnly) * actualBrake));
                HudDraw.FillRounded(p, new Rect(gx + 0.5f, y0, 4f, yb - y0), 2f, HudColors.Amber);
            }

            if (prompt)
            {
                float a = 0.25f + 0.45f * pulse;
                var glow = new Rect(gx - 17f, y0 - 13f, 34f, 26f);
                HudDraw.FillRounded(p, glow, 10f, HudColors.WithAlpha(HudColors.Accent, a * 0.45f));
                HudDraw.StrokeRounded(p, glow, 10f, HudColors.WithAlpha(HudColors.Accent, a + 0.2f), 2f);
            }

            // the 0 (coast) detent
            p.strokeColor = new Color(1f, 1f, 1f, 0.7f);
            p.lineWidth = 2f;
            HudDraw.Line(p, new Vector2(gx - 14f, y0), new Vector2(gx + 14f, y0));

            Color border = Emergency ? HudColors.Red : Value > 0.004f ? HudColors.Green : Value < -0.004f ? HudColors.Amber : HudColors.Muted;
            Color fill = Emergency ? new Color32(0xfc, 0xa5, 0xa5, 0xff) : (Color)HudColors.Thumb;
            DrawThumb(p, Y(pos), border, fill);
        }
    }
}
