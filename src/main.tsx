import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { installGoogleMapsErrorMonitor } from './lib/googleMapsLoader.ts';
import './index.css';

registerSW({
  immediate: true,
  onRegisterError() {
    // Ignore SW registration failures in restricted contexts (e.g. private/iframe preview)
  },
});

// Singleton Maps Platform runtime quota & auth error monitor before React render
installGoogleMapsErrorMonitor();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
