import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { notifyUpdateReady } from './utils/updater.ts';
import './index.css';

// Arm OTA rollback protection immediately on boot
notifyUpdateReady();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
