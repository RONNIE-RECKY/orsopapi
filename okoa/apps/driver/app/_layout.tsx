import { colors, configure, useAuth, useRealtimeConnection, useSocketEvent } from '@okoa/mobile';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { keys } from '@/api';
import { usePushNotifications } from '@/notifications';

configure({ app: 'driver', apiUrl: process.env.EXPO_PUBLIC_API_URL });
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000 } },
});

function Navigator() {
  const status = useAuth((s) => s.status);
  const hasName = useAuth((s) => Boolean(s.user?.fullName));
  const signedIn = status === 'signedIn';

  useRealtimeConnection();
  usePushNotifications();

  useSocketEvent('order:updated', (order) => {
    queryClient.setQueryData(keys.order(order.id), order);
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
  });

  useEffect(() => {
    if (status === 'signedOut') queryClient.clear();
    if (status !== 'loading') void SplashScreen.hideAsync().catch(() => undefined);
  }, [status]);

  if (status === 'loading') return null;

  return (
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

      <Stack.Protected guard={signedIn && !hasName}>
        <Stack.Screen
          name="complete-profile"
          options={{ title: '', headerStyle: { backgroundColor: colors.surface } }}
        />
      </Stack.Protected>

      <Stack.Protected guard={signedIn && hasName}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="request/new" options={{ title: 'Get help', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="request/[id]" options={{ headerShown: false, animation: 'fade_from_bottom' }} />
        <Stack.Screen name="places/[type]" options={{ title: '' }} />
        <Stack.Screen name="place/[id]" options={{ title: '' }} />
        <Stack.Screen name="vehicles" options={{ title: 'My vehicles' }} />
        <Stack.Screen name="devices" options={{ title: 'Where you’re signed in' }} />
        <Stack.Screen name="shop/[id]" options={{ title: '' }} />
        <Stack.Screen name="shop/store/[id]" options={{ title: '' }} />
        <Stack.Screen name="order/[id]" options={{ title: 'Order' }} />
      </Stack.Protected>
    </Stack>
  );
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
