import {
  Avatar,
  Button,
  callNumber,
  Card,
  colors,
  Divider,
  errorMessage,
  formatDate,
  formatTime,
  Notice,
  openDirections,
  openWhatsApp,
  Pill,
  PriceLines,
  Row,
  Screen,
  space,
  Text,
} from '@okoa/mobile';
import {
  formatMoney,
  formatPhone,
  isOpenOrder,
  providerOrderActionLabel,
  providerOrderActions,
  providerOrderStatusLabel,
  type OrderDTO,
  type OrderStatus,
  type OrderStatusInput,
} from '@okoa/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAdvanceOrder, useOrder } from '@/api';
import { ActionSheet } from '@/components/ActionSheet';
import { ORDER_STATUS_TONE } from '@/components/OrderCard';

const DECLINE_REASONS = [
  'Out of stock',
  'We don’t deliver to that area',
  'The shop is closed today',
  'The price has changed',
  'We can’t fit this booking in',
];

export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useOrder(id);
  const order = query.data;

  if (!order) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }}>
        {query.error ? (
          <Text color={colors.muted}>{errorMessage(query.error)}</Text>
        ) : (
          <ActivityIndicator color={colors.brand} />
        )}
      </View>
    );
  }

  const open = isOpenOrder(order.status);

  return (
    <Screen footer={open ? <Actions order={order} /> : undefined} contentStyle={{ gap: space.lg }}>
      <Stack.Screen options={{ title: order.code }} />

      <View style={{ gap: space.xs }}>
        <Pill label={order.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'} tone={ORDER_STATUS_TONE[order.status]} />
        <Text variant="title">{providerOrderStatusLabel(order.status, order.fulfilment)}</Text>
        <Text variant="caption" color={colors.muted}>
          Placed {formatDate(order.createdAt)} at {formatTime(order.createdAt)}
        </Text>
      </View>

      {order.status === 'placed' ? (
        <Notice
          tone="warning"
          title="Confirm or decline this order"
          body="Orders that are not answered within 24 hours are cancelled automatically."
        />
      ) : null}
      {order.reason && (order.status === 'declined' || order.status === 'cancelled') ? (
        <Notice
          tone="neutral"
          title={order.status === 'declined' ? 'You declined this order' : 'Order cancelled'}
          body={order.reason}
        />
      ) : null}

      {order.customer ? <CustomerCard order={order} /> : null}

      <Card style={{ gap: space.md }}>
        <Text variant="heading">Items</Text>
        <PriceLines
          currency={order.currency}
          lines={[
            ...order.lines.flatMap((l) => {
              const item = {
                label: l.quantity > 1 ? `${l.name} × ${l.quantity}` : l.name,
                amount: l.unitPrice * l.quantity,
              };
              return l.fitting ? [item, { label: `Fitting, ${l.name}`, amount: l.fitting * l.quantity }] : [item];
            }),
            ...(order.deliveryFee ? [{ label: 'Delivery', amount: order.deliveryFee }] : []),
          ]}
          total={order.total}
          totalLabel={order.paidAt ? 'Paid in the app' : 'Customer pays you'}
        />
        {order.paidAt ? (
          <Text variant="caption" color={colors.muted}>
            Okoa holds this payment and pays it out to you, less fees, once the order is completed.
          </Text>
        ) : null}
        {order.serviceFee ? (
          <>
            <Divider />
            <Row justify="space-between" gap={space.md}>
              <Text variant="caption" color={colors.muted} style={{ flex: 1 }}>
                Okoa service fee, added to your account
              </Text>
              <Text variant="caption" color={colors.inkSoft}>
                {formatMoney(order.serviceFee, order.currency)}
              </Text>
            </Row>
          </>
        ) : null}
      </Card>

      <Details order={order} />
    </Screen>
  );
}

function CustomerCard({ order }: { order: OrderDTO }) {
  const customer = order.customer!;
  const name = customer.name ?? 'Customer';
  return (
    <Card style={{ gap: space.lg }}>
      <Row gap={space.md}>
        <Avatar name={name} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="heading">{name}</Text>
          <Text variant="caption" color={colors.muted}>
            {formatPhone(customer.phone)}
          </Text>
        </View>
      </Row>
      <Row gap={space.sm}>
        <Button
          title="Call"
          icon="call"
          size="md"
          variant="secondary"
          style={{ flex: 1 }}
          onPress={() => callNumber(customer.phone)}
        />
        <Button
          title="WhatsApp"
          icon="logo-whatsapp"
          size="md"
          variant="secondary"
          style={{ flex: 1 }}
          onPress={() =>
            openWhatsApp(
              customer.phone,
              `Hello, this is ${order.provider.businessName} about your order ${order.code}.`,
            )
          }
        />
      </Row>
      {order.fulfilment === 'delivery' && order.delivery && isOpenOrder(order.status) ? (
        <Button
          title="Directions to customer"
          icon="navigate"
          variant="dark"
          onPress={() => void openDirections(order.delivery!.location, name)}
        />
      ) : null}
    </Card>
  );
}

function Details({ order }: { order: OrderDTO }) {
  const rows: [string, string][] = [];
  if (order.fulfilment === 'delivery') rows.push(['Deliver to', order.delivery?.address ?? 'Pinned on the map']);
  else rows.push(['Collection', 'The customer comes to your shop']);
  if (order.vehicle) {
    rows.push(['Vehicle', `${order.vehicle.make} ${order.vehicle.model} · ${order.vehicle.plate}`]);
  }
  const fitted = order.lines.filter((l) => l.fitting !== null).map((l) => l.name);
  if (fitted.length) rows.push(['Fitting', `Fit ${fitted.join(', ')} for the customer`]);
  rows.push(['Payment', order.paidAt ? 'Paid in the app' : 'Cash on collection or delivery']);
  if (order.notes) rows.push(['Notes', order.notes]);
  if (order.completedAt) rows.push(['Completed', `${formatDate(order.completedAt)}, ${formatTime(order.completedAt)}`]);

  return (
    <Card style={{ gap: space.md }}>
      {rows.map(([label, value]) => (
        <Row key={label} align="flex-start" gap={space.lg}>
          <Text variant="caption" color={colors.muted} style={{ width: 80 }}>
            {label}
          </Text>
          <Text style={{ flex: 1 }}>{value}</Text>
        </Row>
      ))}
    </Card>
  );
}

function Actions({ order }: { order: OrderDTO }) {
  const advance = useAdvanceOrder(order.id);
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const actions = providerOrderActions(order.status, order.fulfilment);
  const forward = actions.filter((a): a is Exclude<OrderStatusInput['status'], 'declined'> => a !== 'declined');
  const canDecline = actions.includes('declined');

  async function move(status: OrderStatusInput['status'], reason?: string) {
    setError(null);
    try {
      await advance.mutateAsync({ status, reason });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const busy = (status: OrderStatus) => advance.isPending && advance.variables?.status === status;

  return (
    <View style={{ gap: space.sm }}>
      {error ? <Notice tone="danger" title={error} /> : null}
      {forward.map((status, i) => (
        <Button
          key={status}
          title={providerOrderActionLabel(status, order.fulfilment)}
          variant={i === 0 ? 'primary' : 'secondary'}
          loading={busy(status)}
          disabled={advance.isPending}
          onPress={() => void move(status)}
        />
      ))}
      {canDecline ? (
        <Button
          title={order.status === 'placed' ? 'Decline order' : 'Can’t fulfil this order'}
          variant="ghost"
          size="md"
          loading={busy('declined')}
          disabled={advance.isPending}
          onPress={() => setDeclining(true)}
        />
      ) : null}
      <ActionSheet
        visible={declining}
        title="Why are you declining?"
        message={order.paidAt ? 'The customer sees this reason and is refunded.' : 'The customer sees this reason.'}
        options={DECLINE_REASONS.map((reason) => ({
          label: reason,
          icon: 'close-circle-outline' as const,
          destructive: true,
          onPress: () => void move('declined', reason),
        }))}
        onClose={() => setDeclining(false)}
      />
    </View>
  );
}
