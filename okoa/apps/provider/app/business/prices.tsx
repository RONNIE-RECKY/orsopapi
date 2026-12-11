import {
  AmountField,
  Button,
  Card,
  colors,
  errorMessage,
  Notice,
  radius,
  Row,
  Screen,
  space,
  Text,
} from '@okoa/mobile';
import {
  EDITABLE_PROVIDER_STATUSES,
  formatMoney,
  FUEL_TYPES,
  JOB_TYPE_CONFIG,
  jobsPricedBy,
  PROVIDER_RATE_KEYS,
  RATE_FIELD_CONFIG,
  TYPICAL_FUEL_PRICES,
  TYPICAL_RATES,
  type FuelPrices,
  type FuelType,
  type ProviderProfileDTO,
  type RateCard,
  type RateKey,
} from '@okoa/shared';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useBilling, useProviderProfile, useUpdateProvider } from '@/api';

const FUEL_LABEL: Record<FuelType, string> = { petrol: 'Petrol', diesel: 'Diesel' };

export default function Prices() {
  const { data: provider } = useProviderProfile();
  if (!provider) return null;
  return <PriceForm provider={provider} />;
}

function PriceForm({ provider }: { provider: ProviderProfileDTO }) {
  const update = useUpdateProvider();
  const billing = useBilling();
  const editable = EDITABLE_PROVIDER_STATUSES.includes(provider.status);
  const keys = PROVIDER_RATE_KEYS[provider.type];
  const isStation = provider.type === 'fuel_station';

  const [rates, setRates] = useState<RateCard>(provider.rates);
  const [fuel, setFuel] = useState<FuelPrices>(provider.fuelPrices ?? {});
  const [error, setError] = useState<string | null>(null);

  const priced = useMemo(() => jobsPricedBy(provider.type, rates, fuel), [provider.type, rates, fuel]);
  const fee = billing.data?.plan;

  function setRate(key: RateKey, value: number | undefined) {
    setRates((r) => ({ ...r, [key]: value }));
  }

  async function save() {
    setError(null);
    // Send every key so a cleared field removes the old price.
    const patch = Object.fromEntries(keys.map((k) => [k, rates[k] || null])) as Record<RateKey, number | null>;
    try {
      await update.mutateAsync({
        rates: patch,
        ...(isStation ? { fuelPrices: { petrol: fuel.petrol || undefined, diesel: fuel.diesel || undefined } } : {}),
      });
      if (router.canGoBack()) router.back();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Screen
      footer={editable ? <Button title="Save prices" onPress={save} loading={update.isPending} /> : undefined}
      contentStyle={{ gap: space.xl }}
    >
      <View style={{ gap: space.sm }}>
        <Text variant="heading">Your prices</Text>
        <Text color={colors.muted}>
          Customers see these before they ask for help, and the price is fixed once you accept a job. You only receive
          the jobs you have priced.
        </Text>
      </View>

      {!editable ? <Notice tone="info" title="Prices are locked while our team reviews your business." /> : null}

      {isStation ? (
        <Card style={{ gap: space.lg }}>
          <View style={{ gap: 2 }}>
            <Text variant="bodyStrong">Pump prices</Text>
            <Text variant="caption" color={colors.muted}>
              Per litre. Used for fuel deliveries and shown to drivers nearby.
            </Text>
          </View>
          <Row gap={space.md} align="flex-start">
            {FUEL_TYPES.map((type) => (
              <View key={type} style={{ flex: 1 }}>
                <AmountField
                  label={FUEL_LABEL[type]}
                  value={fuel[type]}
                  onChange={(v) => setFuel((f) => ({ ...f, [type]: v }))}
                  placeholder={TYPICAL_FUEL_PRICES[type].toLocaleString('en-US')}
                  editable={editable}
                />
              </View>
            ))}
          </Row>
        </Card>
      ) : null}

      <Card style={{ gap: space.xl }}>
        {keys.map((key) => {
          const field = RATE_FIELD_CONFIG[key];
          return (
            <AmountField
              key={key}
              label={field.unit ? `${field.label} (${field.unit})` : field.label}
              value={rates[key] || undefined}
              onChange={(v) => setRate(key, v)}
              placeholder={TYPICAL_RATES[key].toLocaleString('en-US')}
              hint={`${field.hint} Typical: ${formatMoney(TYPICAL_RATES[key])}.`}
              editable={editable}
            />
          );
        })}
      </Card>

      <View style={{ gap: space.sm }}>
        <Text variant="micro" color={colors.muted}>
          JOBS YOU WILL RECEIVE
        </Text>
        {priced.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {priced.map((job) => (
              <View key={job} style={chip}>
                <Text variant="label" color={colors.brandPressed}>
                  {JOB_TYPE_CONFIG[job].label}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text variant="caption" color={colors.muted}>
            {provider.type === 'spare_parts'
              ? 'Spare parts shops sell through the shop catalogue rather than call-outs.'
              : 'Add at least one price to start receiving jobs.'}
          </Text>
        )}
      </View>

      {keys.includes('callout') ? (
        <Notice
          tone="info"
          title="Breakdowns are priced on site"
          body="When nobody knows the fault yet, the customer sees your call-out fee. Agree the repair with them after diagnosis and enter the final amount when you finish."
        />
      ) : null}

      {fee ? (
        <Text variant="caption" color={colors.muted}>
          Okoa keeps a {fee.serviceFeePercent}% service fee on each completed job and {fee.orderFeePercent}% on shop
          orders. Fuel itself is not charged a fee, only your delivery fee.
        </Text>
      ) : null}

      {error ? <Notice tone="danger" title={error} /> : null}
    </Screen>
  );
}

const chip = {
  paddingHorizontal: space.md,
  paddingVertical: 6,
  borderRadius: radius.pill,
  backgroundColor: colors.brandSoft,
} as const;
