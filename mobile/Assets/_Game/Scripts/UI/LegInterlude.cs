// LegInterlude — shown between network legs. Displays score, offers next/skip/save.
// UI Toolkit controller per §6.2 of mobile/CLAUDE.md.

using UnityEngine;
using UnityEngine.UIElements;
using BharatRailSim.Core;
using BharatRailSim.Network;

namespace BharatRailSim.UI
{
    public class LegInterlude : MonoBehaviour
    {
        [Header("References")]
        public UIDocument uiDocument;

        private Label titleLabel;
        private Label scoreLabel;
        private Label timeLabel;
        private Label energyLabel;
        private Label nextLegLabel;
        private Button nextButton;
        private Button skipButton;
        private Button saveButton;

        private void OnEnable()
        {
            var root = uiDocument?.rootVisualElement;
            if (root == null) return;

            titleLabel = root.Q<Label>("interlude-title");
            scoreLabel = root.Q<Label>("score-value");
            timeLabel = root.Q<Label>("time-value");
            energyLabel = root.Q<Label>("energy-value");
            nextLegLabel = root.Q<Label>("next-leg-info");
            nextButton = root.Q<Button>("next-leg");
            skipButton = root.Q<Button>("skip-leg");
            saveButton = root.Q<Button>("save-quit");

            if (nextButton != null)
                nextButton.clicked += OnNextLeg;
            if (skipButton != null)
                skipButton.clicked += OnSkipLeg;
            if (saveButton != null)
                saveButton.clicked += OnSaveQuit;

            Refresh();
        }

        public void Refresh()
        {
            var gm = GameManager.Instance;
            if (gm == null) return;

            var tm = gm.TripManager;
            if (tm == null || tm.legResults.Count == 0) return;

            var lastResult = tm.legResults[^1];

            if (titleLabel != null)
                titleLabel.text = $"Leg {lastResult.legIndex + 1} complete!";

            if (scoreLabel != null)
                scoreLabel.text = $"{lastResult.score:F0}/100";

            if (timeLabel != null)
            {
                int min = Mathf.FloorToInt(lastResult.elapsed / 60f);
                int sec = Mathf.FloorToInt(lastResult.elapsed % 60f);
                timeLabel.text = $"{min}:{sec:D2}";
            }

            if (energyLabel != null)
                energyLabel.text = $"{lastResult.energyKwh:F0} kWh";

            // Next leg info
            if (nextLegLabel != null && tm.currentTrip != null)
            {
                int nextIdx = tm.currentLegIndex + 1;
                if (nextIdx < tm.currentTrip.legs.Count)
                {
                    var next = tm.currentTrip.legs[nextIdx];
                    nextLegLabel.text = $"Next: {next.fromHub} → {next.toHub}";
                }
                else
                {
                    nextLegLabel.text = "Final leg complete!";
                }
            }
        }

        private void OnNextLeg()
        {
            GameManager.Instance?.StartNextLeg();
        }

        private void OnSkipLeg()
        {
            var gm = GameManager.Instance;
            if (gm == null) return;
            gm.TripManager.SkipLeg();
            // If trip completed, go to journey complete; else show next interlude
            if (gm.TripManager.state == TripState.Completed)
                gm.State.screen = GameScreen.JourneyComplete;
            else
                Refresh();
        }

        private void OnSaveQuit()
        {
            var gm = GameManager.Instance;
            if (gm == null) return;

            var save = gm.TripManager.SaveProgress();
            NetworkPersistence.Save(save);
            gm.QuitToTitle();
        }
    }
}
