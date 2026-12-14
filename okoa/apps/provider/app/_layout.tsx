import '@/setup';
import { colors, reconnectRealtime, useAuth, useRealtimeConnection, useSocketEvent } from '@okoa/mobile';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { keys, useJobs, useProviderProfile } from '@/api';
import { useLiveLocation } from '@/location';
import { usePushNotifications } from '@/notifications';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000 } },
});

function Navigator() {
  const status = useAuth((s) => s.status);
  const signedIn = status === 'signedIn';
  const profile = useProviderProfile();
  const live = profile.data?.status === 'approved';
  const loading = status === 'loading' || (signedIn && profile.isPending);

  useRealtimeConnection();
  usePushNotifications();

  useSocketEvent('order:updated', (order) => {
    queryClient.setQueryData(keys.order(order.id), order);
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
    void queryClient.invalidateQueries({ queryKey: keys.stats });
  });

  useSocketEvent('provider:status', ({ status: next }) => {
    void queryClient.invalidateQueries({ queryKey: keys.profile });
    void queryClient.invalidateQueries({ queryKey: keys.billing });
    // Dispatch rooms are assigned on connect, so pick up the new status.
    if (next === 'approved') reconnectRealtime();
  });

  useEffect(() => {
    if (status === 'signedOut') queryClient.clear();
    if (!loading) void SplashScreen.hideAsync().catch(() => undefined);
  }, [status, loading]);

  if (loading) return null;

  return (
    <>
      {live ? <LiveLocationReporter online={profile.data?.isOnline ?? false} /> : null}
      <Stack
        screenOptions={{
          headerShadowVisible: false,
          headerTintColor: colors.ink,
          headerTitleStyle: { fontWeight: '600' },
          headerBackButtonDisplayMode: 'minimal',
          headerStyle: { backgroundColor: colors.canvas },
          contentStyle: { backgroundColor: colors.canvas },
          animation: 'ios_from_right',
        }}
      >
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" options={{ headerShown: false, animation: 'fade' }} />
        </Stack.Protected>

        <Stack.Protected guard={signedIn && !live}>
          <Stack.Screen name="setup/index" options={{ headerShown: false }} />
          <Stack.Screen name="setup/business" options={{ title: '' }} />
        </Stack.Protected>

        <Stack.Protected guard={signedIn && live}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: 'fade' }} />
          <Stack.Screen name="job/[id]" options={{ headerShown: false, animation: 'fade_from_bottom' }} />
          <Stack.Screen name="order/[id]" options={{ title: 'Order' }} />
          <Stack.Screen name="billing/index" options={{ title: 'Billing' }} />
          <Stack.Screen name="devices" options={{ title: 'Where you’re signed in' }} />
          <Stack.Screen name="billing/pay" options={{ title: 'Pay', presentation: 'modal' }} />
        </Stack.Protected>

        <Stack.Protected guard={signedIn && !!profile.data}>
          <Stack.Screen name="business/details" options={{ title: 'Business details' }} />
          <Stack.Screen name="business/prices" options={{ title: 'Prices' }} />
          <Stack.Screen name="business/documents" options={{ title: 'Documents' }} />
          <Stack.Screen name="catalog/index" options={{ title: 'Shop catalogue' }} />
          <Stack.Screen name="catalog/[id]" options={{ title: 'Item' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}

/** Shares the device position while online or on a job, wherever the provider is in the app. */
function LiveLocationReporter({ online }: { online: boolean }) {
  const active = useJobs('active');
  useLiveLocation(online || Boolean(active.data?.length));
  return null;
}

export default function RootLayout() {
  useEffect(() => {
    void useAuth.getState().hydrate();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <Navigator />
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}
