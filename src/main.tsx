import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { registerServiceWorker } from './lib/push';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Needed for reminder notifications. Skipped in development to avoid stale workers.
if (import.meta.env.PROD) void registerServiceWorker();
