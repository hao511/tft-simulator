import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { useStore } from './state/store.ts';
import './styles/base.css';
import './styles/layout.css';
import './styles/board.css';
import './styles/panels.css';
import './styles/results.css';
import { App } from './ui/App.tsx';

void useStore.getState().init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
