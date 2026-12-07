import {
  Button,
  Card,
  Chip,
  colors,
  DEFAULT_CENTER,
  describeLocation,
  errorMessage,
  Map,
  Notice,
  radius,
  Row,
  Screen,
  space,
  Stepper,
  Text,
  TextField,
  useAuth,
} from '@okoa/mobile';
import {
  EDITABLE_PROVIDER_STATUSES,
  formatPhone,
  PROVIDER_TYPE_CONFIG,
  type LatLng,
  type ProviderProfileDTO,
  type ProviderUpdateInput,
} from '@okoa/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { useProviderProfile, useUpdateProvider } from '@/api';
import { currentPosition, requestLocationAccess } from '@/location';

export default function BusinessDetails() {
  const { data: provider } = useProviderProfile();
  if (!provider) return null;
  return <DetailsForm provider={provider} />;
}

const toText = (n: number | undefined) => (n ? String(n) : '');
const toAmount = (s: string) => {
  const n = Number(s.replace(/[^\d]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

function DetailsForm({ provider }: { provider: ProviderProfileDTO }) {
  const userPhone = useAuth((s) => s.user?.phone ?? '');
  const update = useUpdateProvider();
  const cfg = PROVIDER_TYPE_CONFIG[provider.type];
  const editable = EDITABLE_PROVIDER_STATUSES.includes(provider.status);

  const [location, setLocation] = useState<LatLng | null>(provider.location);
  const [mapCenter, setMapCenter] = useState<LatLng>(provider.location ?? DEFAULT_CENTER);
  const [locating, setLocating] = useState(false);
  const [address, setAddress] = useState(provider.address ?? '');
  const [contactPhone, setContactPhone] = useState(formatPhone(provider.contactPhone ?? userPhone));
  const [whatsapp, setWhatsapp] = useState(provider.whatsapp ? formatPhone(provider.whatsapp) : '');
  const [description, setDescription] = useState(provider.description ?? '');
  const [openingHours, setOpeningHours] = useState(provider.openingHours ?? '');
  const [services, setServices] = useState<string[]>(provider.services);
  const [radiusKm, setRadiusKm] = useState(provider.serviceRadiusKm);
  const [mobile, setMobile] = useState(provider.offersMobileService);
  const [petrol, setPetrol] = useState(toText(provider.fuelPrices?.petrol));
  const [diesel, setDiesel] = useState(toText(provider.fuelPrices?.diesel));
  const [error, setError] = useState<string | null>(null);

  const serviceOptions = [...new Set([...cfg.suggestedServices, ...services])];
  const canTravel = cfg.dispatchable && provider.type !== 'tow_operator';
  const valid = Boolean(location && address.trim().length >= 3 && contactPhone.trim().length >= 9);

  async function useMyLocation() {
    setLocating(true);
    try {
      const access = await requestLocationAccess();
      if (!access.foreground) {
        setError('Allow location access, or drag the map to your business.');
        return;
      }
      const here = await currentPosition();
      if (!here) return;
      setMapCenter(here);
      setLocation(here);
      if (!address.trim()) setAddress((await describeLocation(here)) ?? '');
    } finally {
      setLocating(false);
    }
  }

  function toggleService(name: string) {
    setServices((list) => (list.includes(name) ? list.filter((s) => s !== name) : [...list, name]));
  }

  async function save() {
    if (!location) return;
    setError(null);
    const input: ProviderUpdateInput = {
      location,
      address: address.trim(),
      contactPhone: contactPhone.trim(),
      whatsapp: whatsapp.trim() || null,
      description: description.trim() || null,
      openingHours: openingHours.trim() || null,
      services,
    };
    if (cfg.dispatchable) input.serviceRadiusKm = radiusKm;
    if (canTravel) input.offersMobileService = mobile;
    if (provider.type === 'fuel_station') input.fuelPrices = { petrol: toAmount(petrol), diesel: toAmount(diesel) };
    try {
      await update.mutateAsync(input);
      if (router.canGoBack()) router.back();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Screen
      footer={
        editable ? <Button title="Save" onPress={save} loading={update.isPending} disabled={!valid} /> : undefined
      }
      contentStyle={{ gap: space.xl }}
    >
      {!editable ? <Notice tone="info" title="Your details are locked while our team reviews them." /> : null}

      <View style={{ gap: space.sm }}>
        <Text variant="heading">Business location</Text>
        <Text variant="caption" color={colors.muted}>
          Move the map until the pin sits on your premises. Drivers are matched to you from here.
        </Text>
        <View style={{ borderRadius: radius.lg, overflow: 'hidden' }}>
          <Map
            style={{ height: 220 }}
            center={mapCenter}
            pickMode={editable}
            onCenterChange={setLocation}
            markers={!editable && location ? [{ id: 'me', coordinate: location, kind: 'place' }] : []}
          />
        </View>
        {editable ? (
          <Button
            title="Use my current location"
            icon="locate"
            variant="secondary"
            size="md"
            loading={locating}
            onPress={useMyLocation}
          />
        ) : null}
      </View>

      <TextField
        label="Address or landmark"
        value={address}
        onChangeText={setAddress}
        placeholder="e.g. Plot 12 Ggaba Road, opposite Total"
        editable={editable}
        maxLength={200}
      />

      <Card style={{ gap: space.lg }}>
        <TextField
          label="Phone customers should call"
          value={contactPhone}
          onChangeText={setContactPhone}
          keyboardType="phone-pad"
          editable={editable}
          maxLength={20}
        />
        <TextField
          label="WhatsApp (optional)"
          value={whatsapp}
          onChangeText={setWhatsapp}
          keyboardType="phone-pad"
          placeholder="Same as phone if left empty"
          editable={editable}
          maxLength={20}
        />
        <TextField
          label="Opening hours"
          value={openingHours}
          onChangeText={setOpeningHours}
          placeholder="e.g. Mon–Sat 8:00–19:00"
          editable={editable}
          maxLength={120}
        />
      </Card>

      <View style={{ gap: space.sm }}>
        <Text variant="heading">Services you offer</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {serviceOptions.map((name) => (
            <Chip
              key={name}
              label={name}
              selected={services.includes(name)}
              onPress={editable ? () => toggleService(name) : undefined}
            />
          ))}
        </View>
      </View>

      <TextField
        label="About your business (optional)"
        value={description}
        onChangeText={setDescription}
        placeholder="Years in business, brands you specialise in, anything drivers should know."
        multiline
        editable={editable}
        maxLength={500}
      />

      {provider.type === 'fuel_station' ? (
        <Card style={{ gap: space.lg }}>
          <Text variant="heading">Pump prices (UGX per litre)</Text>
          <Row gap={space.md} align="flex-start">
            <View style={{ flex: 1 }}>
              <TextField label="Petrol" value={petrol} onChangeText={setPetrol} keyboardType="number-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <TextField label="Diesel" value={diesel} onChangeText={setDiesel} keyboardType="number-pad" />
            </View>
          </Row>
        </Card>
      ) : null}

      {cfg.dispatchable ? (
        <Card style={{ gap: space.lg }}>
          {canTravel ? (
            <Row justify="space-between" gap={space.lg}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="bodyStrong">I go to customers</Text>
                <Text variant="caption" color={colors.muted}>
                  Turn off if drivers must come to your premises.
                </Text>
              </View>
              <Switch
                value={mobile}
                onValueChange={setMobile}
                disabled={!editable}
                trackColor={{ true: colors.brand, false: colors.lineStrong }}
                thumbColor="#fff"
              />
            </Row>
          ) : null}
          <View style={{ gap: space.sm }}>
            <Text variant="bodyStrong">How far will you travel?</Text>
            <Stepper value={radiusKm} onChange={setRadiusKm} min={1} max={60} format={(v) => `${v} km`} />
          </View>
        </Card>
      ) : null}

      {error ? <Notice tone="danger" title={error} /> : null}
    </Screen>
  );
}
