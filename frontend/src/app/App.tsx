import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { AppProviders } from './providers';
import { AppRouter } from './router';

export function App() {
  return (
    <ErrorBoundary>
      <AppProviders>
        <AppRouter />
      </AppProviders>
    </ErrorBoundary>
  );
}
