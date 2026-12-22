// PauseMenu — the pause sheet of the driving HUD (web PauseMenu.jsx): a short list of actions over the dimmed,
// frozen scene. Every setting lives in the settings window (SettingsScreen, shared with the title screen).
//
//   Resume            back to the drive (also Android Back)
//   Settings          SettingsScreen in run mode; a new loco/rake offers a restart when it closes
//   Controls          the touch controls explained (the web's controls table, for fingers)
//   Credits           About / Credits (UI/CreditsScreen, shared with the title screen's About)
//   Camera            the HUD's camera picker over the paused scene (the view changes while paused)
//   Photo             photo mode (web 'Photo mode (P)'): UI/PhotoMode, the run stays frozen
//   Restart           drive the leg again from the start (asks first)
//   Quit to title     GameManager.QuitToTitle (asks first: the run is lost)
//
// DrivingHUD owns it: it builds one into its overlay and wires the actions; Open/Close follow GameScreen.Paused.

using System;
using BharatRailSim.Core;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI
{
    public sealed class PauseMenu
    {
        public event Action ResumeRequested, RestartRequested, CameraRequested, QuitRequested, PhotoRequested;

        private readonly VisualElement host, layer, panelSafe;
        private readonly Label eyebrow, title, sub;
        private VisualElement help;
        private VisualElement panel; // the menu sheet itself (hidden while the controls help covers it)
        private Action helpClose;
        private readonly Action backResume;
        internal UiButton resumeBtn, settingsBtn, controlsBtn, creditsBtn, cameraBtn, photoBtn, restartBtn, quitBtn;

        public bool IsOpen { get; private set; }
        public bool HelpOpen => help != null;
        public bool SettingsOpen { get; private set; }
        public bool CreditsOpen => CreditsScreen.Current != null && creditsOpen;
        private bool creditsOpen;

        /// <summary>Build (hidden) into host, normally the HUD's overlay.</summary>
        public PauseMenu(VisualElement host)
        {
            this.host = host;
            layer = UiKit.Layer(host, "pause-layer", "Pause/PauseMenu");
            UiKit.Scrim(layer, "ui-scrim--dark", null);
            panelSafe = UiKit.SafeArea(layer, "pause-safe");
            panel = UiKit.El("ui-sheet pause-panel", panelSafe);
            panel.pickingMode = PickingMode.Position;

            var head = UiKit.El("pause-head", panel);
            eyebrow = UiKit.Text("SIMULATION PAUSED", "ui-eyebrow", head);
            title = UiKit.Text("Paused", "ui-title pause-title", head);
            sub = UiKit.Text("", "ui-sub pause-sub", head);

            var grid = UiKit.El("pause-grid", panel);
            resumeBtn = Btn(grid, "Resume", HudIconKind.Play, "ui-btn--primary pause-btn--wide");
            resumeBtn.icon.Color = new Color32(0x17, 0x10, 0x03, 0xff);
            resumeBtn.Clicked += () => ResumeRequested?.Invoke();

            var row1 = UiKit.El("pause-row", grid);
            settingsBtn = Btn(row1, "Settings", HudIconKind.Gear, null);
            settingsBtn.Clicked += OpenSettings;
            controlsBtn = Btn(row1, "Controls", HudIconKind.Help, null);
            controlsBtn.Clicked += OpenHelp;
            creditsBtn = Btn(row1, "Credits", HudIconKind.Info, null);
            creditsBtn.Clicked += OpenCredits;

            var row2 = UiKit.El("pause-row", grid);
            cameraBtn = Btn(row2, "Camera", HudIconKind.Camera, null);
            cameraBtn.Clicked += () => CameraRequested?.Invoke();
            photoBtn = Btn(row2, "Photo", HudIconKind.Shutter, null);
            photoBtn.Clicked += () => PhotoRequested?.Invoke();
            restartBtn = Btn(row2, "Restart", HudIconKind.Restart, null);
            restartBtn.Clicked += () => UiDialog.Confirm(layer, "Restart the run?",
                "You start again from the first station. This run's score is lost.", "Restart", true,
                () => RestartRequested?.Invoke());

            // three in each row: Settings, Controls, Credits / Camera, Photo, Restart
            foreach (var b in new[] { settingsBtn, controlsBtn, creditsBtn, cameraBtn, photoBtn, restartBtn }) { b.style.width = 128f; b.style.paddingLeft = 12f; }
            quitBtn = Btn(grid, "Quit to title", HudIconKind.Home, "pause-btn--wide pause-btn--quiet");
            quitBtn.Clicked += () => UiDialog.Confirm(layer, "Leave this run?",
                "Back to the title screen. The run is not saved.", "Quit", true,
                () => QuitRequested?.Invoke());

            backResume = () => ResumeRequested?.Invoke();
            layer.style.display = DisplayStyle.None;
        }

        private static UiButton Btn(VisualElement parent, string text, HudIconKind icon, string cls)
        {
            var b = new UiButton(text, icon, 20f, "pause-btn" + (cls != null ? " " + cls : ""));
            parent.Add(b);
            return b;
        }

        public void Open()
        {
            if (IsOpen) return;
            IsOpen = true;
            RefreshHead();
            layer.style.display = DisplayStyle.Flex;
            layer.BringToFront();
            SetPanelHidden(false);
            UiBack.Push(backResume);
        }

        /// <summary>Close everything the menu opened (resume, restart, quit).</summary>
        public void Close()
        {
            if (!IsOpen) return;
            IsOpen = false;
            CloseHelp();
            if (SettingsOpen) SettingsScreen.Current?.Close();
            if (creditsOpen) CreditsScreen.Current?.Close();
            // close any confirm dialog left open
            foreach (var d in layer.Query(className: "ui-dialog-layer").ToList()) d.RemoveFromHierarchy();
            UiBack.Remove(backResume);
            layer.style.display = DisplayStyle.None;
        }

        /// <summary>Hide only the panel and its scrim (the camera picker shows the paused scene).</summary>
        public void SetPanelHidden(bool hidden)
        {
            layer.style.display = IsOpen && !hidden ? DisplayStyle.Flex : DisplayStyle.None;
        }

        private void RefreshHead()
        {
            var gm = GameManager.Instance;
            var scene = UnityEngine.Object.FindAnyObjectByType<DrivingScene>();
            var meta = scene != null && scene.RouteData != null ? scene.RouteData.meta : null;
            var tm = gm != null ? gm.TripManager : null;
            var trip = tm != null && tm.currentTrip != null && tm.state == TripState.Driving ? tm.currentTrip : null;
            UiKit.SetText(eyebrow, trip != null && trip.legs.Count > 1
                ? $"CONNECTING TRIP · LEG {tm.currentLegIndex + 1} OF {trip.legs.Count}"
                : "SIMULATION PAUSED");
            UiKit.SetText(title, meta != null && !string.IsNullOrEmpty(meta.shortName) ? meta.shortName : "Paused");
            string line = meta != null ? meta.name ?? "" : "";
            if (trip != null)
            {
                string name = !string.IsNullOrEmpty(trip.name) ? trip.name : $"{Hub(trip.fromHub)} → {Hub(trip.toHub)}";
                line = $"{name} · {RunCardText.TripClock(tm.clockMin)}";
            }
            UiKit.SetText(sub, line);
            sub.style.display = string.IsNullOrEmpty(line) ? DisplayStyle.None : DisplayStyle.Flex;
        }

        private static string Hub(string code)
        {
            var h = IndiaNetwork.GetHub(code);
            return h != null ? (!string.IsNullOrEmpty(h.@short) ? h.@short : h.name) : code;
        }

        // ───────────────────────── settings

        internal void OpenSettings()
        {
            if (SettingsOpen) return;
            SettingsOpen = true;
            SetPanelHidden(true);
            SettingsScreen s = null;
            s = SettingsScreen.Open(host, () =>
            {
                SettingsOpen = false;
                if (!IsOpen) return;
                SetPanelHidden(false);
                var st = GameManager.Instance != null ? GameManager.Instance.State.settings : null;
                if (st != null && s != null && (st.locomotive != s.openedLoco || st.coachLivery != s.openedConsist
                    || ConfigLoader.RakeCount(st.coachLivery, st) != s.openedCount))
                    UiDialog.Confirm(layer, "Restart with the new train?",
                        $"{SettingsScreen.LocoLabel(st.locomotive)} with {SettingsScreen.ConsistLabel(st.coachLivery)} is built when the run starts.",
                        "Restart now", false, () => RestartRequested?.Invoke(), "Later");
            }, true);
        }

        // ───────────────────────── about / credits

        internal void OpenCredits()
        {
            if (creditsOpen) return;
            creditsOpen = true;
            SetPanelHidden(true);
            CreditsScreen.Show(host, () =>
            {
                creditsOpen = false;
                if (IsOpen) SetPanelHidden(false);
            });
        }

        // ───────────────────────── controls help

        // The web's controls table (ui/controlsList.js) for the touch HUD: (chip text or icon, name, what it does)
        private static readonly (string chip, HudIconKind icon, string name, string text)[] HelpRows =
        {
            ("TE", HudIconKind.None, "POWER lever", "Drag up for traction, down for the regenerative brake (BE). The loco's lever follows your thumb and clicks at 0."),
            ("A9", HudIconKind.None, "BRAKE handle", "REL releases the brakes and charges the brake pipe, LAP holds, SRV applies. Pull to the very bottom for EMG."),
            ("1", HudIconKind.None, "One lever (Trainee)", "Up = power, down = brake (regen + air). Push it up to release the brakes."),
            (null, HudIconKind.Emergency, "EMG", "Hold the red button to vent the brake pipe. Stop, then move the A9 to REL to reset."),
            ("RNF", HudIconKind.None, "Reverser", "R N F: Reverse, Neutral, Forward. Only when stopped with the power at 0."),
            (null, HudIconKind.Horn, "HORN", "Hold to sound. A long blast acknowledges the guard's right-away."),
            (null, HudIconKind.Sand, "SAND", "Hold when the wheels slip to get grip back."),
            (null, HudIconKind.Eye, "VCD", "Tap to show you are alert. On Realistic it asks every 60 s and beeps first."),
            (null, HudIconKind.Camera, "Camera", "Pick a view. Drag the scene to look around, pinch to zoom, double-tap to reset."),
            (null, HudIconKind.Pause, "Pause / Back", "Opens this menu. The Back button also closes the top window first."),
        };

        internal void OpenHelp()
        {
            if (help != null) return;
            SetPanelHidden(false);
            panel.style.visibility = Visibility.Hidden;
            help = UiKit.El("pause-help", layer);
            help.pickingMode = PickingMode.Position;
            UiKit.Scrim(help, "ui-scrim--light", CloseHelp);
            var safe = UiKit.SafeArea(help, "pause-help-safe");
            var sheet = UiKit.El("ui-sheet pause-help__sheet", safe);
            sheet.pickingMode = PickingMode.Position;
            var bar = UiKit.El("pause-help__bar", sheet);
            var col = UiKit.El("pause-help__head", bar);
            UiKit.Text("CONTROLS", "ui-eyebrow", col);
            UiKit.Text("Driving with your thumbs", "pause-help__title", col);
            UiKit.El("spacer", bar);
            var x = new UiButton(null, HudIconKind.Close, 20f, "ui-icon-btn pause-help__close");
            x.Clicked += CloseHelp;
            bar.Add(x);

            var scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.AddToClassList("pause-help__scroll");
            scroll.verticalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.touchScrollBehavior = ScrollView.TouchScrollBehavior.Clamped;
            sheet.Add(scroll);
            var grid = UiKit.El("pause-help__grid", scroll);
            foreach (var (chip, icon, name, text) in HelpRows)
            {
                var row = UiKit.El("pause-help__row", grid);
                var c = UiKit.El("pause-help__chip", row);
                if (icon != HudIconKind.None) c.Add(new HudIcon(icon, 20f) { Color = icon == HudIconKind.Emergency ? HudColors.Red : HudColors.Accent });
                else UiKit.Text(chip, "pause-help__chip-text", c);
                var t = UiKit.El("pause-help__text", row);
                UiKit.Text(name, "pause-help__name", t);
                UiKit.Text(text, "pause-help__desc", t);
            }
            UiKit.ApplyFont(help);
            helpClose = CloseHelp;
            UiBack.Push(helpClose);
        }

        internal void CloseHelp()
        {
            if (help == null) return;
            UiBack.Remove(helpClose);
            help.RemoveFromHierarchy();
            help = null;
            panel.style.visibility = Visibility.Visible;
        }
    }
}
