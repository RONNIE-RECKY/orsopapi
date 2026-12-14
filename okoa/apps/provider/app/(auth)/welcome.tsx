import { Appear, Button, colors, GarageScene, Icon, radius, space, Text, type IconName } from '@okoa/mobile';
import { router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const POINTS: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'flash',
    title: 'Jobs from drivers nearby',
    body: 'Breakdowns, tows and fuel orders close to you, sent straight to your phone.',
  },
  {
    icon: 'shield-checkmark',
    title: 'Verified businesses only',
    body: 'Upload your documents once. A verified badge helps drivers choose you.',
  },
  { icon: 'wallet', title: 'You keep track', body: 'See every job, your ratings and what you earned today.' },
];

export default function Welcome() {
  const { width, height } = useWindowDimensions();
  // The drawing gives way on short screens so the sign-in button stays in view.
  const artHeight = Math.min((width - space.xxl * 2) * (220 / 360), Math.max(110, height - 620), 240);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.hero}>
        <Appear rise={false} style={{ alignSelf: 'center' }}>
          <GarageScene width={artHeight * (360 / 220)} />
        </Appear>
        <Appear index={1} style={styles.brand}>
          <View style={styles.logo}>
            <Icon name="location" size={24} color="#fff" />
          </View>
          <Text variant="heading" color="#fff">
            Okoa Partner
          </Text>
        </Appear>
        <Appear index={2}>
          <Text variant="display" color="#fff" style={styles.headline}>
            Grow your garage, tow or fuel business.
          </Text>
        </Appear>
      </View>

      <View style={styles.sheet}>
        <View style={{ gap: space.lg }}>
          {POINTS.map((p, i) => (
            <Appear key={p.title} index={i + 3} style={styles.point}>
              <View style={styles.pointIcon}>
                <Icon name={p.icon} size={20} color={colors.brand} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="bodyStrong">{p.title}</Text>
                <Text variant="caption" color={colors.muted}>
                  {p.body}
                </Text>
              </View>
            </Appear>
          ))}
        </View>
        <View style={{ gap: space.sm }}>
          <Button title="Get started" onPress={() => router.push('/phone')} />
          <Text variant="caption" color={colors.muted} align="center">
            By continuing you agree to the Partner Terms and Privacy Policy.
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.night },
  hero: { flex: 1, justifyContent: 'flex-end', padding: space.xxl, gap: space.xl },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  logo: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: { fontSize: 32, lineHeight: 38 },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: space.xxl,
    gap: space.xxl,
  },
  point: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  pointIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
