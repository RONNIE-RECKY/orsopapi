import {
  Card,
  colors,
  Divider,
  errorMessage,
  Icon,
  IconBadge,
  Notice,
  Screen,
  SectionTitle,
  space,
  Text,
  type IconName,
} from '@okoa/mobile';
import {
  DOCUMENT_CONFIG,
  EDITABLE_PROVIDER_STATUSES,
  type DocumentType,
  type ProviderProfileDTO,
  type RequirementDTO,
} from '@okoa/shared';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useProviderProfile, useUploadDocument } from '@/api';
import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { pickFile, type PickSource } from '@/pickers';

export default function Documents() {
  const { data: provider } = useProviderProfile();
  if (!provider) return null;
  return <DocumentList provider={provider} />;
}

function DocumentList({ provider }: { provider: ProviderProfileDTO }) {
  const upload = useUploadDocument();
  const [active, setActive] = useState<DocumentType | null>(null);
  const [uploading, setUploading] = useState<DocumentType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editable = EDITABLE_PROVIDER_STATUSES.includes(provider.status);

  const required = provider.requirements.filter((r) => r.required);
  const optional = provider.requirements.filter((r) => !r.required);

  async function choose(type: DocumentType, source: PickSource) {
    setError(null);
    try {
      const file = await pickFile(source, type);
      if (!file) return;
      setUploading(type);
      await upload.mutateAsync({ type, file });
    } catch (err) {
      setError(`${DOCUMENT_CONFIG[type].label}: ${errorMessage(err)}`);
    } finally {
      setUploading(null);
    }
  }

  const sheetOptions = (type: DocumentType): SheetOption[] => {
    const options: SheetOption[] = [
      { label: 'Take a photo', icon: 'camera-outline', onPress: () => void choose(type, 'camera') },
      { label: 'Choose from photos', icon: 'images-outline', onPress: () => void choose(type, 'library') },
    ];
    if (!DOCUMENT_CONFIG[type].photoOnly) {
      options.push({
        label: 'Choose a PDF or file',
        icon: 'document-outline',
        onPress: () => void choose(type, 'file'),
      });
    }
    return options;
  };

  const renderGroup = (items: RequirementDTO[]) => (
    <Card padded={false}>
      {items.map((r, i) => (
        <View key={r.type}>
          {i > 0 ? <Divider inset={68} /> : null}
          <DocumentRow
            requirement={r}
            fileName={provider.documents.find((d) => d.type === r.type)?.fileName ?? null}
            uploading={uploading === r.type}
            onPress={editable && !uploading ? () => setActive(r.type) : undefined}
          />
        </View>
      ))}
    </Card>
  );

  return (
    <Screen contentStyle={{ gap: space.xl }}>
      <Text color={colors.muted}>
        Take clear photos in good light with all four corners visible, or upload scanned PDFs. Our team checks every
        document before you can receive jobs.
      </Text>

      {!editable ? <Notice tone="info" title="Documents are locked while our team reviews them." /> : null}
      {error ? <Notice tone="danger" title={error} /> : null}

      <View style={{ gap: space.sm }}>
        <SectionTitle>Required</SectionTitle>
        {renderGroup(required)}
      </View>

      {optional.length ? (
        <View style={{ gap: space.sm }}>
          <SectionTitle>Optional · helps you get verified faster</SectionTitle>
          {renderGroup(optional)}
        </View>
      ) : null}

      <ActionSheet
        visible={active !== null}
        title={active ? DOCUMENT_CONFIG[active].label : ''}
        message={active ? DOCUMENT_CONFIG[active].hint : undefined}
        options={active ? sheetOptions(active) : []}
        onClose={() => setActive(null)}
      />
    </Screen>
  );
}

const STATE: Record<RequirementDTO['status'], { icon: IconName; color: string; background: string }> = {
  missing: { icon: 'cloud-upload-outline', color: colors.inkSoft, background: colors.canvas },
  pending: { icon: 'time-outline', color: colors.info, background: colors.infoSoft },
  approved: { icon: 'checkmark-circle', color: colors.success, background: colors.successSoft },
  rejected: { icon: 'alert-circle', color: colors.danger, background: colors.dangerSoft },
  superseded: { icon: 'time-outline', color: colors.muted, background: colors.canvas },
};

function DocumentRow({
  requirement,
  fileName,
  uploading,
  onPress,
}: {
  requirement: RequirementDTO;
  fileName: string | null;
  uploading: boolean;
  onPress?: () => void;
}) {
  const cfg = DOCUMENT_CONFIG[requirement.type];
  const state = STATE[requirement.status];

  let detail: string;
  let detailColor: string = colors.muted;
  switch (requirement.status) {
    case 'pending':
      detail = `Uploaded${fileName ? ` · ${fileName}` : ''} · awaiting review`;
      break;
    case 'approved':
      detail = 'Approved';
      detailColor = colors.success;
      break;
    case 'rejected':
      detail = requirement.rejectionReason ?? 'Not accepted. Please upload it again.';
      detailColor = colors.danger;
      break;
    default:
      detail = cfg.hint;
  }

  const action = requirement.status === 'missing' ? 'Upload' : 'Replace';

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`${action} ${cfg.label}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.canvas }]}
    >
      <IconBadge name={state.icon} color={state.color} background={state.background} size={40} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong">{cfg.label}</Text>
        <Text variant="caption" color={detailColor} numberOfLines={3}>
          {detail}
        </Text>
      </View>
      {uploading ? (
        <ActivityIndicator color={colors.brand} />
      ) : onPress ? (
        <View style={styles.action}>
          <Text variant="label" color={colors.brandPressed}>
            {action}
          </Text>
          <Icon name="chevron-forward" size={16} color={colors.brandPressed} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  action: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});
