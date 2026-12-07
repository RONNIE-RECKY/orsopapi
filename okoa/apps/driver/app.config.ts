import type { ConfigContext, ExpoConfig } from 'expo/config';

const BRAND = '#F25C05';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Okoa',
  slug: 'okoa-driver',
  scheme: 'okoa',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: 'africa.okoa.driver',
    supportsTablet: false,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      LSApplicationQueriesSchemes: ['comgooglemaps', 'whatsapp', 'tel'],
    },
  },
  android: {
    package: 'africa.okoa.driver',
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: BRAND,
    },
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'],
  },
  web: { favicon: './assets/favicon.png', bundler: 'metro' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-dev-client',
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Okoa uses your location to send help to exactly where you are and to show nearby garages and fuel stations.',
      },
    ],
    ['expo-notifications', { color: BRAND }],
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: BRAND }],
    ['react-native-maps', { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY }],
  ],
  extra: {
    eas: { projectId: process.env.EAS_PROJECT_ID },
  },
});
