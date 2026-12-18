import { Route, Routes } from "react-router-dom";

import { AppRoutes } from "./AppRoutes";
import { AuthProvider } from "./auth/AuthProvider";
import { AnimatedBackground } from "./components/layout/AnimatedBackground";
import { PublicStatus } from "./pages/PublicStatus";

/**
 * The public status page sits OUTSIDE the AuthProvider on purpose. A visitor has no account,
 * so we must not try to refresh a session for them (that would be a pointless failing request
 * on every visit).
 */
export function AppRouter() {
  return (
    <Routes>
      <Route
        path="/status/:slug"
        element={
          <>
            <AnimatedBackground />
            <PublicStatus />
          </>
        }
      />
      <Route
        path="*"
        element={
          <AuthProvider>
            <AnimatedBackground />
            <AppRoutes />
          </AuthProvider>
        }
      />
    </Routes>
  );
}
