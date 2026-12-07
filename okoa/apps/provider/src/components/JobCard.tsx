import { Card, colors, Icon, IconBadge, Pill, Row, space, Text, timeAgo, type Tone } from '@okoa/mobile';
import {
  formatMoney,
  ISSUE_LABEL,
  isActiveRequest,
  providerStatusLabel,
  SERVICE_KIND_CONFIG,
  type RequestStatus,
  type ServiceRequestDTO,
} from '@okoa/shared';
import { router } from 'expo-router';
import { View } from 'react-native';

export const JOB_STATUS_TONE: Record<RequestStatus, Tone> = {
  searching: 'warning',
  accepted: 'info',
  en_route: 'info',
  arrived: 'brand',
  in_progress: 'brand',
  completed: 'success',
  cancelled: 'neutral',
  expired: 'neutral',
};

export function JobCard({ job, highlight }: { job: ServiceRequestDTO; highlight?: boolean }) {
  const kind = SERVICE_KIND_CONFIG[job.service];
  const active = isActiveRequest(job.status);
  const amount = job.finalAmount ?? job.estimate?.amount ?? null;
  const subtitle = [job.customer?.name, job.pickup.address, timeAgo(job.createdAt)].filter(Boolean).join(' · ');

  return (
    <Card
      onPress={() => router.push(`/job/${job.id}`)}
      style={highlight ? { borderColor: colors.brand, borderWidth: 1.5 } : undefined}
    >
      <Row gap={space.md}>
        <IconBadge
          glyph={kind.icon}
          color={active ? colors.brand : colors.inkSoft}
          background={active ? colors.brandSoft : colors.canvas}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <Row justify="space-between">
            <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
              {job.issue ? `${kind.label} · ${ISSUE_LABEL[job.issue]}` : kind.label}
            </Text>
            {amount !== null ? (
              <Text variant="bodyStrong" color={job.status === 'completed' ? colors.ink : colors.muted}>
                {formatMoney(amount, job.currency)}
              </Text>
            ) : null}
          </Row>
          <Text variant="caption" color={colors.muted} numberOfLines={1}>
            {subtitle}
          </Text>
          <Row gap={space.sm} style={{ marginTop: space.xs }}>
            <Pill label={providerStatusLabel(job.status, job.service)} tone={JOB_STATUS_TONE[job.status]} />
            <Text variant="caption" color={colors.subtle}>
              {job.code}
            </Text>
          </Row>
        </View>
        {active ? <Icon name="chevron-forward" size={18} color={colors.subtle} /> : null}
      </Row>
    </Card>
  );
}
