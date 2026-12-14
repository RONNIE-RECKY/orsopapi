import { colors, Icon, type IconName } from '@okoa/mobile';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

const tabIcon =
  (active: IconName, idle: IconName) =>
  ({ focused, color }: { focused: boolean; color: ColorValue }) => (
    <Icon name={focused ? active : idle} size={24} color={String(color)} />
  );

export default function TabsLayout() {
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
        options={{ title: 'Home', headerShown: false, tabBarIcon: tabIcon('home', 'home-outline') }}
      />
      <Tabs.Screen name="shop" options={{ title: 'Shop', tabBarIcon: tabIcon('pricetags', 'pricetags-outline') }} />
      <Tabs.Screen name="activity" options={{ title: 'Activity', tabBarIcon: tabIcon('time', 'time-outline') }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: tabIcon('person', 'person-outline') }} />
    </Tabs>
  );
}
