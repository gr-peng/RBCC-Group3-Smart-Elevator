import { LiveSession } from './ui/LiveSession';
import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DesktopGamePage } from './pages/DesktopGamePage';
import { ControllerPage } from './pages/ControllerPage';
import { ConnectPage } from './pages/ConnectPage';
import { VrGamePage } from './pages/VrGamePage';
import { AdminDashboard } from './admin/AdminDashboard';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LiveSession><DesktopGamePage /></LiveSession>} />
        <Route path="/vr" element={<LiveSession><VrGamePage /></LiveSession>} />
        <Route path="/controller" element={<ControllerPage />} />
        <Route path="/connect" element={<ConnectPage />} />
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
