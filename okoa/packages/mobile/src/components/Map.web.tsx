import { useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { DEFAULT_CENTER } from '../hooks/useLocation';
import { colors, shadow } from '../theme';
import { MARKER_STYLE, type MapMarker, type MapProps } from './map-types';
import { Icon, Text } from './primitives';

export type { MapMarker, MapProps } from './map-types';

export function MarkerPin({ marker }: { marker: Pick<MapMarker, 'kind' | 'icon'> }) {
  const style = MARKER_STYLE[marker.kind];
  return (
    <View style={[styles.pin, { backgroundColor: style.color }]}>
      <Icon name={marker.icon ?? style.icon} size={16} color="#fff" />
    </View>
  );
}

/**
 * Browser preview only. Native maps are not available on web, so markers are
 * projected onto a schematic street grid to keep layouts reviewable.
 */
export function Map({ center, markers = [], pickMode, onCenterChange, bottomInset = 0, style }: MapProps) {
  // The schematic map cannot be panned, so the pin always sits on the given centre.
  useEffect(() => {
    if (pickMode) onCenterChange?.(center ?? DEFAULT_CENTER);
  }, [pickMode, center?.lat, center?.lng]);

  const projected = useMemo(() => {
    const points = [...markers.map((m) => m.coordinate), center ?? DEFAULT_CENTER];
    const lats = points.map((p) => p.lat);
    const lngs = points.map((p) => p.lng);
    const pad = 0.004;
    const minLat = Math.min(...lats) - pad;
    const maxLat = Math.max(...lats) + pad;
    const minLng = Math.min(...lngs) - pad;
    const maxLng = Math.max(...lngs) + pad;
    return markers.map((m) => ({
      marker: m,
      left: `${((m.coordinate.lng - minLng) / (maxLng - minLng)) * 70 + 15}%`,
      top: `${(1 - (m.coordinate.lat - minLat) / (maxLat - minLat)) * 55 + 12}%`,
    }));
  }, [markers, center]);

  return (
    <View style={[styles.map, style]}>
      {ROADS.map((r, i) => (
        <View key={i} style={[styles.road, r]} />
      ))}
      <View style={[styles.block, { top: '18%', left: '8%', width: '22%', height: '16%' }]} />
      <View style={[styles.block, { top: '48%', left: '58%', width: '26%', height: '14%' }]} />
      <View style={[styles.park, { top: '22%', left: '62%', width: '18%', height: '14%' }]} />
      {projected.map(({ marker, left, top }) => (
        <Pressable
          key={marker.id}
          onPress={marker.onPress}
          style={[styles.markerWrap, { left: left as `${number}%`, top: top as `${number}%` }]}
        >
          <MarkerPin marker={marker} />
          {marker.title ? (
            <View style={styles.label}>
              <Text variant="micro" numberOfLines={1}>
                {marker.title}
              </Text>
            </View>
          ) : null}
        </Pressable>
      ))}
      {pickMode ? (
        <View pointerEvents="none" style={[styles.centerPin, { marginTop: -bottomInset / 2 }]}>
          <MarkerPin marker={{ kind: 'pickup', icon: 'location' }} />
        </View>
      ) : null}
    </View>
  );
}

const ROADS = [
  { top: '30%', left: 0, right: 0, height: 10 },
  { top: '64%', left: 0, right: 0, height: 14 },
  { top: 0, bottom: 0, left: '36%', width: 12 },
  { top: 0, bottom: 0, left: '74%', width: 8 },
  { top: '46%', left: '10%', right: '30%', height: 6, transform: [{ rotate: '-18deg' }] },
] as const;

const styles = StyleSheet.create({
  map: { overflow: 'hidden', backgroundColor: '#EEF0EA' },
  road: { position: 'absolute', backgroundColor: '#FFFFFF' },
  block: { position: 'absolute', backgroundColor: '#E4E6DF', borderRadius: 6 },
  park: { position: 'absolute', backgroundColor: '#D8EBD3', borderRadius: 12 },
  markerWrap: { position: 'absolute', alignItems: 'center', marginLeft: -16, marginTop: -16 },
  label: {
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.surface,
    maxWidth: 140,
    ...shadow.card,
  },
  pin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#fff',
    ...shadow.raised,
  },
  centerPin: { position: 'absolute', top: '50%', left: '50%', marginLeft: -16, marginTop: -32 },
});
