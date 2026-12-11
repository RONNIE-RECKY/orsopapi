import { api, colors, useAuth } from '@okoa/mobile';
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

  if (Platform.OS === 'android') {
    // Job offers expire in under a minute, so they get their own loud channel.
    await Notifications.setNotificationChannelAsync('jobs', {
      name: 'Job offers',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      vibrationPattern: [0, 400, 200, 400],
      lightColor: colors.brand,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }

  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted') return;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.post('/v1/me/push-token', { token, platform: Platform.OS });
}

type Payload = {
  type?: 'offer' | 'job' | 'verification' | 'order' | 'billing';
  requestId?: string;
  orderId?: string;
};

export function usePushNotifications() {
  const signedIn = useAuth((s) => s.status === 'signedIn');

  useEffect(() => {
    if (signedIn) register().catch(() => undefined);
  }, [signedIn]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as Payload | undefined;
      if (data?.type === 'job' && data.requestId) router.push(`/job/${data.requestId}`);
      else if (data?.type === 'order' && data.orderId) router.push(`/order/${data.orderId}`);
      else if (data?.type === 'billing') router.push('/billing');
      else router.navigate('/');
    });
    return () => sub.remove();
  }, []);
}
