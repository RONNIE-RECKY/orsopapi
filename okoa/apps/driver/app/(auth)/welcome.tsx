import { Button, colors, Icon, radius, space, Text, type IconName } from '@okoa/mobile';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const POINTS: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'construct',
    title: 'Mechanics that come to you',
    body: 'Verified mechanics, tow trucks and fuel delivery near you.',
  },
  { icon: 'navigate', title: 'Track them live', body: 'See who is coming, how far they are and when they arrive.' },
  {
    icon: 'shield-checkmark',
    title: 'Every provider is checked',
    body: 'IDs, licences and premises are reviewed by our team.',
  },
];

export default function Welcome() {
  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.hero}>
        <View style={styles.logo}>
          <Icon name="location" size={34} color={colors.brand} />
        </View>
        <Text variant="display" color="#fff" style={styles.headline}>
          Stuck on the road?{'\n'}Help is close by.
        </Text>
      </View>

      <View style={styles.sheet}>
        <View style={{ gap: space.lg }}>
          {POINTS.map((p) => (
            <View key={p.title} style={styles.point}>
              <View style={styles.pointIcon}>
                <Icon name={p.icon} size={20} color={colors.brand} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="bodyStrong">{p.title}</Text>
                <Text variant="caption" color={colors.muted}>
                  {p.body}
                </Text>
              </View>
            </View>
          ))}
        </View>
        <View style={{ gap: space.sm }}>
          <Button title="Continue with phone number" onPress={() => router.push('/phone')} />
          <Text variant="caption" color={colors.muted} align="center">
            By continuing you agree to our Terms and Privacy Policy.
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.brand },
  hero: { flex: 1, justifyContent: 'flex-end', padding: space.xxl, gap: space.xl },
  logo: {
    width: 64,
    height: 64,
    borderRadius: radius.lg,
    backgroundColor: '#fff',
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
