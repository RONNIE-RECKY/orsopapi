import {
  api,
  Avatar,
  Card,
  colors,
  confirm,
  Divider,
  errorMessage,
  ListRow,
  notify,
  openWhatsApp,
  Row,
  Screen,
  SectionTitle,
  space,
  Text,
  useAuth,
} from '@okoa/mobile';
import { formatPhone } from '@okoa/shared';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Linking, View } from 'react-native';
import { useVehicles } from '@/api';

/** Support line and partner sign-up page, set per environment. */
const SUPPORT_WHATSAPP = process.env.EXPO_PUBLIC_SUPPORT_PHONE || null;
const PROVIDER_APP_URL = process.env.EXPO_PUBLIC_PARTNER_URL || null;

export default function Account() {
  const user = useAuth((s) => s.user);
  const signOut = useAuth((s) => s.signOut);
  const vehicles = useVehicles();
  const count = vehicles.data?.length ?? 0;

  async function deleteAccount() {
    const ok = await confirm({
      title: 'Delete your account?',
      message:
        'Your name, number and vehicles are removed and every phone is signed out. Receipts for past jobs stay with the businesses you paid. This can’t be undone.',
      action: 'Delete account',
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.delete('/v1/me');
      await signOut();
    } catch (err) {
      notify('Could not delete your account', errorMessage(err));
    }
  }

  return (
    <Screen>
      <Card>
        <Row gap={space.md}>
          <Avatar name={user?.fullName ?? '?'} size={56} />
          <View style={{ flex: 1 }}>
            <Text variant="heading">{user?.fullName}</Text>
            <Text color={colors.muted}>{user ? formatPhone(user.phone) : ''}</Text>
          </View>
        </Row>
      </Card>

      <View>
        <SectionTitle>Your account</SectionTitle>
        <Card padded={false}>
          <ListRow
            icon="car-outline"
            title="My vehicles"
            subtitle={count ? `${count} saved` : 'Add your car for faster requests'}
            onPress={() => router.push('/vehicles')}
          />
          <Divider inset={64} />
          <ListRow icon="time-outline" title="Request history" onPress={() => router.push('/activity')} />
          <Divider inset={64} />
          <ListRow
            icon="shield-checkmark-outline"
            title="Where you’re signed in"
            subtitle="See and sign out other phones"
            onPress={() => router.push('/devices')}
          />
        </Card>
      </View>

      {SUPPORT_WHATSAPP || PROVIDER_APP_URL ? (
        <View>
          <SectionTitle>Help</SectionTitle>
          <Card padded={false}>
            {SUPPORT_WHATSAPP ? (
              <ListRow
                icon="logo-whatsapp"
                title="Chat with support"
                subtitle="We reply 24/7"
                onPress={() => openWhatsApp(SUPPORT_WHATSAPP, 'Hello Okoa support,')}
              />
            ) : null}
            {SUPPORT_WHATSAPP && PROVIDER_APP_URL ? <Divider inset={64} /> : null}
            {PROVIDER_APP_URL ? (
              <ListRow
                icon="briefcase-outline"
                title="Own a garage, tow truck or station?"
                subtitle="Join Okoa as a partner"
                onPress={() => Linking.openURL(PROVIDER_APP_URL)}
              />
            ) : null}
          </Card>
        </View>
      ) : null}

      <Card padded={false}>
        <ListRow
          icon="log-out-outline"
          title="Sign out"
          destructive
          chevron={false}
          onPress={async () => {
            if (await confirm({ title: 'Sign out?', action: 'Sign out', destructive: true })) void signOut();
          }}
        />
        <Divider inset={64} />
        <ListRow
          icon="trash-outline"
          title="Delete my account"
          destructive
          chevron={false}
          onPress={() => void deleteAccount()}
        />
      </Card>

      <Text variant="caption" color={colors.subtle} align="center">
        Okoa {Constants.expoConfig?.version}
      </Text>
    </Screen>
  );
}
