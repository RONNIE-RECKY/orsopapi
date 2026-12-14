import {
  Appear,
  Button,
  colors,
  errorMessage,
  Icon,
  Map,
  Notice,
  Pulse,
  radius,
  Row,
  SectionTitle,
  shadow,
  space,
  Text,
  useCurrentLocation,
  useSocketEvent,
  type MapMarker,
} from '@okoa/mobile';
import {
  formatMoney,
  FUEL_TYPE_LABEL,
  FUEL_TYPES,
  PROVIDER_TYPE_CONFIG,
  type FuelType,
  type OfferDTO,
  type ProviderProfileDTO,
} from '@okoa/shared';
import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  keys,
  useAcceptOffer,
  useDeclineOffer,
  useJobs,
  useOffers,
  useProviderProfile,
  useSetAvailability,
  useStats,
  useUpdateProvider,
} from '@/api';
import { ActionSheet } from '@/components/ActionSheet';
import { JobCard } from '@/components/JobCard';
import { OfferCard } from '@/components/OfferCard';
import { currentPosition, getLocationAccess, requestLocationAccess, usePosition } from '@/location';

export default function Home() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const qc = useQueryClient();
  const { data: provider } = useProviderProfile();
  const online = provider?.isOnline ?? false;
  const activeJobs = useJobs('active');
  const activeJob = activeJobs.data?.[0] ?? null;
  const offers = useOffers(online && !activeJob);
  const accept = useAcceptOffer();
  const decline = useDeclineOffer();
  const here = useCurrentLocation();
  const live = usePosition((s) => s.position);
  const position = live ?? here.location;
  const [error, setError] = useState<string | null>(null);

  useSocketEvent('offer:new', (offer) => {
    qc.setQueryData<OfferDTO[]>(keys.offers, (list = []) => [offer, ...list.filter((o) => o.id !== offer.id)]);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
  });

  useSocketEvent('offer:closed', ({ offerId }) => {
    qc.setQueryData<OfferDTO[]>(keys.offers, (list = []) => list.filter((o) => o.id !== offerId));
  });

  useSocketEvent('request:updated', (job) => {
    qc.setQueryData(keys.job(job.id), job);
    void qc.invalidateQueries({ queryKey: ['jobs'] });
  });

  const dropOffer = useCallback(
    (offerId: string) => qc.setQueryData<OfferDTO[]>(keys.offers, (list = []) => list.filter((o) => o.id !== offerId)),
    [qc],
  );

  async function acceptOffer(offer: OfferDTO) {
    setError(null);
    try {
      const job = await accept.mutateAsync(offer.id);
      router.push(`/job/${job.id}`);
    } catch (err) {
      dropOffer(offer.id);
      setError(errorMessage(err));
    }
  }

  const markers = useMemo<MapMarker[]>(() => {
    const list: MapMarker[] = [];
    if (position) list.push({ id: 'me', coordinate: position, kind: 'provider', icon: 'navigate' });
    for (const o of offers.data ?? []) {
      list.push({ id: o.id, coordinate: o.request.pickup.location, kind: 'pickup' });
    }
    if (activeJob) list.push({ id: activeJob.id, coordinate: activeJob.pickup.location, kind: 'pickup' });
    return list;
  }, [position, offers.data, activeJob]);

  if (!provider) return null;
  const pending = (offers.data ?? []).filter((o) => o.status === 'pending');

  return (
    <View style={styles.root}>
      <Map
        style={{ height: Math.round(height * 0.34) + radius.xl }}
        center={position}
        markers={markers}
        fitToMarkers={markers.length > 1}
        showsUserLocation={false}
        bottomInset={radius.xl}
      />

      <ScrollView
        style={[styles.sheet, { marginTop: -radius.xl }]}
        contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: space.xxxl }}
      >
        {error ? <Notice tone="warning" title={error} /> : null}
        <AccountAlerts provider={provider} />

        {activeJob ? (
          <View>
            <SectionTitle>Current job</SectionTitle>
            <JobCard job={activeJob} highlight />
          </View>
        ) : online ? (
          pending.length ? (
            <View style={{ gap: space.md }}>
              {pending.map((offer, i) => (
                <Appear key={offer.id} index={i}>
                  <OfferCard
                    offer={offer}
                    accepting={accept.isPending && accept.variables === offer.id}
                    onAccept={() => void acceptOffer(offer)}
                    onDecline={() => decline.mutate(offer.id)}
                    onExpire={() => dropOffer(offer.id)}
                  />
                </Appear>
              ))}
            </View>
          ) : (
            <Waiting provider={provider} />
          )
        ) : (
          <Offline provider={provider} />
        )}

        {provider.type === 'fuel_station' ? <PumpCard provider={provider} /> : null}
        {online ? <BackgroundHint /> : null}
        <Today />
      </ScrollView>

      <View style={[styles.header, { top: insets.top + space.sm }]}>
        <AvailabilityCard provider={provider} onError={setError} />
      </View>
    </View>
  );
}

function AvailabilityCard({
  provider,
  onError,
}: {
  provider: ProviderProfileDTO;
  onError: (message: string | null) => void;
}) {
  const availability = useSetAvailability();
  const [disclosure, setDisclosure] = useState(false);
  const online = provider.isOnline;
  const takesJobs = PROVIDER_TYPE_CONFIG[provider.type].dispatchable && provider.offersMobileService;

  async function toggle(next: boolean) {
    onError(null);
    if (!next) {
      await availability.mutateAsync({ online: false }).catch((err) => onError(errorMessage(err)));
      return;
    }
    // App store policy: explain background location before the system prompt.
    if (Platform.OS !== 'web' && !(await getLocationAccess()).background) {
      setDisclosure(true);
      return;
    }
    await goOnline(false);
  }

  async function goOnline(askBackground: boolean) {
    try {
      const access = await requestLocationAccess(askBackground);
      if (!access.foreground) {
        onError('Turn on location access so we can send you jobs nearby.');
        return;
      }
      const location = (await currentPosition()) ?? undefined;
      await availability.mutateAsync({ online: true, location });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  return (
    <View style={styles.headerCard}>
      <View style={[styles.dot, { backgroundColor: online ? colors.success : colors.subtle }]} />
      <View style={{ flex: 1 }}>
        <Text variant="heading">{online ? 'You’re online' : 'You’re offline'}</Text>
        <Text variant="caption" color={colors.muted} numberOfLines={1}>
          {takesJobs
            ? online
              ? `Receiving jobs within ${provider.serviceRadiusKm} km`
              : 'Go online to receive jobs'
            : 'Drivers find you in the directory'}
        </Text>
      </View>
      {availability.isPending ? (
        <ActivityIndicator color={colors.brand} />
      ) : takesJobs ? (
        <Switch
          value={online}
          onValueChange={(v) => void toggle(v)}
          trackColor={{ true: colors.success, false: colors.lineStrong }}
          thumbColor="#fff"
          accessibilityLabel={online ? 'Go offline' : 'Go online'}
        />
      ) : null}
      <ActionSheet
        visible={disclosure}
        title="Share your location while online"
        message="Okoa Partner collects your location to send you nearby jobs and to show customers you are on the way, including when the app is closed or not in use. Sharing stops when you go offline."
        options={[
          { label: 'Allow location access', icon: 'location-outline', onPress: () => void goOnline(true) },
          { label: 'Only while the app is open', icon: 'phone-portrait-outline', onPress: () => void goOnline(false) },
        ]}
        onClose={() => setDisclosure(false)}
      />
    </View>
  );
}

function Waiting({ provider }: { provider: ProviderProfileDTO }) {
  return (
    <View style={styles.state}>
      <Pulse size={112}>
        <View style={styles.pulse}>
          <Icon name="radio" size={28} color={colors.success} />
        </View>
      </Pulse>
      <Text variant="heading" align="center">
        Looking for jobs near you
      </Text>
      <Text color={colors.muted} align="center">
        Keep the app open or in the background. New jobs ring your phone and must be accepted within a minute.
      </Text>
      <Text variant="caption" color={colors.subtle} align="center">
        {PROVIDER_TYPE_CONFIG[provider.type].plural} within {provider.serviceRadiusKm} km get offers first-come, nearest
        first.
      </Text>
    </View>
  );
}

function Offline({ provider }: { provider: ProviderProfileDTO }) {
  const takesJobs = PROVIDER_TYPE_CONFIG[provider.type].dispatchable && provider.offersMobileService;
  return (
    <View style={styles.state}>
      <View style={[styles.pulse, { backgroundColor: colors.canvas }]}>
        <Icon name="moon" size={26} color={colors.muted} />
      </View>
      <Text variant="heading" align="center">
        {takesJobs ? 'You’re not receiving jobs' : 'Your business is listed'}
      </Text>
      <Text color={colors.muted} align="center">
        {takesJobs
          ? 'Switch on when you are ready to take breakdown, tow or fuel jobs nearby.'
          : 'Drivers nearby can see your business, call you and get directions.'}
      </Text>
    </View>
  );
}

/** Things that stop the business getting work, with the way to fix them. */
function AccountAlerts({ provider }: { provider: ProviderProfileDTO }) {
  const takesJobs = PROVIDER_TYPE_CONFIG[provider.type].dispatchable && provider.offersMobileService;
  if (provider.billingOverdue) {
    return (
      <View style={{ gap: space.sm }}>
        <Notice
          tone="danger"
          title="Your account is paused"
          body="Your Okoa balance is overdue. Pay it to receive jobs and shop orders again."
        />
        <Button title="Pay now" size="md" onPress={() => router.push('/billing')} />
      </View>
    );
  }
  if (takesJobs && !provider.pricedJobs.length) {
    return (
      <View style={{ gap: space.sm }}>
        <Notice
          tone="warning"
          title="Set your prices to receive jobs"
          body="Customers see your price before they ask for help. You are only offered the jobs you have priced."
        />
        <Button title="Set prices" size="md" variant="secondary" onPress={() => router.push('/business/prices')} />
      </View>
    );
  }
  return null;
}

/** What drivers see when they choose a station, with stock switches for when a tank runs dry. */
function PumpCard({ provider }: { provider: ProviderProfileDTO }) {
  const update = useUpdateProvider();
  const [error, setError] = useState<string | null>(null);
  const sold = FUEL_TYPES.filter((t) => provider.fuelPrices?.[t]);

  async function setStock(type: FuelType, inStock: boolean) {
    setError(null);
    const list = provider.fuelOutOfStock.filter((t) => t !== type);
    try {
      await update.mutateAsync({ fuelOutOfStock: inStock ? list : [...list, type] });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <View>
      <SectionTitle
        action={
          <Pressable onPress={() => router.push('/business/prices')} hitSlop={8} accessibilityRole="button">
            <Text variant="label" color={colors.brand}>
              Edit prices
            </Text>
          </Pressable>
        }
      >
        Pump prices
      </SectionTitle>
      <View style={styles.week}>
        {sold.length ? (
          sold.map((type, i) => {
            const inStock = !provider.fuelOutOfStock.includes(type);
            return (
              <Row key={type} gap={space.md} style={i > 0 ? { marginTop: space.md } : undefined}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">{FUEL_TYPE_LABEL[type]}</Text>
                  <Text variant="caption" color={inStock ? colors.muted : colors.danger}>
                    {formatMoney(provider.fuelPrices![type]!)} a litre · {inStock ? 'in stock' : 'out of stock'}
                  </Text>
                </View>
                <Switch
                  value={inStock}
                  disabled={update.isPending}
                  onValueChange={(on) => void setStock(type, on)}
                  trackColor={{ true: colors.success, false: colors.lineStrong }}
                  thumbColor="#fff"
                  accessibilityLabel={`${FUEL_TYPE_LABEL[type]} in stock`}
                />
              </Row>
            );
          })
        ) : (
          <Text color={colors.muted}>Add your pump prices so drivers can order fuel from you.</Text>
        )}
        <Text variant="caption" color={colors.subtle} style={{ marginTop: space.md }}>
          {provider.isOnline
            ? 'Drivers nearby can choose your station while you are online.'
            : 'Drivers can only choose your station while you are online.'}
        </Text>
        {error ? <Notice tone="danger" title={error} /> : null}
      </View>
    </View>
  );
}

/** Background location keeps offers coming when the app is not on screen. */
function BackgroundHint() {
  const [needed, setNeeded] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    void getLocationAccess().then((a) => setNeeded(a.foreground && !a.background));
  }, []);
  if (!needed) return null;
  return (
    <Notice
      tone="warning"
      title="Allow location “All the time”"
      body="Otherwise you stop receiving jobs when the app is closed. Change it in Settings › Location."
    />
  );
}

function Today() {
  const { data } = useStats();
  if (!data) return null;
  const tiles: { label: string; value: string }[] = [
    { label: 'Earned today', value: formatMoney(data.earningsToday, data.currency) },
    { label: 'Jobs today', value: String(data.jobsToday) },
    { label: 'Rating', value: data.ratingCount ? data.ratingAvg.toFixed(1) : '–' },
    {
      label: 'Acceptance',
      value: data.acceptanceRate === null ? '–' : `${Math.round(data.acceptanceRate * 100)}%`,
    },
  ];
  return (
    <View>
      <SectionTitle>Today</SectionTitle>
      <View style={styles.tiles}>
        {tiles.map((t) => (
          <View key={t.label} style={styles.tile}>
            <Text variant="caption" color={colors.muted}>
              {t.label}
            </Text>
            <Text variant="title">{t.value}</Text>
          </View>
        ))}
      </View>
      <Row justify="space-between" style={styles.week}>
        <Text color={colors.muted}>This week</Text>
        <Text variant="bodyStrong">{formatMoney(data.earningsWeek, data.currency)}</Text>
      </Row>
      {data.openOrders ? (
        <Pressable
          onPress={() => router.push('/orders')}
          accessibilityRole="button"
          style={({ pressed }) => [styles.week, pressed && { opacity: 0.85 }]}
        >
          <Row justify="space-between">
            <Row gap={space.sm}>
              <Icon name="cart-outline" size={18} color={colors.brand} />
              <Text variant="bodyStrong">
                {data.openOrders === 1 ? '1 open shop order' : `${data.openOrders} open shop orders`}
              </Text>
            </Row>
            <Icon name="chevron-forward" size={18} color={colors.subtle} />
          </Row>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: { position: 'absolute', left: space.lg, right: space.lg },
  headerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    ...shadow.raised,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  sheet: {
    flex: 1,
    backgroundColor: colors.canvas,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
  },
  state: {
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xl,
    paddingHorizontal: space.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
  },
  pulse: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.successSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    width: '48.5%',
    flexGrow: 1,
    gap: space.xs,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  week: {
    marginTop: space.sm,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
});
