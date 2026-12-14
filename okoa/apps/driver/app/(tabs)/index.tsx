import {
  Appear,
  callNumber,
  colors,
  firstName,
  greeting,
  Icon,
  Map,
  PartsArt,
  PressScale,
  radius,
  Row,
  SectionTitle,
  ServiceIcon,
  shadow,
  space,
  Text,
  useAuth,
  useCurrentLocation,
  useSocketEvent,
} from '@okoa/mobile';
import {
  PROVIDER_TYPE_CONFIG,
  SERVICE_KIND_CONFIG,
  type IssueType,
  type ProviderType,
  type ServiceKind,
} from '@okoa/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keys, useActiveRequest, usePlaces } from '@/api';
import { RequestCard } from '@/components/RequestCard';

interface HelpOption {
  service: ServiceKind;
  issue?: IssueType;
  label: string;
  tagline: string;
  icon: string;
}

const HELP_NOW: HelpOption[] = [
  { service: 'mechanic', ...SERVICE_KIND_CONFIG.mechanic },
  { service: 'tow', ...SERVICE_KIND_CONFIG.tow },
  { service: 'fuel', ...SERVICE_KIND_CONFIG.fuel },
  {
    service: 'mechanic',
    issue: 'electrical',
    label: 'Auto electrician',
    tagline: 'Battery, wiring, lights and starting faults',
    icon: 'car-battery',
  },
];

const DIRECTORY: { type: ProviderType; label: string }[] = [
  { type: 'mechanic', label: 'Garages' },
  { type: 'fuel_station', label: 'Fuel' },
  { type: 'car_wash', label: 'Car wash' },
  { type: 'spare_parts', label: 'Parts' },
  { type: 'tyre_service', label: 'Tyres' },
  { type: 'auto_electrician', label: 'Electrical' },
  { type: 'tow_operator', label: 'Towing' },
];
const DIRECTORY_COLUMNS = 4;

export default function Home() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const user = useAuth((s) => s.user);
  const qc = useQueryClient();
  const here = useCurrentLocation({ withAddress: true });
  const active = useActiveRequest();
  const mechanics = usePlaces('mechanic', here.location);

  useSocketEvent('request:updated', (request) => {
    qc.setQueryData(keys.request(request.id), request);
    void qc.invalidateQueries({ queryKey: keys.activeRequest });
  });

  const mapHeight = Math.round(height * 0.36);
  const markers = [
    ...(here.location ? [{ id: 'me', coordinate: here.location, kind: 'me' as const }] : []),
    ...(mechanics.data ?? []).slice(0, 8).map((p) => ({
      id: p.id,
      coordinate: p.location,
      kind: 'place' as const,
      icon: 'build' as const,
      onPress: () => router.push(`/place/${p.id}`),
    })),
  ];

  return (
    <View style={styles.root}>
      <Map
        style={{ height: mapHeight + radius.xl }}
        center={here.location}
        markers={markers}
        showsUserLocation
        bottomInset={radius.xl}
      />

      <ScrollView
        style={[styles.sheet, { marginTop: -radius.xl }]}
        contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: space.xxxl }}
      >
        {active.data ? (
          <Appear>
            <RequestCard request={active.data} highlight />
          </Appear>
        ) : null}

        <View>
          <SectionTitle>Get help now</SectionTitle>
          <View style={{ gap: space.sm }}>
            {HELP_NOW.map((option, i) => (
              <Appear key={option.label} index={i}>
                <ServiceTile
                  option={option}
                  primary={i === 0}
                  disabled={!!active.data}
                  onPress={() =>
                    router.push({
                      pathname: '/request/new',
                      params: option.issue
                        ? { service: option.service, issue: option.issue }
                        : { service: option.service },
                    })
                  }
                />
              </Appear>
            ))}
          </View>
        </View>

        <View>
          <SectionTitle>Trusted places near you</SectionTitle>
          <View style={{ gap: space.sm }}>
            {chunk(DIRECTORY, DIRECTORY_COLUMNS).map((row, r) => (
              <View key={row[0]!.type} style={styles.gridRow}>
                {row.map((d, i) => (
                  <Appear key={d.type} index={HELP_NOW.length + r * DIRECTORY_COLUMNS + i} style={{ flex: 1 }}>
                    <PressScale
                      style={styles.gridItem}
                      pressedStyle={styles.gridItemPressed}
                      scaleTo={0.94}
                      onPress={() => router.push(`/places/${d.type}`)}
                      accessibilityRole="button"
                    >
                      <View style={styles.gridIcon}>
                        <ServiceIcon name={PROVIDER_TYPE_CONFIG[d.type].icon} size={22} color={colors.brand} />
                      </View>
                      <Text variant="label" numberOfLines={1}>
                        {d.label}
                      </Text>
                    </PressScale>
                  </Appear>
                ))}
                {Array.from({ length: DIRECTORY_COLUMNS - row.length }, (_, i) => (
                  <View key={`gap-${i}`} style={{ flex: 1 }} />
                ))}
              </View>
            ))}
          </View>
        </View>

        <PressScale
          style={styles.shopRow}
          pressedStyle={{ backgroundColor: colors.brandMint, borderRadius: radius.lg }}
          scaleTo={0.98}
          onPress={() => router.push('/shop')}
          accessibilityRole="button"
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">Spare parts and car services</Text>
            <Text variant="caption" color={colors.inkSoft}>
              Compare prices from verified dealers and garages, then order or book.
            </Text>
            <Row gap={4} style={{ marginTop: space.xs }}>
              <Text variant="label" color={colors.brand}>
                Open the shop
              </Text>
              <Icon name="arrow-forward" size={14} color={colors.brand} />
            </Row>
          </View>
          <PartsArt width={96} />
        </PressScale>

        <Pressable style={styles.emergency} onPress={() => callNumber('999')} accessibilityRole="button">
          <Icon name="medkit" size={20} color={colors.danger} />
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong" color={colors.danger}>
              In an accident or in danger?
            </Text>
            <Text variant="caption" color={colors.inkSoft}>
              Call police on 999 or 112 first. Okoa is not an emergency service.
            </Text>
          </View>
        </Pressable>
      </ScrollView>

      <View style={[styles.header, { top: insets.top + space.sm }]}>
        <View style={styles.headerCard}>
          <Text variant="caption" color={colors.muted}>
            {greeting()}
            {user?.fullName ? `, ${firstName(user.fullName)}` : ''}
          </Text>
          <Row gap={4}>
            <Icon name="location" size={14} color={colors.brand} />
            <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
              {here.address ??
                (here.status === 'denied'
                  ? 'Location is off'
                  : here.location
                    ? 'Your current location'
                    : 'Finding you…')}
            </Text>
          </Row>
        </View>
        <Pressable
          style={styles.roundButton}
          onPress={() => void here.refresh()}
          accessibilityLabel="Recentre on my location"
        >
          <Icon name="locate" size={20} color={colors.ink} />
        </Pressable>
      </View>
    </View>
  );
}

function chunk<T>(list: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size));
  return rows;
}

function ServiceTile({
  option: cfg,
  primary,
  onPress,
  disabled,
}: {
  option: HelpOption;
  primary: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={[styles.tile, primary && styles.tilePrimary, disabled && { opacity: 0.45 }]}
      pressedStyle={[styles.tilePressed, primary && { backgroundColor: colors.brandPressed }]}
    >
      <View style={[styles.tileIcon, primary && { backgroundColor: 'rgba(255,255,255,0.18)' }]}>
        <ServiceIcon name={cfg.icon} size={26} color={primary ? '#fff' : colors.brand} />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="heading" color={primary ? '#fff' : colors.ink}>
          {cfg.label}
        </Text>
        <Text variant="caption" color={primary ? 'rgba(255,255,255,0.85)' : colors.muted}>
          {cfg.tagline}
        </Text>
      </View>
      <Icon name="arrow-forward" size={20} color={primary ? '#fff' : colors.subtle} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  shopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.brandSoft,
    overflow: 'hidden',
  },
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
  },
  headerCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    ...shadow.raised,
  },
  roundButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.raised,
  },
  sheet: {
    flex: 1,
    backgroundColor: colors.canvas,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  tilePrimary: { backgroundColor: colors.brand, borderColor: colors.brand },
  tilePressed: { backgroundColor: colors.canvas, borderRadius: radius.lg },
  tileIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridRow: { flexDirection: 'row', gap: space.sm },
  gridItem: {
    alignItems: 'center',
    gap: space.xs,
    paddingVertical: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  gridItemPressed: { backgroundColor: colors.brandSoft, borderRadius: radius.lg },
  gridIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emergency: {
    flexDirection: 'row',
    gap: space.md,
    alignItems: 'center',
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.dangerSoft,
  },
});
