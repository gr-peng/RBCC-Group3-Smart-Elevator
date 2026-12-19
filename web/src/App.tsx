import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DesktopGamePage } from './pages/DesktopGamePage';
import { ControllerPage } from './pages/ControllerPage';
import { VrGamePage } from './pages/VrGamePage';
import { AdminDashboard } from './admin/AdminDashboard';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<DesktopGamePage />} />
        <Route path="/vr" element={<VrGamePage />} />
        <Route path="/controller" element={<ControllerPage />} />
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
