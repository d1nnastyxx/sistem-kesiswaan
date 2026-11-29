import type * as React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { UserRole } from '@shared/auth';
import { useAuth } from '@/contexts/AuthContext';
import { getHomeRouteForRole } from '@/lib/constants';
import { Skeleton } from '@/components/ui/skeleton';

interface ProtectedRouteProps {
  allowedRoles: readonly UserRole[];
  children: React.ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { isLoading, isAuthenticated, user, hasRole } = useAuth();
  const location = useLocation();

  if (isLoading) {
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

  if (!isAuthenticated || !user) {
    return <Navigate to="/" replace state={{ from: location.pathname + location.search }} />;
  }

  if (!hasRole(allowedRoles)) {
    return <Navigate to={getHomeRouteForRole(user.role)} replace />;
  }

  return <>{children}</>;
}
