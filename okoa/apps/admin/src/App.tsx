import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { useSession } from './api';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { ProviderDetail } from './pages/ProviderDetail';
import { Providers } from './pages/Providers';
import { Requests } from './pages/Requests';

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'verification', element: <Providers queue /> },
      { path: 'providers', element: <Providers /> },
      { path: 'providers/:id', element: <ProviderDetail /> },
      { path: 'requests', element: <Requests /> },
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
