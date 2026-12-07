import type { LatLng } from '@okoa/shared';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';
import { DEFAULT_CENTER } from '../hooks/useLocation';
import { colors, shadow } from '../theme';
import { MARKER_STYLE, type MapMarker, type MapProps } from './map-types';
import { Icon } from './primitives';

export type { MapMarker, MapProps } from './map-types';

const toRegion = (p: LatLng, delta = 0.02): Region => ({
  latitude: p.lat,
  longitude: p.lng,
  latitudeDelta: delta,
  longitudeDelta: delta,
});

export function MarkerPin({ marker }: { marker: Pick<MapMarker, 'kind' | 'icon'> }) {
  const style = MARKER_STYLE[marker.kind];
  return (
    <View style={[styles.pin, { backgroundColor: style.color }]}>
      <Icon name={marker.icon ?? style.icon} size={16} color="#fff" />
    </View>
  );
}

export function Map({
  center,
  markers = [],
  fitToMarkers,
  pickMode,
  onCenterChange,
  showsUserLocation = true,
  bottomInset = 0,
  style,
}: MapProps) {
  const ref = useRef<MapView>(null);
  // Only the first centre is used as the initial region; later changes animate.
  const [initial] = useState(() => toRegion(center ?? markers[0]?.coordinate ?? DEFAULT_CENTER));
  const markerKey = markers
    .map((m) => `${m.id}:${m.coordinate.lat.toFixed(5)},${m.coordinate.lng.toFixed(5)}`)
    .join('|');

  useEffect(() => {
    if (!fitToMarkers || markers.length === 0) return;
    if (markers.length === 1) {
      ref.current?.animateToRegion(toRegion(markers[0]!.coordinate, 0.012), 400);
      return;
    }
    ref.current?.fitToCoordinates(
      markers.map((m) => ({ latitude: m.coordinate.lat, longitude: m.coordinate.lng })),
      { edgePadding: { top: 80, right: 60, bottom: 80 + bottomInset, left: 60 }, animated: true },
    );
    // markerKey captures every position change without re-running on new array identities.
  }, [fitToMarkers, bottomInset, markerKey]);

  useEffect(() => {
    if (center && !fitToMarkers) ref.current?.animateToRegion(toRegion(center, 0.015), 400);
  }, [center?.lat, center?.lng, fitToMarkers]);

  return (
    <View style={[styles.container, style]}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        initialRegion={initial}
        showsUserLocation={showsUserLocation}
        showsMyLocationButton={false}
        showsCompass={false}
        toolbarEnabled={false}
        mapPadding={{ top: 0, right: 0, bottom: bottomInset, left: 0 }}
        onRegionChangeComplete={(r) => onCenterChange?.({ lat: r.latitude, lng: r.longitude })}
      >
        {markers.map((m) => (
          <Marker
            key={m.id}
            coordinate={{ latitude: m.coordinate.lat, longitude: m.coordinate.lng }}
            title={m.title}
            onPress={m.onPress}
            tracksViewChanges={false}
          >
            <MarkerPin marker={m} />
          </Marker>
        ))}
      </MapView>
      {pickMode ? (
        <View pointerEvents="none" style={[styles.centerPin, { marginTop: -bottomInset / 2 }]}>
          <MarkerPin marker={{ kind: 'pickup', icon: 'location' }} />
          <View style={styles.pinShadow} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden' },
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
  centerPin: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -16,
    transform: [{ translateY: -36 }],
    alignItems: 'center',
  },
  pinShadow: { width: 8, height: 4, borderRadius: 4, backgroundColor: colors.ink, opacity: 0.25, marginTop: 4 },
});
