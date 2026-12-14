import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Keychain / Keystore on phones. The browser preview has neither, so it keeps
 * the token in sessionStorage, which is cleared when the tab is closed.
 */
export const secureStorage = {
  async get(key: string) {
    if (Platform.OS === 'web') return globalThis.sessionStorage?.getItem(key) ?? null;
    return SecureStore.getItemAsync(key);
  },
  async set(key: string, value: string) {
    if (Platform.OS === 'web') return globalThis.sessionStorage?.setItem(key, value);
    return SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  },
  async remove(key: string) {
    if (Platform.OS === 'web') return globalThis.sessionStorage?.removeItem(key);
    return SecureStore.deleteItemAsync(key);
  },
};
