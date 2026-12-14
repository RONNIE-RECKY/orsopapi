import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { useSession } from './api';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { Providers } from './pages/Providers';

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'verification', element: <Providers queue /> },
      { path: 'providers', element: <Providers /> },
      // Other pages load on first visit; the live map in particular pulls in Leaflet.
      {
        path: 'providers/:id',
        lazy: async () => ({ Component: (await import('./pages/ProviderDetail')).ProviderDetail }),
      },
      { path: 'live', lazy: async () => ({ Component: (await import('./pages/Live')).Live }) },
      { path: 'requests', lazy: async () => ({ Component: (await import('./pages/Requests')).Requests }) },
      { path: 'orders', lazy: async () => ({ Component: (await import('./pages/Orders')).Orders }) },
      { path: 'payments', lazy: async () => ({ Component: (await import('./pages/Payments')).Payments }) },
      { path: 'billing', lazy: async () => ({ Component: (await import('./pages/Billing')).Billing }) },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);

export function App() {
  const session = useSession();
  const qc = useQueryClient();

  useEffect(() => {
    if (session.status === 'signedOut') qc.clear();
  }, [session.status, qc]);

  if (session.status === 'loading') return <Loading />;
  if (session.status === 'signedOut') return <Login />;
  return <RouterProvider router={router} />;
}
