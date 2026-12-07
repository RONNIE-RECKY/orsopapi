import { api, colors, sendLocation, useAuth } from '@okoa/mobile';
import type { LatLng, LocationPing } from '@okoa/shared';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { create } from 'zustand';

export const LOCATION_TASK = 'okoa-partner-location';

/** Keeps the provider fresh for dispatch even when parked and not moving. */
const HEARTBEAT_MS = 45_000;

const native = Platform.OS !== 'web';

/** The device's latest position while reporting is on, for maps and distances. */
export const usePosition = create<{ position: LatLng | null }>(() => ({ position: null }));

function toPing(pos: Location.LocationObject): LocationPing {
  const { latitude, longitude, heading, speed } = pos.coords;
  return {
    lat: latitude,
    lng: longitude,
    heading: heading !== null && heading >= 0 ? heading : null,
    speed: speed !== null && speed >= 0 ? speed : null,
  };
}

let hydrating: Promise<void> | null = null;

/** Sends a ping over the socket, falling back to HTTP when it is not connected (e.g. in the background). */
async function report(ping: LocationPing) {
  if (sendLocation(ping)) return;
  const auth = useAuth.getState();
  if (!auth.accessToken && auth.status === 'loading') {
    // Woken by the OS with the UI closed: restore the session first.
    hydrating ??= auth.hydrate().finally(() => (hydrating = null));
    await hydrating;
  }
  if (useAuth.getState().status !== 'signedIn') return;
  await api.post('/v1/provider/location', ping).catch(() => undefined);
}

// Must be defined at module scope so the OS can run it without the UI mounted.
if (native) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const latest = data.locations[data.locations.length - 1];
    if (latest) await report(toPing(latest));
  });
}

export interface LocationAccess {
  foreground: boolean;
  background: boolean;
}

/**
 * Asks for location access. Background access is only requested when
 * `background` is true, i.e. after the in-app disclosure has been shown.
 */
export async function requestLocationAccess(background = false): Promise<LocationAccess> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { foreground: false, background: false };
  if (!native) return { foreground: true, background: false };
  const bg = background
    ? await Location.requestBackgroundPermissionsAsync().catch(() => null)
    : await Location.getBackgroundPermissionsAsync().catch(() => null);
  return { foreground: true, background: bg?.status === 'granted' };
}

export async function getLocationAccess(): Promise<LocationAccess> {
  const fg = await Location.getForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { foreground: false, background: false };
  if (!native) return { foreground: true, background: false };
  const bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
  return { foreground: true, background: bg?.status === 'granted' };
}

export async function currentPosition(): Promise<LatLng | null> {
  try {
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { lat: fix.coords.latitude, lng: fix.coords.longitude };
  } catch {
    const last = await Location.getLastKnownPositionAsync().catch(() => null);
    return last ? { lat: last.coords.latitude, lng: last.coords.longitude } : null;
  }
}

async function startBackgroundUpdates() {
  if (!native) return;
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 15_000,
    distanceInterval: 25,
    activityType: Location.ActivityType.AutomotiveNavigation,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'You are online',
      notificationBody: 'Okoa Partner is sharing your location so you can receive nearby jobs.',
      notificationColor: colors.brand,
    },
  });
}

export async function stopBackgroundUpdates() {
  if (!native) return;
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => undefined);
  }
}

/**
 * While `enabled`, streams the device position to the API: a foreground watch for
 * smooth tracking, a heartbeat for when the provider is parked, and OS-level
 * background updates when "Always" permission has been granted.
 */
export function useLiveLocation(enabled: boolean) {
  useEffect(() => {
    if (!enabled) {
      void stopBackgroundUpdates();
      return;
    }

    let cancelled = false;
    let sub: Location.LocationSubscription | null = null;
    let last: LocationPing | null = null;

    (async () => {
      const access = await getLocationAccess();
      if (!access.foreground || cancelled) return;
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 10_000, distanceInterval: 15 },
        (pos) => {
          last = toPing(pos);
          usePosition.setState({ position: { lat: last.lat, lng: last.lng } });
          void report(last);
        },
      );
      if (cancelled) sub.remove();
      if (access.background) await startBackgroundUpdates().catch(() => undefined);
    })().catch(() => undefined);

    const heartbeat = setInterval(() => {
      if (last) void report(last);
    }, HEARTBEAT_MS);

    return () => {
      cancelled = true;
      clearInterval(heartbeat);
      sub?.remove();
    };
  }, [enabled]);
}
