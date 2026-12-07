import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { LocalNotifications } from "@capacitor/local-notifications";

export async function haptic(style: "light" | "medium" | "heavy" = "light"): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const map = { light: ImpactStyle.Light, medium: ImpactStyle.Medium, heavy: ImpactStyle.Heavy };
  await Haptics.impact({ style: map[style] }).catch(() => {});
}

let nextId = 1;

/** Native notification on device, browser Notification on web when permitted. */
export async function notify(title: string, body: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== "granted") await LocalNotifications.requestPermissions();
    await LocalNotifications.schedule({ notifications: [{ id: nextId++, title, body }] }).catch(() => {});
    return;
  }
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    new Notification(title, { body });
  }
}

export async function requestNotificationPermission(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await LocalNotifications.requestPermissions().catch(() => {});
  } else if (typeof Notification !== "undefined" && Notification.permission === "default") {
    await Notification.requestPermission().catch(() => {});
  }
}
