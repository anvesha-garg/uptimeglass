import { Route, Routes } from "react-router-dom";

import { ProtectedRoute } from "./auth/ProtectedRoute";
import { PublicOnlyRoute } from "./auth/PublicOnlyRoute";
import { AppShell } from "./components/layout/AppShell";
import { AlertChannels } from "./pages/AlertChannels";
import { Dashboard } from "./pages/Dashboard";
import { Help } from "./pages/Help";
import { Incidents } from "./pages/Incidents";
import { Login } from "./pages/Login";
import { MonitorDetail } from "./pages/MonitorDetail";
import { Monitors } from "./pages/Monitors";
import { NotFound } from "./pages/NotFound";
import { Register } from "./pages/Register";
import { StatusPages } from "./pages/StatusPages";
import { StyleGuide } from "./pages/StyleGuide";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/monitors" element={<Monitors />} />
          <Route path="/monitors/:id" element={<MonitorDetail />} />
          <Route path="/incidents" element={<Incidents />} />
          <Route path="/alerts" element={<AlertChannels />} />
          <Route path="/status-pages" element={<StatusPages />} />
          <Route path="/help" element={<Help />} />
        </Route>
      </Route>
      <Route path="/styleguide" element={<StyleGuide />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
