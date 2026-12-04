// Must stay the first import: it configures zod (jitless, for the CSP) before any schema is built.
import './zod-config';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/figtree';
import '@fontsource-variable/newsreader';
import './index.css';
import './theme/tokens.css';
import App from './App.tsx';
import { seedDevKey } from './store/dev-key';

// Development only: a key from the developer's .env.local. Every build is compiled with none.
seedDevKey();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The Mac self-test drive (platform/mac-selftest.ts), in a test build only: compiled in by VITE_MAC_SELFTEST=1, reached by this
// dynamic import alone, and run only when the app was launched for it. Every other build holds none of it (scripts/check-bundle.mjs).
if (import.meta.env.VITE_MAC_SELFTEST === '1') {
  void import('./platform/mac-selftest').then((m) => m.runMacSelftest());
}
