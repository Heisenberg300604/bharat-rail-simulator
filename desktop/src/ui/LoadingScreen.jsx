import { useEffect, useState } from 'react';
import appIcon from '../../src-tauri/icons/icon.png';
import loadingBg from '../assets/loading-bg.webm';

/**
 * `intro`: true on first app boot — plays 10s sequence: Logo zoom -> Game Name -> pre-baked 3D Track + Buildings video -> fade out.
 * `leaving`: loading & intro are done and the screen is fading off the new scene.
 */
export default function LoadingScreen({ leaving = false, fadeMs = 1200, intro = false, onIntroReady }) {
  const [stage, setStage] = useState(intro ? 'logo' : 'track');

  useEffect(() => {
    if (!intro) return;
    const tTitle = setTimeout(() => setStage('title'), 2000);
    const tTrack = setTimeout(() => setStage('track'), 3500);
    const tReady = setTimeout(() => onIntroReady?.(), 8800);
    return () => {
      clearTimeout(tTitle);
      clearTimeout(tTrack);
      clearTimeout(tReady);
    };
  }, [intro, onIntroReady]);

  const showTrack = stage === 'track';
  const showTitle = stage === 'title' || stage === 'track';

  return (
    <div
      className={`overlay overlay--loading ${leaving ? 'is-leaving' : ''}`}
      style={{ '--loading-fade-ms': `${fadeMs}ms` }}
      role="status"
      aria-live="polite"
      aria-label="Loading"
    >
      {/* Pre-baked 3D track & buildings video: zero WebGL overhead, zero lag on any device */}
      <div className={`loading-track-stage ${showTrack ? 'is-visible' : ''} ${intro && showTrack ? 'is-blurred' : ''}`} aria-hidden="true">
        <video className="loading-bg-video" src={loadingBg} autoPlay loop muted playsInline preload="auto" />
      </div>

      {/* Centered Logo (zooms in) + Game Name */}
      {intro && (
        <div className={`loading-intro-center ${showTrack ? 'has-backdrop' : ''}`}>
          <div className="loading-intro-logo" aria-hidden="true">
            <img src={appIcon} alt="" width="108" height="108" className="loading-intro-icon" />
          </div>
          <div className={`loading-intro-text ${showTitle ? 'is-visible' : ''}`}>
            <h1 className="loading-intro-title">BHARAT RAIL SIMULATOR</h1>
            <p className="loading-intro-sub">भारतीय रेल सिम्युलेटर</p>
          </div>
        </div>
      )}

      <div className={`loading-corner-spinner ${showTrack ? 'is-visible' : ''}`}>
        <span className="loading-spinner-ring" aria-hidden="true" />
        <span>Loading</span>
      </div>
    </div>
  );
}
