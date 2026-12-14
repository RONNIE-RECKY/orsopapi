import type { DeviceSessionDTO } from '@okoa/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActivityIndicator, View } from 'react-native';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../auth/store';
import { Button, Card, Divider, ListRow, Notice, Pill, SectionTitle, Text } from '../components/primitives';
import { Screen } from '../components/Screen';
import { confirm, notify } from '../lib/dialogs';
import { formatDate, timeAgo } from '../lib/format';
import { colors, space } from '../theme';

const devicesKey = ['auth', 'devices'] as const;

function deviceIcon(name: string) {
  if (/ipad|tablet/i.test(name)) return 'tablet-portrait-outline' as const;
  if (/chrome|firefox|safari|edge|opera|windows|mac|linux/i.test(name)) return 'desktop-outline' as const;
  return 'phone-portrait-outline' as const;
}

/**
 * Every phone signed in to this account. A lost or sold phone can be signed out
 * from here; it loses access within seconds.
 */
export function DevicesScreen() {
  const qc = useQueryClient();
  const devices = useQuery({
    queryKey: devicesKey,
    queryFn: () => api.get<DeviceSessionDTO[]>('/v1/auth/sessions'),
  });
  const signOutOne = useMutation({
    mutationFn: (id: string) => api.delete(`/v1/auth/sessions/${id}`),
    onSettled: () => qc.invalidateQueries({ queryKey: devicesKey }),
  });
  const signOutOthers = useMutation({
    mutationFn: () => api.post<{ signedOut: number }>('/v1/auth/sessions/sign-out-others'),
    onSettled: () => qc.invalidateQueries({ queryKey: devicesKey }),
  });

  const list = devices.data ?? [];
  const others = list.filter((d) => !d.current);

  async function endOne(device: DeviceSessionDTO) {
    if (device.current) {
      const ok = await confirm({ title: 'Sign out of this phone?', action: 'Sign out', destructive: true });
      if (ok) await useAuth.getState().signOut();
      return;
    }
    const ok = await confirm({
      title: `Sign out ${device.device}?`,
      message: 'It will need a new SMS code to get back in.',
      action: 'Sign out',
      destructive: true,
    });
    if (ok) signOutOne.mutate(device.id, { onError: (err) => notify('Could not sign out', errorMessage(err)) });
  }

  async function endOthers() {
    const ok = await confirm({
      title: 'Sign out everywhere else?',
      message: `${others.length === 1 ? 'One other device' : `${others.length} other devices`} will need a new SMS code to get back in.`,
      action: 'Sign out',
      destructive: true,
    });
    if (ok) signOutOthers.mutate(undefined, { onError: (err) => notify('Could not sign out', errorMessage(err)) });
  }

  return (
    <Screen refreshing={devices.isRefetching} onRefresh={() => devices.refetch()}>
      <Notice
        tone="info"
        title="Don’t recognise a device?"
        body="Sign it out. Nobody can get into your account without the SMS code sent to your number."
      />

      <View>
        <SectionTitle>Signed in</SectionTitle>
        {devices.isLoading ? (
          <ActivityIndicator color={colors.brand} style={{ marginTop: space.lg }} />
        ) : devices.isError ? (
          <Notice tone="danger" title="Couldn’t load your devices" body={errorMessage(devices.error)} />
        ) : (
          <Card padded={false}>
            {list.map((d, i) => (
              <View key={d.id}>
                {i > 0 ? <Divider inset={64} /> : null}
                <ListRow
                  icon={deviceIcon(d.device)}
                  iconColor={d.current ? colors.brand : colors.inkSoft}
                  title={d.device}
                  subtitle={
                    d.current
                      ? `Signed in ${formatDate(d.signedInAt)}`
                      : `Active ${timeAgo(d.lastActiveAt)} · signed in ${formatDate(d.signedInAt)}`
                  }
                  right={d.current ? <Pill tone="success" label="This phone" /> : null}
                  chevron={false}
                  onPress={() => void endOne(d)}
                />
              </View>
            ))}
          </Card>
        )}
      </View>

      {others.length > 0 ? (
        <Button
          title="Sign out everywhere else"
          variant="danger"
          loading={signOutOthers.isPending}
          onPress={() => void endOthers()}
        />
      ) : devices.data ? (
        <Text variant="caption" color={colors.muted} align="center">
          This is the only device signed in to your account.
        </Text>
      ) : null}
    </Screen>
  );
}
