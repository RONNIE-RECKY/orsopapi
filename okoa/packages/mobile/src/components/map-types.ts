import type { LatLng } from '@okoa/shared';
import type { StyleProp, ViewStyle } from 'react-native';
import { colors } from '../theme';
import type { IconName } from './primitives';

export type MarkerKind = 'me' | 'pickup' | 'dropoff' | 'provider' | 'place';

export interface MapMarker {
  id: string;
  coordinate: LatLng;
  kind: MarkerKind;
  title?: string;
  icon?: IconName;
  onPress?: () => void;
}

export interface MapProps {
  center?: LatLng | null;
  markers?: MapMarker[];
  /** Re-frame the camera whenever the markers move. */
  fitToMarkers?: boolean;
  /** Show a fixed pin in the middle; the map reports its centre when panning stops. */
  pickMode?: boolean;
  onCenterChange?: (center: LatLng) => void;
  showsUserLocation?: boolean;
  bottomInset?: number;
  /** Give the map a height (or flex) here; it has no intrinsic size. */
  style?: StyleProp<ViewStyle>;
}

export const MARKER_STYLE: Record<MarkerKind, { color: string; icon: IconName }> = {
  me: { color: colors.info, icon: 'navigate' },
  pickup: { color: colors.brand, icon: 'car' },
  dropoff: { color: colors.night, icon: 'flag' },
  provider: { color: colors.success, icon: 'build' },
  place: { color: colors.night, icon: 'location' },
};
