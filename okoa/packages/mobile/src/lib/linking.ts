import type { LatLng } from '@okoa/shared';
import { Linking, Platform } from 'react-native';
import { notify } from './dialogs';

async function open(url: string, fallback?: string) {
  try {
    if (await Linking.canOpenURL(url)) return await Linking.openURL(url);
    if (fallback) return await Linking.openURL(fallback);
  } catch {
    // fall through
  }
  notify('Could not open', 'No app on this phone can handle that action.');
}

export function callNumber(phone: string) {
  return open(`tel:${phone.replace(/\s/g, '')}`);
}

export function openWhatsApp(phone: string, message?: string) {
  const digits = phone.replace(/\D/g, '');
  const text = message ? encodeURIComponent(message) : '';
  return open(
    `whatsapp://send?phone=${digits}${text ? `&text=${text}` : ''}`,
    `https://wa.me/${digits}${text ? `?text=${text}` : ''}`,
  );
}

/** Turn-by-turn directions in Google Maps, or Apple Maps on iOS when Google Maps is not installed. */
export async function openDirections(to: LatLng, label?: string) {
  const dest = `${to.lat},${to.lng}`;
  const web = `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
  if (Platform.OS === 'ios') {
    const google = `comgooglemaps://?daddr=${dest}&directionsmode=driving`;
    if (await Linking.canOpenURL(google).catch(() => false)) return Linking.openURL(google);
    const name = label ? `&q=${encodeURIComponent(label)}` : '';
    return open(`maps://?daddr=${dest}${name}`, web);
  }
  if (Platform.OS === 'android') return open(`google.navigation:q=${dest}`, web);
  return open(web);
}
