import * as React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ProtectedRoute } from '@/components/shared/ProtectedRoute';
import { Skeleton } from '@/components/ui/skeleton';

const LoginPage = React.lazy(() =>
  import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const AdminPage = React.lazy(() =>
  import('@/pages/AdminPage').then((m) => ({ default: m.AdminPage }))
);
const TatibPage = React.lazy(() =>
  import('@/pages/TatibPage').then((m) => ({ default: m.TatibPage }))
);
const PortalPage = React.lazy(() =>
  import('@/pages/PortalPage').then((m) => ({ default: m.PortalPage }))
);
const RegisterPage = React.lazy(() =>
  import('@/pages/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);

function RouteFallback() {
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      <Skeleton className="h-14 w-full" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    </div>
  );
}

function LegacyRedirect({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search}${location.hash}`} replace />;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <React.Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['root_admin', 'super_admin', 'viewer']}>
                <AdminPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/tatib"
            element={
              <ProtectedRoute allowedRoles={['tatib', 'super_admin', 'root_admin']}>
                <TatibPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/portal"
            element={
              <ProtectedRoute allowedRoles={['user']}>
                <PortalPage />
              </ProtectedRoute>
            }
          />

          {/* Legacy HTML route compatibility — preserves query string & hash */}
          <Route path="/index.html" element={<LegacyRedirect to="/" />} />
          <Route path="/admin.html" element={<LegacyRedirect to="/admin" />} />
          <Route path="/portal.html" element={<LegacyRedirect to="/portal" />} />
          <Route path="/tatib.html" element={<LegacyRedirect to="/tatib" />} />
          <Route path="/register.html" element={<LegacyRedirect to="/register" />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </React.Suspense>
    </BrowserRouter>
  );
}
