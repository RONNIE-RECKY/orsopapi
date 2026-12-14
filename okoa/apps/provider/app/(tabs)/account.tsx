import {
  callNumber,
  Card,
  colors,
  Divider,
  formatDate,
  IconBadge,
  ListRow,
  openWhatsApp,
  Row,
  Screen,
  SectionTitle,
  space,
  Stars,
  Text,
  useAuth,
  VerifiedBadge,
} from '@okoa/mobile';
import {
  BILLING_STANDING_LABEL,
  formatMoney,
  formatPhone,
  JOB_TYPE_CONFIG,
  PROVIDER_TYPE_CONFIG,
  type BillingSummaryDTO,
} from '@okoa/shared';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useBilling, useCatalog, useProviderProfile, useSetAvailability } from '@/api';
import { stopBackgroundUpdates } from '@/location';
import { SUPPORT_PHONE } from '@/support';

export default function Account() {
  const user = useAuth((s) => s.user);
  const { data: provider } = useProviderProfile();
  const availability = useSetAvailability();
  const catalog = useCatalog();
  const billing = useBilling();
  if (!provider) return null;

  const cfg = PROVIDER_TYPE_CONFIG[provider.type];
  const pendingDocs = provider.documents.filter((d) => d.status === 'pending').length;

  async function signOut() {
    if (provider?.isOnline) await availability.mutateAsync({ online: false }).catch(() => undefined);
    await stopBackgroundUpdates();
    await useAuth.getState().signOut();
  }

  return (
    <Screen>
      <Card style={{ gap: space.md }}>
        <Row gap={space.md}>
          <IconBadge glyph={cfg.icon} size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="heading" numberOfLines={2}>
              {provider.businessName}
            </Text>
            <Text variant="caption" color={colors.muted} numberOfLines={1}>
              {cfg.label} · {provider.ownerName}
            </Text>
          </View>
        </Row>
        <Divider />
        <Row justify="space-between">
          <VerifiedBadge />
          <Row gap={space.sm}>
            <Stars value={provider.ratingAvg} size={12} />
            <Text variant="caption" color={colors.muted}>
              {provider.ratingCount ? provider.ratingAvg.toFixed(1) : 'New'} ·{' '}
              {provider.jobsCompleted === 1 ? '1 job' : `${provider.jobsCompleted} jobs`}
            </Text>
          </Row>
        </Row>
      </Card>

      <View>
        <SectionTitle>Business</SectionTitle>
        <Card padded={false}>
          <ListRow
            icon="location-outline"
            title="Location, contacts and services"
            subtitle={provider.address}
            onPress={() => router.push('/business/details')}
          />
          <Divider inset={64} />
          <ListRow
            icon="pricetag-outline"
            title="Prices"
            subtitle={
              provider.pricedJobs.length
                ? provider.pricedJobs.map((j) => JOB_TYPE_CONFIG[j].label).join(', ')
                : !cfg.dispatchable
                  ? 'Delivery fee for shop orders'
                  : 'Not set: you won’t receive jobs'
            }
            onPress={() => router.push('/business/prices')}
          />
          <Divider inset={64} />
          <ListRow
            icon="document-text-outline"
            title="Documents"
            subtitle={pendingDocs ? `${pendingDocs} awaiting review` : 'All verified'}
            onPress={() => router.push('/business/documents')}
          />
        </Card>
      </View>

      <View>
        <SectionTitle>Shop and billing</SectionTitle>
        <Card padded={false}>
          <ListRow
            icon="pricetags-outline"
            title="Shop catalogue"
            subtitle={
              catalog.data
                ? catalog.data.length
                  ? `${catalog.data.length} ${catalog.data.length === 1 ? 'item' : 'items'} listed`
                  : 'List the parts and services you sell'
                : null
            }
            onPress={() => router.push('/catalog')}
          />
          <Divider inset={64} />
          <ListRow
            icon="wallet-outline"
            iconColor={billing.data?.standing === 'overdue' ? colors.danger : colors.inkSoft}
            title="Billing"
            subtitle={billingSubtitle(billing.data)}
            onPress={() => router.push('/billing')}
          />
        </Card>
      </View>

      <View>
        <SectionTitle>Account</SectionTitle>
        <Card padded={false}>
          <ListRow icon="call-outline" title="Signed in as" subtitle={user ? formatPhone(user.phone) : null} />
          <Divider inset={64} />
          <ListRow
            icon="shield-checkmark-outline"
            title="Where you’re signed in"
            subtitle="See and sign out other phones"
            onPress={() => router.push('/devices')}
          />
          {SUPPORT_PHONE ? (
            <>
              <Divider inset={64} />
              <ListRow
                icon="logo-whatsapp"
                title="Partner support"
                subtitle="Questions about jobs, payments or your documents"
                onPress={() => openWhatsApp(SUPPORT_PHONE, `Hello, this is ${provider.businessName} on Okoa Partner.`)}
              />
              <Divider inset={64} />
              <ListRow icon="headset-outline" title="Call support" onPress={() => callNumber(SUPPORT_PHONE)} />
            </>
          ) : null}
        </Card>
      </View>

      <Card padded={false}>
        <ListRow icon="log-out-outline" title="Sign out" destructive chevron={false} onPress={() => void signOut()} />
      </Card>

      <Text variant="caption" color={colors.subtle} align="center">
        Okoa Partner {Constants.expoConfig?.version}
      </Text>
    </Screen>
  );
}

function billingSubtitle(summary: BillingSummaryDTO | undefined): string | null {
  if (!summary) return null;
  const { standing, balance, plan } = summary;
  if (standing === 'trial' && summary.trialEndsAt) return `Free trial until ${formatDate(summary.trialEndsAt)}`;
  if (balance > 0) return `${formatMoney(balance, plan.currency)} · ${BILLING_STANDING_LABEL[standing]}`;
  return BILLING_STANDING_LABEL[standing];
}
