import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import App from './app/App.jsx';
import './styles/global.css';
import './styles/hud.css';

// Vercel Analytics only works when served by Vercel; skip it on other hosts (Cloudflare).
const onVercel = window.location.hostname.endsWith('.vercel.app');

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    {onVercel && <Analytics />}
  </StrictMode>,
);
