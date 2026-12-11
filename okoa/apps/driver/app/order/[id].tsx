import {
  Button,
  callNumber,
  Card,
  colors,
  errorMessage,
  formatDate,
  formatTime,
  Icon,
  Notice,
  openDirections,
  openWhatsApp,
  Pill,
  PriceLines,
  Row,
  Screen,
  space,
  Text,
  useSocketEvent,
  VerifiedBadge,
} from '@okoa/mobile';
import { canCustomerCancelOrder, orderStatusLabel, type OrderDTO, type OrderStatus } from '@okoa/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Alert, View } from 'react-native';
import { keys, useCancelOrder, useOrder } from '@/api';
import { ORDER_TONE } from '@/components/OrderCard';

const PICKUP_STEPS: OrderStatus[] = ['placed', 'accepted', 'ready', 'completed'];
const DELIVERY_STEPS: OrderStatus[] = ['placed', 'accepted', 'out_for_delivery', 'completed'];

export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const query = useOrder(id);
  const order = query.data;

  useSocketEvent('order:updated', (next) => {
    if (next.id !== id) return;
    qc.setQueryData(keys.order(id), next);
    void qc.invalidateQueries({ queryKey: ['orders'] });
  });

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

  const ended = order.status === 'declined' || order.status === 'cancelled';
  const isService = order.lines.every((l) => l.kind === 'service');

  return (
    <Screen contentStyle={{ gap: space.lg }}>
      <Stack.Screen options={{ title: order.code }} />

      <View style={{ gap: space.xs }}>
        <Pill label={order.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'} tone={ORDER_TONE[order.status]} />
        <Text variant="title">{orderStatusLabel(order.status, order.fulfilment)}</Text>
        <Text variant="caption" color={colors.muted}>
          Ordered {formatDate(order.createdAt)} at {formatTime(order.createdAt)}
        </Text>
      </View>

      {ended ? (
        <Notice
          tone="neutral"
          title={
            order.status === 'declined' ? `${order.provider.businessName} couldn’t take this order` : 'Order cancelled'
          }
          body={order.reason}
        />
      ) : (
        <Card>
          <Progress order={order} />
        </Card>
      )}

      {order.status === 'placed' ? (
        <Text variant="caption" color={colors.muted}>
          {isService
            ? 'The business will confirm and may call you to agree a time.'
            : 'The shop checks stock and confirms, usually within the hour during opening times.'}
        </Text>
      ) : null}

      <ShopCard order={order} />

      <Card style={{ gap: space.md }}>
        <Text variant="heading">Your order</Text>
        <PriceLines
          currency={order.currency}
          lines={[
            ...order.lines.map((l) => ({
              label: l.quantity > 1 ? `${l.name} × ${l.quantity}` : l.name,
              amount: l.total,
            })),
            ...(order.deliveryFee ? [{ label: 'Delivery', amount: order.deliveryFee }] : []),
          ]}
          total={order.total}
          totalLabel="Pay the shop"
        />
        {order.fulfilment === 'delivery' && order.delivery?.address ? (
          <Text variant="caption" color={colors.muted}>
            Delivering to {order.delivery.address}
          </Text>
        ) : null}
        {order.notes ? (
          <Text variant="caption" color={colors.muted}>
            Your note: {order.notes}
          </Text>
        ) : null}
      </Card>

      {canCustomerCancelOrder(order.status) ? <CancelOrder id={order.id} /> : null}
    </Screen>
  );
}

function Progress({ order }: { order: OrderDTO }) {
  const steps = order.fulfilment === 'delivery' ? DELIVERY_STEPS : PICKUP_STEPS;
  const reached = steps.indexOf(order.status);
  const label: Partial<Record<OrderStatus, string>> = {
    placed: 'Order sent',
    accepted: 'Confirmed by the shop',
    ready: 'Ready to collect',
    out_for_delivery: 'On the way',
    completed: order.fulfilment === 'delivery' ? 'Delivered' : 'Collected',
  };
  return (
    <View style={{ gap: space.md }}>
      {steps.map((step, i) => {
        const done = i <= reached;
        return (
          <Row key={step} gap={space.md}>
            <Icon
              name={done ? 'checkmark-circle' : 'ellipse-outline'}
              size={20}
              color={done ? colors.success : colors.subtle}
            />
            <Text variant={i === reached ? 'bodyStrong' : 'body'} color={done ? colors.ink : colors.muted}>
              {label[step]}
            </Text>
          </Row>
        );
      })}
    </View>
  );
}

function ShopCard({ order }: { order: OrderDTO }) {
  const shop = order.provider;
  const phone = shop.contactPhone;
  return (
    <Card style={{ gap: space.md }}>
      <Row justify="space-between" align="flex-start" gap={space.md}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="heading">{shop.businessName}</Text>
          {shop.address ? (
            <Text variant="caption" color={colors.muted}>
              {shop.address}
            </Text>
          ) : null}
        </View>
        {shop.verified ? <VerifiedBadge /> : null}
      </Row>
      <Row gap={space.sm}>
        {phone ? (
          <Button title="Call" icon="call" size="md" style={{ flex: 1 }} onPress={() => callNumber(phone)} />
        ) : null}
        {(shop.whatsapp ?? phone) ? (
          <Button
            title="WhatsApp"
            icon="logo-whatsapp"
            size="md"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => openWhatsApp((shop.whatsapp ?? phone)!, `Hi, this is about my Okoa order ${order.code}.`)}
          />
        ) : null}
      </Row>
      {order.fulfilment === 'pickup' && shop.location ? (
        <Button
          title="Directions to the shop"
          icon="navigate"
          variant="dark"
          size="md"
          onPress={() => void openDirections(shop.location!, shop.businessName)}
        />
      ) : null}
    </Card>
  );
}

function CancelOrder({ id }: { id: string }) {
  const cancel = useCancelOrder(id);
  return (
    <Button
      title="Cancel order"
      variant="ghost"
      loading={cancel.isPending}
      onPress={() =>
        Alert.alert('Cancel this order?', 'The shop will be told you no longer need it.', [
          { text: 'Keep it', style: 'cancel' },
          {
            text: 'Cancel order',
            style: 'destructive',
            onPress: () => cancel.mutateAsync(null).catch((err) => Alert.alert('Could not cancel', errorMessage(err))),
          },
        ])
      }
    />
  );
}
