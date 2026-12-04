// PauseMenu — overlay shown when the game is paused.
// Resume, settings, quit options.

using UnityEngine;
using UnityEngine.UIElements;
using BharatRailSim.Core;

namespace BharatRailSim.UI
{
    public class PauseMenu : MonoBehaviour
    {
        [Header("References")]
        public UIDocument uiDocument;

        private Button resumeButton;
        private Button settingsButton;
        private Button quitButton;

        private void OnEnable()
        {
            var root = uiDocument?.rootVisualElement;
            if (root == null) return;

            resumeButton = root.Q<Button>("resume");
            settingsButton = root.Q<Button>("settings");
            quitButton = root.Q<Button>("quit");

            if (resumeButton != null)
                resumeButton.clicked += OnResume;
            if (quitButton != null)
                quitButton.clicked += OnQuit;
        }

        private void OnResume()
        {
            GameManager.Instance?.ResumeGame();
        }

        private void OnQuit()
        {
            GameManager.Instance?.QuitToTitle();
        }
    }
}
