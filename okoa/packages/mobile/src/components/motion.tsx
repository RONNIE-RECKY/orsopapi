import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { colors } from '../theme';

const PRESS_SPRING = { damping: 18, stiffness: 320, mass: 0.6 };

/** Steps between items that appear one after another, capped so long lists don't drag. */
const STAGGER_MS = 55;
const MAX_STAGGER = 8;

/**
 * Fades and lifts its children into place when they mount. Give list items
 * their index to have them arrive one after another. Phones set to reduce
 * motion get a plain fade.
 */
export function Appear({
  children,
  index = 0,
  style,
  rise = true,
}: {
  children: ReactNode;
  index?: number;
  style?: StyleProp<ViewStyle>;
  rise?: boolean;
}) {
  const delay = Math.min(index, MAX_STAGGER) * STAGGER_MS;
  const entering = rise
    ? FadeInDown.duration(380).delay(delay).easing(Easing.out(Easing.cubic))
    : FadeIn.duration(320).delay(delay);
  return (
    <Animated.View entering={entering} style={style}>
      {children}
    </Animated.View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface PressScaleProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  /** Style while held down, e.g. a darker background. */
  pressedStyle?: StyleProp<ViewStyle>;
  /** How far it shrinks under a finger. */
  scaleTo?: number;
  children: ReactNode;
}

/** A pressable that gives a little under the finger and springs back. */
export function PressScale({
  style,
  pressedStyle,
  scaleTo = 0.97,
  onPressIn,
  onPressOut,
  disabled,
  children,
  ...rest
}: PressScaleProps) {
  const scale = useSharedValue(1);
  const pressed = useSharedValue(0);
  const reduced = useReducedMotion();
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const held = useAnimatedStyle(() => ({ opacity: pressed.value }));

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(e) => {
        if (!reduced) scale.value = withSpring(scaleTo, PRESS_SPRING);
        pressed.value = 1;
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withSpring(1, PRESS_SPRING);
        pressed.value = withTiming(0, { duration: 160 });
        onPressOut?.(e);
      }}
      style={[style, animated]}
    >
      {pressedStyle ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, pressedStyle, held]} />
      ) : null}
      {children}
    </AnimatedPressable>
  );
}

function Ring({ size, color, delay, duration }: { size: number; color: string; delay: number; duration: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration, easing: Easing.out(Easing.quad) }), -1));
    return () => cancelAnimation(t);
  }, [t, delay, duration]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.4 * (1 - t.value),
    transform: [{ scale: 0.3 + 0.7 * t.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        style,
      ]}
    />
  );
}

/**
 * Rings spreading out from whatever sits in the middle, like a radar sweep.
 * Used while we look for someone nearby.
 */
export function Pulse({
  size = 180,
  color = colors.brandBright,
  rings = 3,
  duration = 2400,
  children,
}: {
  size?: number;
  color?: string;
  rings?: number;
  duration?: number;
  children?: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {reduced ? (
        <View
          style={{
            position: 'absolute',
            width: size * 0.7,
            height: size * 0.7,
            borderRadius: size,
            backgroundColor: color,
            opacity: 0.18,
          }}
        />
      ) : (
        Array.from({ length: rings }, (_, i) => (
          <Ring key={i} size={size} color={color} delay={(i * duration) / rings} duration={duration} />
        ))
      )}
      {children}
    </View>
  );
}

/** Bobs its children gently up and down, for a drawing that should feel alive. */
export function Float({
  children,
  distance = 6,
  duration = 1600,
  style,
}: {
  children: ReactNode;
  distance?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const y = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const ease = Easing.inOut(Easing.sin);
    y.value = withRepeat(
      withSequence(withTiming(-distance, { duration, easing: ease }), withTiming(0, { duration, easing: ease })),
      -1,
    );
    return () => cancelAnimation(y);
  }, [y, distance, duration, reduced]);
  const animated = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
