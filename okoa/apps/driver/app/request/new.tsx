import {
  Button,
  Card,
  Chip,
  colors,
  describeLocation,
  errorMessage,
  IconBadge,
  Map,
  Notice,
  radius,
  Row,
  Screen,
  SectionTitle,
  space,
  Stepper,
  Text,
  TextField,
  useCurrentLocation,
} from '@okoa/mobile';
import {
  defaultJobFor,
  formatPriceRange,
  ISSUE_LABEL,
  ISSUE_TYPES,
  JOB_TYPE_CONFIG,
  jobOptionsFor,
  SERVICE_KIND_CONFIG,
  VEHICLE_CLASS_LABEL,
  VEHICLE_CLASSES,
  type CreateRequestInput,
  type EstimateRequestInput,
  type FuelType,
  type IssueType,
  type JobType,
  type LatLng,
  type PriceGuide,
  type ServiceKind,
  type VehicleClass,
} from '@okoa/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useCreateRequest, usePlaces, usePriceGuide, useVehicles } from '@/api';

interface Destination {
  key: string;
  location: LatLng;
  address: string | null;
}

export default function NewRequest() {
  const params = useLocalSearchParams<{ service?: string }>();
  const service: ServiceKind = params.service === 'tow' || params.service === 'fuel' ? params.service : 'mechanic';
  const kind = SERVICE_KIND_CONFIG[service];

  const here = useCurrentLocation();
  const [pickup, setPickup] = useState<LatLng | null>(null);
  const [pickupAddress, setPickupAddress] = useState<string | null>(null);
  const geocodeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [issue, setIssue] = useState<IssueType | null>(null);
  const [job, setJob] = useState<JobType>(defaultJobFor(service));
  const [fuelType, setFuelType] = useState<FuelType>('petrol');
  const [litres, setLitres] = useState(10);
  const [vehicleClass, setVehicleClass] = useState<VehicleClass>('car');
  const [destination, setDestination] = useState<Destination | null>(null);
  const [pickingDestination, setPickingDestination] = useState(false);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const vehicles = useVehicles();
  const garages = usePlaces('mechanic', service === 'tow' ? pickup : null);
  const create = useCreateRequest();

  useEffect(() => {
    if (here.location && !pickup) setPickup(here.location);
  }, [here.location, pickup]);

  useEffect(() => {
    const preferred = vehicles.data?.find((v) => v.isDefault) ?? vehicles.data?.[0];
    if (preferred && !vehicleId) {
      setVehicleId(preferred.id);
      setVehicleClass(preferred.vehicleClass);
    }
  }, [vehicles.data, vehicleId]);

  function onPickupMoved(center: LatLng) {
    setPickup(center);
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    geocodeTimer.current = setTimeout(async () => setPickupAddress(await describeLocation(center)), 600);
  }

  const jobOptions = jobOptionsFor(service, issue);

  function chooseIssue(next: IssueType) {
    setIssue(next);
    // Offer the fixed-price fix first; "not sure" stays available as a breakdown repair.
    setJob(jobOptionsFor(service, next)[0]!);
  }

  const guideInput = useMemo<EstimateRequestInput | null>(() => {
    if (!pickup) return null;
    if (service === 'mechanic') return issue ? { service, issue, job, pickup } : null;
    if (service === 'tow') return destination ? { service, issue, pickup, dropoff: destination.location } : null;
    return { service, pickup, fuel: { fuelType, litres } };
  }, [service, issue, job, pickup, destination, fuelType, litres]);
  const guide = usePriceGuide(guideInput);

  const ready = !!pickup && (service !== 'mechanic' || !!issue) && (service !== 'tow' || !!destination);

  async function submit() {
    if (!pickup) return;
    setError(null);
    const vehicle = vehicles.data?.find((v) => v.id === vehicleId);
    const base = {
      pickup: { location: pickup, address: pickupAddress },
      vehicle: vehicle
        ? {
            make: vehicle.make,
            model: vehicle.model,
            plate: vehicle.plate,
            color: vehicle.color,
            vehicleClass: vehicle.vehicleClass,
          }
        : null,
      notes: notes.trim() || null,
    };
    let input: CreateRequestInput;
    if (service === 'tow') {
      input = {
        ...base,
        service,
        issue,
        dropoff: { location: destination!.location, address: destination!.address },
        vehicle: base.vehicle ? { ...base.vehicle, vehicleClass } : null,
      };
    } else if (service === 'fuel') {
      input = { ...base, service, fuel: { fuelType, litres } };
    } else {
      input = { ...base, service, issue: issue!, job };
    }
    try {
      const created = await create.mutateAsync(input);
      router.replace(`/request/${created.id}`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: kind.label }} />
      <Screen
        footer={
          <>
            {guideInput ? <PriceSummary guide={guide.data} loading={guide.isFetching && !guide.data} /> : null}
            <Button
              title={`Request ${kind.label.toLowerCase()}`}
              onPress={submit}
              loading={create.isPending}
              disabled={!ready}
            />
          </>
        }
      >
        <View>
          <SectionTitle>Where is the vehicle?</SectionTitle>
          <Card padded={false} style={{ overflow: 'hidden' }}>
            <Map style={styles.map} center={pickup ?? here.location} pickMode onCenterChange={onPickupMoved} />
            <View style={{ padding: space.md, gap: 2 }}>
              <Text variant="bodyStrong" numberOfLines={2}>
                {pickupAddress ?? (pickup ? 'Pinned location' : 'Finding your location…')}
              </Text>
              <Text variant="caption" color={colors.muted}>
                Move the map so the pin sits exactly where your vehicle is.
              </Text>
            </View>
          </Card>
          {here.status === 'denied' ? (
            <View style={{ marginTop: space.sm }}>
              <Notice
                tone="warning"
                title="Location permission is off"
                body="Turn it on in Settings, or move the map to your position manually."
              />
            </View>
          ) : null}
        </View>

        {service === 'mechanic' ? (
          <View>
            <SectionTitle>What’s wrong?</SectionTitle>
            <View style={styles.wrap}>
              {ISSUE_TYPES.filter((i) => i !== 'accident').map((i) => (
                <Chip key={i} label={ISSUE_LABEL[i]} selected={issue === i} onPress={() => chooseIssue(i)} />
              ))}
            </View>
          </View>
        ) : null}

        {service === 'mechanic' && jobOptions.length > 1 ? (
          <View>
            <SectionTitle>What do you need?</SectionTitle>
            <View style={{ gap: space.sm }}>
              {jobOptions.map((option) => (
                <JobOption key={option} job={option} selected={job === option} onPress={() => setJob(option)} />
              ))}
            </View>
          </View>
        ) : null}

        {service === 'tow' ? (
          <>
            <View>
              <SectionTitle>Vehicle type</SectionTitle>
              <View style={styles.wrap}>
                {VEHICLE_CLASSES.map((c) => (
                  <Chip
                    key={c}
                    label={VEHICLE_CLASS_LABEL[c]}
                    selected={vehicleClass === c}
                    onPress={() => setVehicleClass(c)}
                  />
                ))}
              </View>
            </View>
            <View>
              <SectionTitle>Tow it to</SectionTitle>
              <View style={styles.wrap}>
                {(garages.data ?? []).slice(0, 4).map((g) => (
                  <Chip
                    key={g.id}
                    icon="shield-checkmark"
                    label={g.businessName}
                    selected={destination?.key === g.id}
                    onPress={() => {
                      setPickingDestination(false);
                      setDestination({ key: g.id, location: g.location, address: g.businessName });
                    }}
                  />
                ))}
                <Chip
                  icon="map"
                  label="Somewhere else"
                  selected={pickingDestination}
                  onPress={() => {
                    setPickingDestination(true);
                    setDestination(null);
                  }}
                />
              </View>
              {pickingDestination ? (
                <Card padded={false} style={{ overflow: 'hidden', marginTop: space.sm }}>
                  <Map
                    style={styles.map}
                    center={pickup}
                    pickMode
                    showsUserLocation={false}
                    onCenterChange={async (c) =>
                      setDestination({ key: 'custom', location: c, address: await describeLocation(c) })
                    }
                  />
                  <Text variant="caption" color={colors.muted} style={{ padding: space.md }}>
                    {destination?.address ?? 'Move the map to the drop-off point.'}
                  </Text>
                </Card>
              ) : null}
            </View>
          </>
        ) : null}

        {service === 'fuel' ? (
          <>
            <View>
              <SectionTitle>Fuel type</SectionTitle>
              <Row>
                <Chip label="Petrol" selected={fuelType === 'petrol'} onPress={() => setFuelType('petrol')} />
                <Chip label="Diesel" selected={fuelType === 'diesel'} onPress={() => setFuelType('diesel')} />
              </Row>
            </View>
            <View>
              <SectionTitle>How much?</SectionTitle>
              <Stepper value={litres} onChange={setLitres} step={5} min={5} max={40} format={(v) => `${v} litres`} />
              <Text variant="caption" color={colors.muted} style={{ marginTop: space.xs }}>
                Enough to reach the nearest station. Delivered in a sealed jerrycan.
              </Text>
            </View>
          </>
        ) : null}

        <View>
          <SectionTitle
            action={
              <Text variant="label" color={colors.brand} onPress={() => router.push('/vehicles')}>
                {vehicles.data?.length ? 'Manage' : 'Add vehicle'}
              </Text>
            }
          >
            Vehicle
          </SectionTitle>
          {vehicles.data?.length ? (
            <View style={styles.wrap}>
              {vehicles.data.map((v) => (
                <Chip
                  key={v.id}
                  icon="car"
                  label={`${v.make} ${v.model} · ${v.plate}`}
                  selected={vehicleId === v.id}
                  onPress={() => setVehicleId(vehicleId === v.id ? null : v.id)}
                />
              ))}
            </View>
          ) : (
            <Text variant="caption" color={colors.muted}>
              Optional. Adding your car helps the provider find you and bring the right tools.
            </Text>
          )}
        </View>

        <TextField
          label="Anything else we should know?"
          value={notes}
          onChangeText={setNotes}
          placeholder="e.g. Parked outside the Shell station, white Premio"
          multiline
          maxLength={500}
        />

        {error ? <Notice tone="danger" title={error} /> : null}
      </Screen>
    </>
  );
}

function JobOption({ job, selected, onPress }: { job: JobType; selected: boolean; onPress: () => void }) {
  const config = JOB_TYPE_CONFIG[job];
  const fixed = config.pricing === 'fixed';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={[styles.option, selected && styles.optionSelected]}
    >
      <IconBadge
        glyph={config.icon}
        size={40}
        color={selected ? colors.brand : colors.inkSoft}
        background={selected ? colors.brandSoft : colors.canvas}
      />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong">{job === 'repair' ? 'Not sure, send a mechanic' : config.label}</Text>
        <Text variant="caption" color={colors.muted}>
          {fixed ? `${config.description} Fixed price.` : config.description}
        </Text>
      </View>
    </Pressable>
  );
}

/** The price line above the request button: a fixed price, or the call-out for a repair. */
function PriceSummary({ guide, loading }: { guide: PriceGuide | undefined; loading: boolean }) {
  if (!guide) {
    return loading ? <ActivityIndicator color={colors.brand} style={{ alignSelf: 'flex-start' }} /> : null;
  }
  const fixed = guide.mode === 'fixed';
  const source = guide.sampleSize
    ? guide.sampleSize === 1
      ? 'from 1 provider nearby'
      : `from ${guide.sampleSize} providers nearby`
    : 'typical market price';
  return (
    <View style={{ gap: 2 }}>
      <Row justify="space-between" gap={space.md}>
        <Text variant="caption" color={colors.muted} style={{ flex: 1 }}>
          {fixed ? `Fixed price, ${source}` : `Call-out fee, ${source}`}
        </Text>
        <Text variant="bodyStrong">{formatPriceRange(guide)}</Text>
      </Row>
      <Text variant="caption" color={colors.subtle}>
        {fixed
          ? 'You see the exact price when a provider accepts. Pay them directly; no booking fee.'
          : 'The repair is priced after diagnosis and agreed with you before work starts. Pay the mechanic directly.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  optionSelected: { borderColor: colors.brand },
  map: { height: 200, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
