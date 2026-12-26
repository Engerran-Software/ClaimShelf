import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyTheme, readStoredTheme } from './theme';
import './styles.css';

applyTheme(readStoredTheme());

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('ClaimShelf page root is missing.');

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
