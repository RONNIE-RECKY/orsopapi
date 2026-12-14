import { Card, colors, Icon, IconBadge, Pill, Row, space, Text, timeAgo, type Tone } from '@okoa/mobile';
import {
  customerStatusLabel,
  formatMoney,
  isActiveRequest,
  JOB_TYPE_CONFIG,
  jobTitle,
  type RequestStatus,
  type ServiceRequestDTO,
} from '@okoa/shared';
import { router } from 'expo-router';
import { View } from 'react-native';

export const STATUS_TONE: Record<RequestStatus, Tone> = {
  searching: 'warning',
  accepted: 'info',
  en_route: 'info',
  arrived: 'brand',
  in_progress: 'brand',
  completed: 'success',
  cancelled: 'neutral',
  expired: 'danger',
};

export function RequestCard({ request, highlight }: { request: ServiceRequestDTO; highlight?: boolean }) {
  const active = isActiveRequest(request.status);
  // A repair's diagnosis fee is not the price of the job, so only fixed prices show before completion.
  const amount = request.finalAmount ?? (request.quote?.mode === 'fixed' ? request.quote.amount : null);
  const subtitle = [request.provider?.businessName, timeAgo(request.createdAt)].filter(Boolean).join(' · ');

  return (
    <Card
      onPress={() => router.push(`/request/${request.id}`)}
      style={highlight ? { borderColor: colors.brand, borderWidth: 1.5 } : undefined}
    >
      <Row gap={space.md} align="flex-start">
        <IconBadge
          glyph={JOB_TYPE_CONFIG[request.job].icon}
          color={active ? colors.brand : colors.inkSoft}
          background={active ? colors.brandSoft : colors.canvas}
        />
        <View style={{ flex: 1, gap: 4 }}>
          <Row justify="space-between">
            <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
              {jobTitle(request.job, request.issue)}
            </Text>
            {amount ? (
              <Text variant="label" color={colors.inkSoft}>
                {formatMoney(amount, request.currency)}
              </Text>
            ) : null}
          </Row>
          <Text variant="caption" color={colors.muted} numberOfLines={1}>
            {subtitle}
          </Text>
          <Row justify="space-between" style={{ marginTop: 4 }}>
            <Pill
              label={customerStatusLabel(request.status, request.service, !!request.requestedProvider)}
              tone={STATUS_TONE[request.status]}
            />
            {active ? <Icon name="chevron-forward" size={18} color={colors.subtle} /> : null}
          </Row>
        </View>
      </Row>
    </Card>
  );
}
