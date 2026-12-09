import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import App from './app/App.jsx';
import './styles/global.css';
import './styles/hud.css';

// Vercel Analytics only works when Vercel serves the site; skip it on Cloudflare builds.
/* global __ON_VERCEL__ */
const onVercel = __ON_VERCEL__;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    {onVercel && <Analytics />}
    {onVercel && <SpeedInsights />}
  </StrictMode>,
);
