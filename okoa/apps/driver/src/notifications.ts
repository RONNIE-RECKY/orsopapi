import { api, useAuth } from '@okoa/mobile';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function register() {
  if (!Device.isDevice || Platform.OS === 'web') return;
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted') return;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.post('/v1/me/push-token', { token, platform: Platform.OS });
}

/** Registers for push once signed in and routes notification taps to the right screen. */
export function usePushNotifications() {
  const signedIn = useAuth((s) => s.status === 'signedIn');

  useEffect(() => {
    if (signedIn) register().catch(() => undefined);
  }, [signedIn]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as
        { type?: string; requestId?: string; orderId?: string } | undefined;
      if (data?.type === 'order' && data.orderId) router.push(`/order/${data.orderId}`);
      else if (data?.requestId) router.push(`/request/${data.requestId}`);
    });
    return () => sub.remove();
  }, []);
}
