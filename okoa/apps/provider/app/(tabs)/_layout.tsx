import { colors, Icon, type IconName } from '@okoa/mobile';
import { PROVIDER_TYPE_CONFIG } from '@okoa/shared';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { useOrders, useProviderProfile } from '@/api';

const tabIcon =
  (active: IconName, idle: IconName) =>
  ({ focused, color }: { focused: boolean; color: ColorValue }) => (
    <Icon name={focused ? active : idle} size={24} color={String(color)} />
  );

export default function TabsLayout() {
  const { data: provider } = useProviderProfile();
  const orders = useOrders('open');
  const newOrders = orders.data?.filter((o) => o.status === 'placed').length ?? 0;
  // Parts shops and washing bays sell through the catalogue only, so they take no roadside jobs.
  const takesJobs = provider ? PROVIDER_TYPE_CONFIG[provider.type].dispatchable : true;

  return (
    <Tabs
      screenOptions={{
        animation: 'shift',
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.subtle,
        tabBarStyle: { borderTopColor: colors.line, backgroundColor: colors.surface },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.canvas },
        headerTitleStyle: { fontWeight: '700', fontSize: 20 },
        headerTitleAlign: 'left',
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Home', headerShown: false, tabBarIcon: tabIcon('radio', 'radio-outline') }}
      />
      <Tabs.Screen
        name="jobs"
        options={{
          title: 'Jobs',
          href: takesJobs ? undefined : null,
          tabBarIcon: tabIcon('briefcase', 'briefcase-outline'),
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: 'Orders',
          tabBarBadge: newOrders || undefined,
          tabBarBadgeStyle: { backgroundColor: colors.brand, fontSize: 11 },
          tabBarIcon: tabIcon('cart', 'cart-outline'),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: 'Business', tabBarIcon: tabIcon('storefront', 'storefront-outline') }}
      />
    </Tabs>
  );
}
