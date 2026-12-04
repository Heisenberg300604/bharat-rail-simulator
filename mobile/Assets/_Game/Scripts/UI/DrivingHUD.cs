// DrivingHUD — touch-first driving interface using UI Toolkit.
// Subscribes to GameState.OnHudUpdated and refreshes from HudSnapshot.
// Layout follows §6.2 of mobile/CLAUDE.md: thumb-zone design.

using UnityEngine;
using UnityEngine.UIElements;
using BharatRailSim.Core;

namespace BharatRailSim.UI
{
    public class DrivingHUD : MonoBehaviour
    {
        [Header("References")]
        public UIDocument uiDocument;

        // UI elements (queried from UXML)
        private Label speedLabel;
        private Label signalLabel;
        private Label stationLabel;
        private Label bpLabel;
        private Label bcLabel;
        private Label directionLabel;
        private Label clockLabel;
        private Label kavachLabel;
        private Label vcdLabel;
        private VisualElement signalAspect;
        private VisualElement teSliderFill;
        private VisualElement brakeSliderFill;
        private VisualElement emergencyIndicator;
        private VisualElement vcdIndicator;
        private Button hornButton;
        private Button vcdButton;
        private Button cameraButton;
        private Button pauseButton;
        private ProgressBar journeyProgress;

        private GameState state;
        private float lastUpdateTime;
        private const float UpdateInterval = 0.1f; // 10 Hz

        private void OnEnable()
        {
            if (GameManager.Instance != null)
            {
                state = GameManager.Instance.State;
                state.OnHudUpdated += RefreshHUD;
            }

            if (uiDocument == null) return;
            var root = uiDocument.rootVisualElement;
            if (root == null) return;

            // Query all UI elements
            speedLabel = root.Q<Label>("speed-value");
            signalLabel = root.Q<Label>("signal-name");
            stationLabel = root.Q<Label>("next-station");
            bpLabel = root.Q<Label>("bp-value");
            bcLabel = root.Q<Label>("bc-value");
            directionLabel = root.Q<Label>("direction");
            clockLabel = root.Q<Label>("clock");
            kavachLabel = root.Q<Label>("kavach-state");
            vcdLabel = root.Q<Label>("vcd-state");
            signalAspect = root.Q("signal-aspect");
            teSliderFill = root.Q("te-fill");
            brakeSliderFill = root.Q("brake-fill");
            emergencyIndicator = root.Q("emergency-indicator");
            vcdIndicator = root.Q("vcd-indicator");
            hornButton = root.Q<Button>("horn-button");
            vcdButton = root.Q<Button>("vcd-button");
            cameraButton = root.Q<Button>("camera-button");
            pauseButton = root.Q<Button>("pause-button");
            journeyProgress = root.Q<ProgressBar>("journey-progress");

            // Button handlers
            if (pauseButton != null)
                pauseButton.clicked += () => GameManager.Instance?.PauseGame();
        }

        private void OnDisable()
        {
            if (state != null)
                state.OnHudUpdated -= RefreshHUD;
        }

        private void Update()
        {
            // Fallback: poll if events aren't firing
            if (state != null && Time.time - lastUpdateTime > UpdateInterval)
            {
                RefreshHUD();
                lastUpdateTime = Time.time;
            }
        }

        private void RefreshHUD()
        {
            if (state == null) return;
            var hud = state.hud;

            // Speed (large, centre-top)
            SetLabel(speedLabel, $"{hud.speedKmh:F0}");

            // Direction
            SetLabel(directionLabel, hud.direction ?? "FWD");

            // Signal
            SetLabel(signalLabel, hud.nextSignalName ?? "");
            SetSignalColor(hud.nextSignalAspect);

            // Station / journey
            SetLabel(stationLabel, hud.nextStopName ?? "");
            if (journeyProgress != null)
                journeyProgress.value = hud.journeyProgress * 100f;

            // Air brake
            SetLabel(bpLabel, $"BP {hud.bp:F1}");
            SetLabel(bcLabel, $"BC {hud.bc:F1}");

            // TE/Brake slider fills
            if (teSliderFill != null)
                teSliderFill.style.height = new StyleLength(
                    new Length(Mathf.Clamp01(hud.lever) * 100f, LengthUnit.Percent));
            if (brakeSliderFill != null)
                brakeSliderFill.style.height = new StyleLength(
                    new Length(Mathf.Clamp01(hud.brakeHandle) * 100f, LengthUnit.Percent));

            // Emergency
            if (emergencyIndicator != null)
                emergencyIndicator.style.display =
                    hud.emergency ? DisplayStyle.Flex : DisplayStyle.None;

            // Kavach
            SetLabel(kavachLabel, hud.kavachState ?? "Normal");

            // VCD
            SetLabel(vcdLabel, hud.vcdPhase ?? "OK");
            if (vcdIndicator != null)
            {
                bool warn = hud.vcdPhase == "Warning" || hud.vcdPhase == "Penalty";
                vcdIndicator.style.display = warn ? DisplayStyle.Flex : DisplayStyle.None;
            }

            // Clock
            if (clockLabel != null)
                SetLabel(clockLabel, FormatClock(hud.elapsed));
        }

        private void SetSignalColor(string aspect)
        {
            if (signalAspect == null) return;
            Color color = aspect switch
            {
                "G" => Color.green,
                "YY" => new Color(1f, 0.85f, 0f),
                "Y" => Color.yellow,
                "R" => Color.red,
                _ => Color.gray
            };
            signalAspect.style.backgroundColor = new StyleColor(color);
        }

        private static void SetLabel(Label label, string text)
        {
            if (label != null) label.text = text;
        }

        private static string FormatClock(float elapsed)
        {
            int minutes = Mathf.FloorToInt(elapsed / 60f);
            int seconds = Mathf.FloorToInt(elapsed % 60f);
            return $"{minutes:D2}:{seconds:D2}";
        }
    }
}
