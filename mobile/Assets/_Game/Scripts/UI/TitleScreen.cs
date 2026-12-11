// TitleScreen — home screen with network map, From/To pickers, and quick play.
// UI Toolkit controller per §6.2 of mobile/CLAUDE.md.

using UnityEngine;
using UnityEngine.UIElements;
using BharatRailSim.Core;
using BharatRailSim.Network;

namespace BharatRailSim.UI
{
    public class TitleScreen : MonoBehaviour
    {
        [Header("References")]
        public UIDocument uiDocument;

        // UI elements
        private Label fromLabel;
        private Label toLabel;
        private Button planTripButton;
        private Button quickPlayButton;
        private Button settingsButton;
        private Button driverSchoolButton;
        private DropdownField locoDropdown;
        private DropdownField difficultyDropdown;

        // State
        private string fromHub;
        private string toHub;

        private void OnEnable()
        {
            var root = uiDocument?.rootVisualElement;
            if (root == null) return;

            fromLabel = root.Q<Label>("from-label");
            toLabel = root.Q<Label>("to-label");
            planTripButton = root.Q<Button>("plan-trip");
            quickPlayButton = root.Q<Button>("quick-play");
            settingsButton = root.Q<Button>("settings");
            driverSchoolButton = root.Q<Button>("driver-school");
            locoDropdown = root.Q<DropdownField>("loco-picker");
            difficultyDropdown = root.Q<DropdownField>("difficulty-picker");

            // Set up loco choices
            if (locoDropdown != null)
            {
                locoDropdown.choices = new System.Collections.Generic.List<string>
                    { "WAP-7", "WAG-9", "WAP-4", "WCAM-1" };
                locoDropdown.index = 0;
            }

            if (difficultyDropdown != null)
            {
                difficultyDropdown.choices = new System.Collections.Generic.List<string>
                    { "Trainee", "Pilot", "Realistic" };
                difficultyDropdown.index = 1;
            }

            // Button handlers
            if (planTripButton != null)
                planTripButton.clicked += OnPlanTrip;
            if (quickPlayButton != null)
                quickPlayButton.clicked += OnQuickPlay;
            if (settingsButton != null)
                settingsButton.clicked += OnSettings;
        }

        public void SelectFromHub(string code)
        {
            fromHub = code;
            var hub = IndiaNetwork.GetHub(code);
            if (fromLabel != null)
                fromLabel.text = hub?.name ?? code;
            UpdatePlanButton();
        }

        public void SelectToHub(string code)
        {
            toHub = code;
            var hub = IndiaNetwork.GetHub(code);
            if (toLabel != null)
                toLabel.text = hub?.name ?? code;
            UpdatePlanButton();
        }

        private void UpdatePlanButton()
        {
            if (planTripButton != null)
                planTripButton.SetEnabled(!string.IsNullOrEmpty(fromHub) && !string.IsNullOrEmpty(toHub));
        }

        private void OnPlanTrip()
        {
            if (string.IsNullOrEmpty(fromHub) || string.IsNullOrEmpty(toHub)) return;

            ApplySettings();
            var trip = TripPlanner.Plan(fromHub, toHub);
            if (trip == null)
            {
                Debug.LogWarning($"No route found from {fromHub} to {toHub}");
                return;
            }

            GameManager.Instance?.StartNetworkTrip(trip);
        }

        private void OnQuickPlay()
        {
            ApplySettings();
            // Default to the first leg of the web's default trip (NDLS -> AGC)
            string corridor = "net-ndls-agc";
            string loco = LocoIdFromDropdown();
            GameManager.Instance?.StartQuickPlay(corridor, loco, "red");
        }

        private void OnSettings()
        {
            // TODO: show settings modal
        }

        private void ApplySettings()
        {
            var gm = GameManager.Instance;
            if (gm == null) return;

            gm.State.settings.locomotive = LocoIdFromDropdown();

            if (difficultyDropdown != null)
            {
                gm.State.settings.difficulty = difficultyDropdown.index switch
                {
                    0 => "trainee",
                    1 => "pilot",
                    2 => "realistic",
                    _ => "pilot"
                };
            }

            gm.SaveSettings();
        }

        private string LocoIdFromDropdown()
        {
            if (locoDropdown == null) return "wap7";
            return locoDropdown.index switch
            {
                0 => "wap7",
                1 => "wag9",
                2 => "wap4",
                3 => "wcam1",
                _ => "wap7"
            };
        }
    }
}
