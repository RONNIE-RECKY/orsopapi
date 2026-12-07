import { colors, Icon, radius, space, Text, type IconName } from '@okoa/mobile';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export interface SheetOption {
  label: string;
  icon: IconName;
  destructive?: boolean;
  onPress: () => void;
}

/** A small bottom sheet that behaves the same on iOS, Android and the web preview. */
export function ActionSheet({
  visible,
  title,
  message,
  options,
  onClose,
}: {
  visible: boolean;
  title: string;
  message?: string;
  options: SheetOption[];
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]}>
        <View style={styles.handle} />
        <View style={{ gap: 4, paddingHorizontal: space.xs }}>
          <Text variant="heading">{title}</Text>
          {message ? (
            <Text variant="caption" color={colors.muted}>
              {message}
            </Text>
          ) : null}
        </View>
        <View style={{ gap: space.xs }}>
          {options.map((o) => (
            <Pressable
              key={o.label}
              accessibilityRole="button"
              onPress={() => {
                onClose();
                o.onPress();
              }}
              style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.canvas }]}
            >
              <Icon name={o.icon} size={22} color={o.destructive ? colors.danger : colors.ink} />
              <Text variant="bodyStrong" color={o.destructive ? colors.danger : colors.ink}>
                {o.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <Pressable onPress={onClose} style={styles.cancel} accessibilityRole="button">
          <Text variant="bodyStrong" color={colors.muted}>
            Cancel
          </Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(11, 18, 32, 0.45)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    gap: space.lg,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    minHeight: 52,
    borderRadius: radius.md,
  },
  cancel: { alignItems: 'center', justifyContent: 'center', minHeight: 48 },
});
