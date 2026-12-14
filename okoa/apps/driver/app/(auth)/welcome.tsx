import {
  Appear,
  Button,
  colors,
  Float,
  Icon,
  LocatorPin,
  radius,
  RoadsideScene,
  space,
  Text,
  type IconName,
} from '@okoa/mobile';
import { router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

/** Where the broken-down car's roof sits in the drawing, as fractions of its size. */
const CAR_ROOF = { x: 125 / 360, y: 132 / 220 };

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
  const { width, height } = useWindowDimensions();
  // The drawing gives way on short screens so the sign-in button stays in view.
  const artHeight = Math.min((width - space.xxl * 2) * (220 / 360), Math.max(110, height - 580), 260);
  const artWidth = artHeight * (360 / 220);
  const pin = Math.round(artWidth * 0.11);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.hero}>
        <Appear rise={false} style={{ alignSelf: 'center' }}>
          <RoadsideScene width={artWidth} />
          <Float
            style={{
              position: 'absolute',
              left: artWidth * CAR_ROOF.x - pin / 2,
              top: artHeight * CAR_ROOF.y - pin * 1.3,
            }}
          >
            <LocatorPin size={pin} />
          </Float>
        </Appear>
        <Appear index={1}>
          <Text variant="display" color="#fff" style={styles.headline}>
            Stuck on the road?{'\n'}Help is close by.
          </Text>
        </Appear>
      </View>

      <View style={styles.sheet}>
        <View style={{ gap: space.lg }}>
          {POINTS.map((p, i) => (
            <Appear key={p.title} index={i + 2} style={styles.point}>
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
