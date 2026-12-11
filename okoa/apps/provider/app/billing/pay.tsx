import {
  AmountField,
  Button,
  Card,
  colors,
  errorMessage,
  Notice,
  Row,
  Screen,
  space,
  Text,
  TextField,
  useAuth,
} from '@okoa/mobile';
import { formatMoney, formatPhone, type BillingSummaryDTO } from '@okoa/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useBilling, usePay, useProviderProfile } from '@/api';

const MIN_PAYMENT = 500;

export default function Pay() {
  const billing = useBilling();
  if (!billing.data) return null;
  return <PayForm summary={billing.data} />;
}

function PayForm({ summary }: { summary: BillingSummaryDTO }) {
  const { data: provider } = useProviderProfile();
  const userPhone = useAuth((s) => s.user?.phone ?? '');
  const pay = usePay();
  const { plan, instructions } = summary;
  const manual = instructions.mode === 'manual';

  const [amount, setAmount] = useState<number | undefined>(summary.balance > 0 ? summary.balance : plan.monthlyFee);
  const [phone, setPhone] = useState(formatPhone(provider?.contactPhone ?? userPhone));
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const valid = Boolean(amount && amount >= MIN_PAYMENT && phone.replace(/\D/g, '').length >= 9);

  async function submit() {
    if (!amount) return;
    setError(null);
    try {
      await pay.mutateAsync({ amount, phone });
      if (manual) setSent(true);
      else router.back();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (sent) {
    return (
      <Screen footer={<Button title="Done" onPress={() => router.back()} />} contentStyle={{ gap: space.xl }}>
        <Notice
          tone="success"
          title="Thanks, we’ve noted your payment"
          body="Our finance team matches it with your mobile money transfer, usually within one working day. Your balance updates once it is confirmed."
        />
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <Button
          title={manual ? 'I have sent the money' : `Pay ${amount ? formatMoney(amount, plan.currency) : ''}`.trim()}
          onPress={submit}
          loading={pay.isPending}
          disabled={!valid}
        />
      }
      contentStyle={{ gap: space.xl }}
    >
      <View style={{ gap: space.sm }}>
        <Text variant="heading">Pay Okoa</Text>
        <Text color={colors.muted}>
          {summary.balance > 0
            ? `Your balance is ${formatMoney(summary.balance, plan.currency)}. You can pay it all or part of it now.`
            : 'You have nothing to pay right now. Anything you pay is kept as credit for your next charges.'}
        </Text>
      </View>

      {manual ? (
        <Card style={{ gap: space.md }}>
          <Text variant="bodyStrong">Send with mobile money</Text>
          <Step n={1} text="Open your mobile money menu and choose Pay merchant." />
          {instructions.merchantCode ? <Step n={2} text={`Enter merchant code ${instructions.merchantCode}.`} /> : null}
          <Step
            n={instructions.merchantCode ? 3 : 2}
            text={`Use ${instructions.accountReference} as the reference so we can match your payment.`}
          />
          <Step
            n={instructions.merchantCode ? 4 : 3}
            text="Then fill in the amount and number below and tap the button."
          />
        </Card>
      ) : (
        <Notice
          tone="info"
          title="Test payments"
          body="This build uses a sandbox: payments are confirmed straight away and no money is moved."
        />
      )}

      <AmountField label="Amount" value={amount} onChange={setAmount} currency={plan.currency} />
      <TextField
        label="Mobile money number you are paying from"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        maxLength={20}
      />

      {error ? <Notice tone="danger" title={error} /> : null}
    </Screen>
  );
}

function Step({ n, text }: { n: number; text: string }) {
  return (
    <Row gap={space.md} align="flex-start">
      <Text variant="bodyStrong" color={colors.brand} style={{ width: 16 }}>
        {n}
      </Text>
      <Text color={colors.inkSoft} style={{ flex: 1 }}>
        {text}
      </Text>
    </Row>
  );
}
