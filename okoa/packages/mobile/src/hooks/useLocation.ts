import type { LatLng } from '@okoa/shared';
import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';

type Status = 'idle' | 'locating' | 'ready' | 'denied' | 'error';

export interface CurrentLocation {
  status: Status;
  location: LatLng | null;
  address: string | null;
  refresh(): Promise<LatLng | null>;
}

/** Fallback map centre (central Kampala) for when location is unavailable. */
export const DEFAULT_CENTER: LatLng = { lat: 0.3136, lng: 32.5811 };

export async function describeLocation(point: LatLng): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    const [place] = await Location.reverseGeocodeAsync({ latitude: point.lat, longitude: point.lng });
    if (!place) return null;
    const parts = [place.name, place.street, place.district ?? place.subregion, place.city].filter(
      (p, i, all): p is string => Boolean(p) && all.indexOf(p) === i,
    );
    return parts.slice(0, 3).join(', ') || null;
  } catch {
    return null;
  }
}

export function useCurrentLocation(options: { withAddress?: boolean } = {}): CurrentLocation {
  const [status, setStatus] = useState<Status>('idle');
  const [location, setLocation] = useState<LatLng | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const { withAddress = false } = options;

  const refresh = useCallback(async () => {
    setStatus('locating');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setStatus('denied');
        return null;
      }
      // A cached fix paints the map immediately; the fresh one follows.
      const cached = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 }).catch(() => null);
      if (cached) setLocation({ lat: cached.coords.latitude, lng: cached.coords.longitude });

      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const point = { lat: fix.coords.latitude, lng: fix.coords.longitude };
      setLocation(point);
      setStatus('ready');
      if (withAddress) setAddress(await describeLocation(point));
      return point;
    } catch {
      setStatus('error');
      return null;
    }
  }, [withAddress]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { status, location, address, refresh };
}
