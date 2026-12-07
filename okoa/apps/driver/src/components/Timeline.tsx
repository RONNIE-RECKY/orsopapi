import { colors, formatTime, Icon, space, Text } from '@okoa/mobile';
import type { RequestEventDTO, RequestStatus, ServiceKind } from '@okoa/shared';
import { StyleSheet, View } from 'react-native';

const STEPS: { status: RequestStatus; label: (s: ServiceKind) => string }[] = [
  { status: 'searching', label: () => 'Request sent' },
  { status: 'accepted', label: () => 'Provider confirmed' },
  { status: 'en_route', label: () => 'On the way' },
  { status: 'arrived', label: () => 'Arrived' },
  { status: 'in_progress', label: (s) => (s === 'tow' ? 'Towing' : s === 'fuel' ? 'Refuelling' : 'Working on it') },
  { status: 'completed', label: () => 'Done' },
];

export function Timeline({
  status,
  service,
  events,
}: {
  status: RequestStatus;
  service: ServiceKind;
  events: RequestEventDTO[];
}) {
  const currentIndex = STEPS.findIndex((s) => s.status === status);
  const lastAt = (s: RequestStatus) => [...events].reverse().find((e) => e.status === s)?.at;

  return (
    <View>
      {STEPS.map((step, i) => {
        const done = i < currentIndex || status === 'completed';
        const current = i === currentIndex && status !== 'completed';
        const at = lastAt(step.status);
        return (
          <View key={step.status} style={styles.step}>
            <View style={styles.rail}>
              <View
                style={[
                  styles.dot,
                  done && { backgroundColor: colors.success, borderColor: colors.success },
                  current && { borderColor: colors.brand, borderWidth: 3 },
                ]}
              >
                {done ? <Icon name="checkmark" size={12} color="#fff" /> : null}
              </View>
              {i < STEPS.length - 1 ? (
                <View style={[styles.line, done && { backgroundColor: colors.success }]} />
              ) : null}
            </View>
            <View style={styles.text}>
              <Text variant={current ? 'bodyStrong' : 'body'} color={done || current ? colors.ink : colors.subtle}>
                {step.label(service)}
              </Text>
              {at && (done || current) ? (
                <Text variant="caption" color={colors.muted}>
                  {formatTime(at)}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: space.md },
  rail: { alignItems: 'center', width: 20 },
  dot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { width: 2, flex: 1, minHeight: 16, backgroundColor: colors.line },
  text: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', paddingBottom: space.md },
});
