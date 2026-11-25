import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { PwaInstallPrompt } from './components/PwaInstallPrompt';
import { ThemeToggle } from './components/ThemeToggle';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.error('WhatsShop service worker registration failed:', error);
    });
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <>
      <App />
      <PwaInstallPrompt />
      <ThemeToggle />
    </>
  </ErrorBoundary>
);
