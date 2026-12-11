import {
  Button,
  callNumber,
  Card,
  colors,
  Divider,
  errorMessage,
  Icon,
  IconBadge,
  ListRow,
  Notice,
  openWhatsApp,
  Pill,
  radius,
  Row,
  Screen,
  space,
  Text,
  useAuth,
  type IconName,
} from '@okoa/mobile';
import {
  EDITABLE_PROVIDER_STATUSES,
  JOB_TYPE_CONFIG,
  PROVIDER_STATUS_LABEL,
  PROVIDER_TYPE_CONFIG,
  type ProviderProfileDTO,
} from '@okoa/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useProviderProfile, useSubmitForReview } from '@/api';
import { stopBackgroundUpdates } from '@/location';
import { PROVIDER_STATUS_TONE, SUPPORT_PHONE } from '@/support';

export default function SetupHub() {
  const insets = useSafeAreaInsets();
  const profile = useProviderProfile();
  const provider = profile.data;

  return (
    <Screen
      edges={['bottom']}
      refreshing={profile.isRefetching}
      onRefresh={() => void profile.refetch()}
      contentStyle={{ paddingTop: insets.top + space.xl, gap: space.xl }}
    >
      {provider ? <Progress provider={provider} /> : <Intro />}
      <Footer />
    </Screen>
  );
}

const JOURNEY: { icon: IconName; title: string; body: string }[] = [
  { icon: 'storefront', title: 'Tell us about your business', body: 'Type of business, name and owner.' },
  { icon: 'location', title: 'Location and contacts', body: 'Where you work and how customers reach you.' },
  { icon: 'document-text', title: 'Upload documents', body: 'National ID, licences and photos of your premises.' },
  { icon: 'pricetag', title: 'Set your prices', body: 'What you charge for the jobs you take.' },
  {
    icon: 'shield-checkmark',
    title: 'Verification by our team',
    body: 'We check every document, usually within one or two working days.',
  },
];

function Intro() {
  return (
    <>
      <View style={{ gap: space.sm }}>
        <Text variant="display">Set up your business</Text>
        <Text color={colors.muted}>It takes about ten minutes. Have your National ID and trading licence ready.</Text>
      </View>
      <Card style={{ gap: space.lg }}>
        {JOURNEY.map((step, i) => (
          <Row key={step.title} gap={space.md} align="flex-start">
            <View style={styles.stepNumber}>
              <Text variant="label" color={colors.brandPressed}>
                {i + 1}
              </Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="bodyStrong">{step.title}</Text>
              <Text variant="caption" color={colors.muted}>
                {step.body}
              </Text>
            </View>
          </Row>
        ))}
      </Card>
      <Button title="Start" onPress={() => router.push('/setup/business')} />
    </>
  );
}

function Progress({ provider }: { provider: ProviderProfileDTO }) {
  const submit = useSubmitForReview();
  const [error, setError] = useState<string | null>(null);
  const cfg = PROVIDER_TYPE_CONFIG[provider.type];
  const editable = EDITABLE_PROVIDER_STATUSES.includes(provider.status);

  const required = provider.requirements.filter((r) => r.required);
  const uploaded = required.filter((r) => r.status === 'pending' || r.status === 'approved').length;
  const needsFixing = provider.requirements.filter((r) => r.status === 'rejected').length;
  const detailsDone = Boolean(provider.location && provider.address && provider.contactPhone);
  const docsDone = uploaded === required.length && needsFixing === 0;
  const pricesDone = provider.type === 'spare_parts' || provider.pricedJobs.length > 0;

  async function send() {
    setError(null);
    try {
      await submit.mutateAsync();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <Row gap={space.md}>
        <IconBadge glyph={cfg.icon} size={52} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="title" numberOfLines={1}>
            {provider.businessName}
          </Text>
          <Row gap={space.sm}>
            <Text variant="caption" color={colors.muted}>
              {cfg.label}
            </Text>
            <Pill label={PROVIDER_STATUS_LABEL[provider.status]} tone={PROVIDER_STATUS_TONE[provider.status]} />
          </Row>
        </View>
      </Row>

      <StatusNotice provider={provider} />

      <Card padded={false}>
        <ListRow
          icon={detailsDone ? 'checkmark-circle' : 'location-outline'}
          iconColor={detailsDone ? colors.success : colors.inkSoft}
          title="Location and contacts"
          subtitle={detailsDone ? provider.address : 'Pin your business on the map and add a phone number'}
          onPress={() => router.push('/business/details')}
        />
        <Divider inset={56} />
        <ListRow
          icon={pricesDone ? 'checkmark-circle' : 'pricetag-outline'}
          iconColor={pricesDone ? colors.success : colors.inkSoft}
          title="Your prices"
          subtitle={
            provider.pricedJobs.length
              ? provider.pricedJobs.map((j) => JOB_TYPE_CONFIG[j].label).join(', ')
              : provider.type === 'spare_parts'
                ? 'Delivery fee for shop orders'
                : 'What you charge customers. Needed before you can go online.'
          }
          onPress={() => router.push('/business/prices')}
        />
        <Divider inset={56} />
        <ListRow
          icon={docsDone ? 'checkmark-circle' : needsFixing ? 'alert-circle' : 'document-text-outline'}
          iconColor={docsDone ? colors.success : needsFixing ? colors.danger : colors.inkSoft}
          title="Documents"
          subtitle={
            needsFixing
              ? `${needsFixing} ${needsFixing === 1 ? 'document needs' : 'documents need'} replacing`
              : `${uploaded} of ${required.length} required uploaded`
          }
          onPress={() => router.push('/business/documents')}
        />
      </Card>

      <Card padded={false}>
        <ListRow
          icon="pricetags-outline"
          title="Shop catalogue"
          subtitle="Optional. List parts and services drivers can order from you."
          onPress={() => router.push('/catalog')}
        />
      </Card>

      {editable ? (
        <View style={{ gap: space.sm }}>
          {error ? <Notice tone="danger" title={error} /> : null}
          <Button
            title={provider.status === 'changes_requested' ? 'Send for review again' : 'Send for review'}
            onPress={send}
            loading={submit.isPending}
            disabled={!provider.canSubmit || !detailsDone}
          />
          {!provider.canSubmit || !detailsDone ? (
            <Text variant="caption" color={colors.muted} align="center">
              Finish both steps above to send your business for verification.
            </Text>
          ) : null}
        </View>
      ) : null}

      {provider.status === 'pending_review' ? <WhatsNext /> : null}
    </>
  );
}

function StatusNotice({ provider }: { provider: ProviderProfileDTO }) {
  switch (provider.status) {
    case 'draft':
      return (
        <Notice
          tone="info"
          title="Almost there"
          body="Complete the steps below, then send your business to our team for verification."
        />
      );
    case 'pending_review':
      return (
        <Notice
          tone="info"
          title="We’re reviewing your business"
          body="Our team is checking your documents. We’ll notify you as soon as there is a decision."
        />
      );
    case 'changes_requested':
      return (
        <Notice
          tone="warning"
          title="A few things need your attention"
          body={provider.statusReason ?? 'Replace the documents marked below, then send for review again.'}
        />
      );
    case 'rejected':
      return (
        <Notice
          tone="danger"
          title="We couldn’t verify your business"
          body={provider.statusReason ?? 'Contact partner support if you think this is a mistake.'}
        />
      );
    case 'suspended':
      return (
        <Notice
          tone="danger"
          title="Your account is suspended"
          body={provider.statusReason ?? 'You will not receive jobs until partner support reinstates your account.'}
        />
      );
    default:
      return null;
  }
}

function WhatsNext() {
  const steps = [
    'We check that names and numbers match across your documents.',
    'For garages and stations, a field officer may visit or call you.',
    'Once approved you can go online and start receiving jobs. You start on a free trial.',
  ];
  return (
    <Card style={{ gap: space.md }}>
      <Text variant="heading">What happens next</Text>
      {steps.map((s) => (
        <Row key={s} gap={space.md} align="flex-start">
          <Icon name="checkmark" size={18} color={colors.brand} />
          <Text color={colors.inkSoft} style={{ flex: 1 }}>
            {s}
          </Text>
        </Row>
      ))}
    </Card>
  );
}

function Footer() {
  return (
    <View style={{ gap: space.sm, marginTop: 'auto' }}>
      {SUPPORT_PHONE ? (
        <Row gap={space.sm}>
          <Button
            title="Call support"
            icon="call-outline"
            variant="secondary"
            size="md"
            style={{ flex: 1 }}
            onPress={() => callNumber(SUPPORT_PHONE)}
          />
          <Button
            title="WhatsApp"
            icon="logo-whatsapp"
            variant="secondary"
            size="md"
            style={{ flex: 1 }}
            onPress={() => openWhatsApp(SUPPORT_PHONE, 'Hello, I need help with my Okoa Partner account.')}
          />
        </Row>
      ) : null}
      <Button
        title="Sign out"
        variant="ghost"
        size="md"
        onPress={async () => {
          await stopBackgroundUpdates();
          await useAuth.getState().signOut();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
