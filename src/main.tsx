import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PortfolioProvider } from './application/PortfolioContext';
import App from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PortfolioProvider>
      <App />
    </PortfolioProvider>
  </StrictMode>,
);

// Registra el Service Worker solo en producción (habilita instalación PWA y modo offline)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .catch(() => {
        // Silencioso si el navegador bloquea Service Workers
      });
  });
}