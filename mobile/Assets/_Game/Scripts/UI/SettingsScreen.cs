// SettingsScreen — UI controller for the settings panel.
// Reads from and writes to GameState.settings, persisted via GameManager.

using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.Core
{
    public class SettingsScreen : MonoBehaviour
    {
        [Header("References")]
        public UIDocument uiDocument;

        private VisualElement root;

        private void OnEnable()
        {
            if (uiDocument == null) return;
            root = uiDocument.rootVisualElement;
            if (root == null) return;

            var settings = GameManager.Instance?.State?.settings;
            if (settings == null) return;

            // Populate dropdowns
            SetupDropdown("difficulty", new[] { "Trainee", "Pilot", "Realistic" },
                settings.difficulty, v => settings.difficulty = v.ToLower());

            SetupDropdown("kavach", new[] { "Auto", "On", "Off" },
                settings.kavach, v => settings.kavach = v.ToLower());

            SetupDropdown("quality", new[] { "Auto", "Low", "Medium", "High" },
                settings.quality, v =>
                {
                    settings.quality = v.ToLower();
                    if (v != "Auto")
                    {
                        var tier = v.ToLower() switch
                        {
                            "low" => Tier.Low,
                            "high" => Tier.High,
                            _ => Tier.Medium
                        };
                        QualityTier.Apply(tier);
                    }
                });

            SetupDropdown("fps-target", new[] { "60", "30" },
                Application.targetFrameRate.ToString(),
                v => Application.targetFrameRate = int.Parse(v));

            SetupDropdown("scenery", new[] { "Rich", "Classic" },
                settings.scenery, v => settings.scenery = v.ToLower());

            SetupDropdown("language", new[] { "English", "Hindi" },
                settings.language == "hi" ? "Hindi" : "English",
                v => settings.language = v == "Hindi" ? "hi" : "en");

            SetupDropdown("controls", new[] { "Right Hand", "Left Hand" },
                settings.controls == "left" ? "Left Hand" : "Right Hand",
                v => settings.controls = v.Contains("Left") ? "left" : "right");

            SetupDropdown("incidents", new[] { "Off", "Occasional", "Always" },
                settings.incidents, v => settings.incidents = v.ToLower());

            // Toggles
            SetupToggle("announcements", settings.spokenAnnouncements,
                v => settings.spokenAnnouncements = v);

            SetupToggle("haptics", settings.haptics, v => settings.haptics = v);

            // Close button
            var closeBtn = root.Q<Button>("close");
            if (closeBtn != null)
                closeBtn.clicked += () =>
                {
                    GameManager.Instance?.SaveSettings();
                    gameObject.SetActive(false);
                };
        }

        private void SetupDropdown(string name, string[] choices, string current,
            System.Action<string> onChange)
        {
            var dd = root.Q<DropdownField>(name);
            if (dd == null) return;
            dd.choices = new System.Collections.Generic.List<string>(choices);

            // Find matching choice (case-insensitive)
            string match = null;
            foreach (var c in choices)
                if (c.ToLower().Contains(current.ToLower())) { match = c; break; }
            dd.value = match ?? choices[0];

            dd.RegisterValueChangedCallback(evt => onChange(evt.newValue));
        }

        private void SetupToggle(string name, bool current, System.Action<bool> onChange)
        {
            var toggle = root.Q<Toggle>(name);
            if (toggle == null) return;
            toggle.value = current;
            toggle.RegisterValueChangedCallback(evt => onChange(evt.newValue));
        }
    }
}
