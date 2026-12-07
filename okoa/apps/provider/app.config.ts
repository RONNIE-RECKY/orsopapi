import type { ConfigContext, ExpoConfig } from 'expo/config';

const NIGHT = '#0B1220';
const BRAND = '#F25C05';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Okoa Partner',
  slug: 'okoa-partner',
  scheme: 'okoa-partner',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: 'africa.okoa.partner',
    supportsTablet: false,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      LSApplicationQueriesSchemes: ['comgooglemaps', 'whatsapp', 'tel'],
      // Location keeps flowing to customers while the partner navigates in another app.
      UIBackgroundModes: ['location'],
    },
  },
  android: {
    package: 'africa.okoa.partner',
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: NIGHT,
    },
    permissions: [
      'ACCESS_COARSE_LOCATION',
      'ACCESS_FINE_LOCATION',
      'ACCESS_BACKGROUND_LOCATION',
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_LOCATION',
      'CAMERA',
    ],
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
          'Okoa Partner uses your location to send you jobs nearby and to show customers that you are on the way.',
        locationAlwaysAndWhenInUsePermission:
          'While you are online, Okoa Partner shares your location so customers can see you approaching, even when the app is in the background.',
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    [
      'expo-image-picker',
      {
        cameraPermission: 'Okoa Partner uses the camera to photograph your ID, licences and business premises.',
        photosPermission: 'Okoa Partner needs your photos to upload verification documents.',
        microphonePermission: false,
      },
    ],
    ['expo-notifications', { color: BRAND }],
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: NIGHT }],
    ['react-native-maps', { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY }],
  ],
  extra: {
    eas: { projectId: process.env.EAS_PROJECT_ID },
  },
});
