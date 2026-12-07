import { formatPhone, isValidPhone, type SessionDTO } from '@okoa/shared';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth/store';
import { OtpInput, TextField } from '../components/forms';
import { Button, Notice, Row, Text } from '../components/primitives';
import { Screen } from '../components/Screen';
import { colors, radius, space } from '../theme';

interface OtpRequestResult {
  phone: string;
  expiresIn: number;
  retryAfter: number;
  devCode?: string;
}

export function PhoneEntryScreen({
  title,
  subtitle,
  onCodeSent,
}: {
  title: string;
  subtitle: string;
  onCodeSent: (phone: string, devCode?: string) => void;
}) {
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const valid = isValidPhone(phone);

  async function submit() {
    setError(null);
    setSending(true);
    try {
      const res = await api.post<OtpRequestResult>('/v1/auth/otp/request', { phone }, { auth: false });
      onCodeSent(res.phone, res.devCode);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <Screen
      background={colors.surface}
      footer={<Button title="Send code" onPress={submit} loading={sending} disabled={!valid} />}
    >
      <View style={{ gap: space.sm }}>
        <Text variant="display">{title}</Text>
        <Text color={colors.muted}>{subtitle}</Text>
      </View>
      <TextField
        label="Mobile number"
        value={phone}
        onChangeText={setPhone}
        placeholder="0772 123 456"
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        autoFocus
        error={error}
        onSubmitEditing={() => valid && submit()}
        prefix={
          <View style={styles.dial}>
            <Text variant="bodyStrong">🇺🇬 +256</Text>
          </View>
        }
      />
      <Text variant="caption" color={colors.muted}>
        We’ll text you a 6-digit code. Standard SMS rates may apply.
      </Text>
    </Screen>
  );
}

export function OtpScreen({
  phone,
  devCode,
  onVerified,
}: {
  phone: string;
  devCode?: string;
  onVerified?: (session: SessionDTO) => void;
}) {
  const signIn = useAuth((s) => s.signIn);
  const [code, setCode] = useState(devCode ?? '');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(30);
  const [hint, setHint] = useState<string | undefined>(devCode);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function verify(value = code) {
    if (value.length !== 6 || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const session = await api.post<SessionDTO>('/v1/auth/otp/verify', { phone, code: value }, { auth: false });
      await signIn(session);
      onVerified?.(session);
    } catch (err) {
      setError(errorMessage(err));
      setCode('');
    } finally {
      setVerifying(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      const res = await api.post<OtpRequestResult>('/v1/auth/otp/request', { phone }, { auth: false });
      setCooldown(res.retryAfter);
      setHint(res.devCode);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Screen
      background={colors.surface}
      footer={<Button title="Verify" onPress={() => verify()} loading={verifying} disabled={code.length !== 6} />}
    >
      <View style={{ gap: space.sm }}>
        <Text variant="display">Enter the code</Text>
        <Text color={colors.muted}>
          Sent to <Text variant="bodyStrong">{formatPhone(phone)}</Text>
        </Text>
      </View>
      <OtpInput
        value={code}
        error={!!error}
        onChange={(v) => {
          setCode(v);
          if (v.length === 6) void verify(v);
        }}
      />
      {error ? <Notice tone="danger" title={error} /> : null}
      {hint ? <Notice tone="info" title={`Development code: ${hint}`} /> : null}
      <Row justify="center">
        {cooldown > 0 ? (
          <Text variant="caption" color={colors.muted}>
            Resend code in {cooldown}s
          </Text>
        ) : (
          <Pressable onPress={resend} hitSlop={8} accessibilityRole="button">
            <Text variant="label" color={colors.brand}>
              Resend code
            </Text>
          </Pressable>
        )}
      </Row>
    </Screen>
  );
}

const styles = StyleSheet.create({
  dial: {
    paddingRight: space.sm,
    marginRight: space.xs,
    borderRightWidth: 1,
    borderRightColor: colors.line,
    borderRadius: radius.sm,
  },
});
