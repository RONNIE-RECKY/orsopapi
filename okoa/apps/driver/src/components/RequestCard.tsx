import { Card, colors, Icon, IconBadge, Pill, Row, space, Text, timeAgo, type Tone } from '@okoa/mobile';
import {
  customerStatusLabel,
  formatMoney,
  isActiveRequest,
  SERVICE_KIND_CONFIG,
  ISSUE_LABEL,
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
  const kind = SERVICE_KIND_CONFIG[request.service];
  const active = isActiveRequest(request.status);
  const amount = request.finalAmount ?? request.estimate?.amount ?? null;
  const subtitle = [
    request.issue ? ISSUE_LABEL[request.issue] : null,
    request.provider?.businessName,
    timeAgo(request.createdAt),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card
      onPress={() => router.push(`/request/${request.id}`)}
      style={highlight ? { borderColor: colors.brand, borderWidth: 1.5 } : undefined}
    >
      <Row gap={space.md} align="flex-start">
        <IconBadge
          glyph={kind.icon}
          color={active ? colors.brand : colors.inkSoft}
          background={active ? colors.brandSoft : colors.canvas}
        />
        <View style={{ flex: 1, gap: 4 }}>
          <Row justify="space-between">
            <Text variant="bodyStrong">{kind.label}</Text>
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
            <Pill label={customerStatusLabel(request.status, request.service)} tone={STATUS_TONE[request.status]} />
            {active ? <Icon name="chevron-forward" size={18} color={colors.subtle} /> : null}
          </Row>
        </View>
      </Row>
    </Card>
  );
}
