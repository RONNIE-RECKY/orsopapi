import {
  Button,
  callNumber,
  Card,
  colors,
  confirm,
  errorMessage,
  formatDate,
  formatTime,
  Icon,
  Notice,
  notify,
  openDirections,
  openWhatsApp,
  Pill,
  PriceLines,
  Row,
  Screen,
  space,
  Text,
  TextField,
  useSocketEvent,
  VerifiedBadge,
} from '@okoa/mobile';
import {
  canCustomerCancelOrder,
  formatMoney,
  formatPhone,
  orderStatusLabel,
  type OrderDTO,
  type OrderStatus,
} from '@okoa/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { keys, useCancelOrder, useOrder, usePayment, useRetryOrderPayment } from '@/api';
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
  const refund = order.payment && ['refund_due', 'refunded'].includes(order.payment.status) ? order.payment : null;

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
      ) : order.status === 'awaiting_payment' ? (
        <PayForOrder order={order} />
      ) : (
        <Card>
          <Progress order={order} />
        </Card>
      )}
      {refund ? (
        <Notice
          tone="info"
          title={`${formatMoney(refund.amount, refund.currency)} ${refund.status === 'refunded' ? 'refunded' : 'being refunded'}`}
          body={
            refund.status === 'refund_due'
              ? `It goes back to ${formatPhone(refund.phone)}, usually within a day.`
              : `Sent back to ${formatPhone(refund.phone)}.`
          }
        />
      ) : null}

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
            ...order.lines.flatMap((l) => {
              const item = {
                label: l.quantity > 1 ? `${l.name} × ${l.quantity}` : l.name,
                amount: l.unitPrice * l.quantity,
              };
              return l.fitting ? [item, { label: 'Fitting', amount: l.fitting * l.quantity }] : [item];
            }),
            ...(order.deliveryFee ? [{ label: 'Delivery', amount: order.deliveryFee }] : []),
          ]}
          total={order.total}
          totalLabel={
            order.paidAt
              ? 'Paid in the app'
              : order.paymentMethod === 'mobile_money'
                ? 'To pay'
                : 'Pay the shop in cash'
          }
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

/** An order paid with mobile money waits here until the driver approves it on their phone. */
function PayForOrder({ order }: { order: OrderDTO }) {
  const qc = useQueryClient();
  const retry = useRetryOrderPayment(order.id);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const payment = order.payment;
  const pending = payment?.status === 'pending';
  const latest = usePayment(pending ? payment.id : null);
  const settled = pending && latest.data && latest.data.status !== 'pending';

  useEffect(() => {
    if (settled) void qc.invalidateQueries({ queryKey: keys.order(order.id) });
  }, [settled, qc, order.id]);

  if (pending) {
    return (
      <Card style={{ gap: space.sm }}>
        <Row gap={space.md}>
          <ActivityIndicator color={colors.brand} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong">Approve {formatMoney(order.total, order.currency)} on your phone</Text>
            <Text variant="caption" color={colors.muted}>
              Enter your mobile money PIN on {formatPhone(payment.phone)}. Your order goes to the shop once it is paid.
            </Text>
          </View>
        </Row>
      </Card>
    );
  }

  async function payAgain() {
    setError(null);
    try {
      await retry.mutateAsync(phone.trim() || undefined);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Card style={{ gap: space.md }}>
      <Notice
        tone="warning"
        title="Your payment did not go through"
        body={payment?.failureReason ?? 'The shop only sees your order once it is paid.'}
      />
      <TextField
        label="Mobile money number (optional)"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        placeholder={payment ? formatPhone(payment.phone) : 'Your Okoa number'}
        maxLength={20}
      />
      {error ? <Notice tone="danger" title={error} /> : null}
      <Button
        title={`Pay ${formatMoney(order.total, order.currency)}`}
        loading={retry.isPending}
        onPress={() => void payAgain()}
      />
    </Card>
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
      onPress={async () => {
        const ok = await confirm({
          title: 'Cancel this order?',
          message: 'The shop will be told you no longer need it.',
          action: 'Cancel order',
          keep: 'Keep it',
          destructive: true,
        });
        if (ok) cancel.mutateAsync(null).catch((err) => notify('Could not cancel', errorMessage(err)));
      }}
    />
  );
}
