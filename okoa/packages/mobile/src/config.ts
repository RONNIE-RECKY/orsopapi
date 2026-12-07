import Constants from 'expo-constants';
import { Platform } from 'react-native';

export type AppName = 'driver' | 'provider';

interface RuntimeConfig {
  app: AppName;
  apiUrl: string;
}

let current: RuntimeConfig | null = null;

/**
 * In development the API usually runs on the same machine as Metro, so its
 * address can be derived from the bundler host. That keeps physical devices and
 * the Android emulator working without editing env files.
 */
function devApiUrl(port = 4000) {
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host) return `http://${host}:${port}`;
  return Platform.OS === 'android' ? `http://10.0.2.2:${port}` : `http://localhost:${port}`;
}

export function configure(options: { app: AppName; apiUrl?: string | null }) {
  current = {
    app: options.app,
    apiUrl: (options.apiUrl || devApiUrl()).replace(/\/$/, ''),
  };
}

export function runtimeConfig(): RuntimeConfig {
  if (!current) throw new Error('Call configure() from the root layout before using the API');
  return current;
}
