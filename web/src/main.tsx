import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// The pairing redirect preserves the fragment. Route before mounting the VR session.
if (location.pathname === '/vr' && location.hash === '#admin') {
  history.replaceState(null, '', '/admin');
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
