import {
  callNumber,
  Card,
  colors,
  Divider,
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
import { formatPhone, PROVIDER_TYPE_CONFIG } from '@okoa/shared';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useProviderProfile, useSetAvailability } from '@/api';
import { stopBackgroundUpdates } from '@/location';
import { SUPPORT_PHONE } from '@/support';

export default function Account() {
  const user = useAuth((s) => s.user);
  const { data: provider } = useProviderProfile();
  const availability = useSetAvailability();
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
            icon="document-text-outline"
            title="Documents"
            subtitle={pendingDocs ? `${pendingDocs} awaiting review` : 'All verified'}
            onPress={() => router.push('/business/documents')}
          />
        </Card>
      </View>

      <View>
        <SectionTitle>Account</SectionTitle>
        <Card padded={false}>
          <ListRow icon="call-outline" title="Signed in as" subtitle={user ? formatPhone(user.phone) : null} />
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
