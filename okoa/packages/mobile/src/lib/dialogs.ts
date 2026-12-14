import { Alert, Platform } from 'react-native';

export interface ConfirmOptions {
  title: string;
  message?: string;
  /** Label of the button that goes ahead. */
  action: string;
  /** Label of the button that backs out. */
  keep?: string;
  destructive?: boolean;
}

const asText = (title: string, message?: string) => (message ? `${title}\n\n${message}` : title);

/**
 * Asks a yes/no question. React Native Web has no alert dialogs, so the
 * browser preview falls back to the browser's own.
 */
export function confirm({ title, message, action, keep = 'Cancel', destructive }: ConfirmOptions): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm?.(asText(title, message)) ?? false);
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: keep, style: 'cancel', onPress: () => resolve(false) },
        { text: action, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') globalThis.alert?.(asText(title, message));
  else Alert.alert(title, message);
}
