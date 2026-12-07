import {
  api,
  Button,
  colors,
  errorMessage,
  IconBadge,
  Icon,
  Notice,
  radius,
  reconnectRealtime,
  Screen,
  space,
  Text,
  TextField,
  useAuth,
} from '@okoa/mobile';
import { PROVIDER_TYPE_CONFIG, PROVIDER_TYPES, type ProviderType, type UserDTO } from '@okoa/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCreateProvider } from '@/api';

export default function BusinessStep() {
  const user = useAuth((s) => s.user);
  const create = useCreateProvider();
  const [type, setType] = useState<ProviderType | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState(user?.fullName ?? '');
  const [error, setError] = useState<string | null>(null);

  const valid = type && businessName.trim().length >= 2 && ownerName.trim().length >= 2;

  async function save() {
    if (!type) return;
    setError(null);
    try {
      await create.mutateAsync({ type, businessName: businessName.trim(), ownerName: ownerName.trim() });
      if (!user?.fullName) {
        const updated = await api.patch<UserDTO>('/v1/me', { fullName: ownerName.trim() });
        useAuth.getState().setUser(updated);
      }
      reconnectRealtime();
      router.replace('/setup');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Screen
      background={colors.surface}
      footer={<Button title="Continue" onPress={save} loading={create.isPending} disabled={!valid} />}
      contentStyle={{ gap: space.xxl }}
    >
      <View style={{ gap: space.sm }}>
        <Text variant="display">What kind of business do you run?</Text>
        <Text color={colors.muted}>This decides which jobs you receive and which documents we need to verify you.</Text>
      </View>

      <View style={{ gap: space.sm }}>
        {PROVIDER_TYPES.map((t) => {
          const cfg = PROVIDER_TYPE_CONFIG[t];
          const selected = t === type;
          return (
            <Pressable
              key={t}
              onPress={() => setType(t)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              style={[styles.option, selected && styles.optionSelected]}
            >
              <IconBadge
                glyph={cfg.icon}
                size={44}
                color={selected ? '#fff' : colors.brand}
                background={selected ? colors.brand : colors.brandSoft}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="bodyStrong">{cfg.label}</Text>
                <Text variant="caption" color={colors.muted}>
                  {cfg.description}
                </Text>
              </View>
              <Icon
                name={selected ? 'radio-button-on' : 'radio-button-off'}
                size={22}
                color={selected ? colors.brand : colors.lineStrong}
              />
            </Pressable>
          );
        })}
      </View>

      <View style={{ gap: space.lg }}>
        <TextField
          label="Business name"
          value={businessName}
          onChangeText={setBusinessName}
          placeholder={type === 'fuel_station' ? 'e.g. Shell Kisementi' : 'e.g. Nsambya Auto Clinic'}
          autoCapitalize="words"
          maxLength={120}
        />
        <TextField
          label="Owner or manager’s full name"
          value={ownerName}
          onChangeText={setOwnerName}
          hint="As it appears on the national ID you will upload."
          autoCapitalize="words"
          autoComplete="name"
          maxLength={120}
        />
      </View>

      {error ? <Notice tone="danger" title={error} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  optionSelected: { borderColor: colors.brand, backgroundColor: '#FFFAF6' },
});
