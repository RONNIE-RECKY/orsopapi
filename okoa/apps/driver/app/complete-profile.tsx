import { Button, colors, errorMessage, Screen, space, Text, TextField, useAuth } from '@okoa/mobile';
import { useState } from 'react';
import { View } from 'react-native';
import { updateProfile } from '@/api';

export default function CompleteProfile() {
  const setUser = useAuth((s) => s.setUser);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = name.trim().length >= 2;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      setUser(await updateProfile({ fullName: name.trim() }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen
      background={colors.surface}
      footer={<Button title="Continue" onPress={save} loading={saving} disabled={!valid} />}
    >
      <View style={{ gap: space.sm }}>
        <Text variant="display">What should we call you?</Text>
        <Text color={colors.muted}>Providers see your first name when they are on the way.</Text>
      </View>
      <TextField
        label="Full name"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Sarah Nakato"
        autoCapitalize="words"
        textContentType="name"
        autoComplete="name"
        autoFocus
        error={error}
        onSubmitEditing={() => valid && save()}
      />
    </Screen>
  );
}
