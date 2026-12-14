import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text as RNText,
  View,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type TextProps as RNTextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { colors, radius, shadow, space, type as typeScale, type TypeVariant } from '../theme';
import { EmptyArt, type EmptyArtKind } from './illustrations';
import { Appear, PressScale } from './motion';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({ name, size = 20, color = colors.ink }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

type GlyphName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Vehicle and trade glyphs (tow truck, fuel pump, tyre...) that the UI icon set lacks. */
export function ServiceIcon({ name, size = 20, color = colors.ink }: { name: string; size?: number; color?: string }) {
  return <MaterialCommunityIcons name={name as GlyphName} size={size} color={color} />;
}

/* ---------- Text ---------- */

export interface TextProps extends RNTextProps {
  variant?: TypeVariant;
  color?: string;
  align?: TextStyle['textAlign'];
}

export function Text({ variant = 'body', color = colors.ink, align, style, ...rest }: TextProps) {
  return <RNText {...rest} style={[typeScale[variant], { color, textAlign: align }, style]} />;
}

/* ---------- Button ---------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark';

const BUTTON: Record<ButtonVariant, { bg: string; pressed: string; fg: string; border?: string }> = {
  primary: { bg: colors.brand, pressed: colors.brandPressed, fg: '#fff' },
  dark: { bg: colors.night, pressed: colors.nightSoft, fg: '#fff' },
  secondary: { bg: colors.surface, pressed: colors.canvas, fg: colors.ink, border: colors.lineStrong },
  ghost: { bg: 'transparent', pressed: colors.canvas, fg: colors.ink },
  danger: { bg: colors.dangerSoft, pressed: '#FBD9D6', fg: colors.danger },
};

export interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  title: string;
  variant?: ButtonVariant;
  size?: 'md' | 'lg';
  icon?: IconName;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  title,
  variant = 'primary',
  size = 'lg',
  icon,
  loading,
  disabled,
  style,
  onPress,
  ...rest
}: ButtonProps) {
  const v = BUTTON[variant];
  const inactive = disabled || loading;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={(e) => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress?.(e);
      }}
      style={[
        styles.button,
        size === 'md' && styles.buttonMd,
        { backgroundColor: v.bg, borderColor: v.border ?? 'transparent' },
        inactive && styles.buttonDisabled,
        style,
      ]}
      pressedStyle={{ backgroundColor: v.pressed, borderRadius: radius.md - 1 }}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={size === 'md' ? 18 : 20} color={v.fg} /> : null}
          <Text variant="bodyStrong" color={v.fg}>
            {title}
          </Text>
        </>
      )}
    </PressScale>
  );
}

/* ---------- Surfaces ---------- */

export function Card({
  children,
  style,
  onPress,
  padded = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padded?: boolean;
}) {
  const base = [styles.card, padded && styles.cardPadded, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <PressScale
      onPress={onPress}
      accessibilityRole="button"
      scaleTo={0.98}
      style={base}
      pressedStyle={{ backgroundColor: colors.canvas, borderRadius: radius.lg }}
    >
      {children}
    </PressScale>
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  return <View style={[styles.divider, { marginLeft: inset }]} />;
}

export function Row({
  children,
  gap = space.sm,
  align = 'center',
  justify,
  style,
}: {
  children: ReactNode;
  gap?: number;
  align?: ViewStyle['alignItems'];
  justify?: ViewStyle['justifyContent'];
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: align, justifyContent: justify, gap }, style]}>{children}</View>
  );
}

/* ---------- Pills, chips, badges ---------- */

export type Tone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

const TONES: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: colors.canvas, fg: colors.inkSoft },
  brand: { bg: colors.brandSoft, fg: colors.brandPressed },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  info: { bg: colors.infoSoft, fg: colors.info },
};

export function Pill({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const t = TONES[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      {icon ? <Icon name={icon} size={12} color={t.fg} /> : null}
      <Text variant="micro" color={t.fg}>
        {label.toUpperCase()}
      </Text>
    </View>
  );
}

export function VerifiedBadge() {
  return (
    <View style={styles.verified} accessibilityLabel="Verified by Okoa">
      <Icon name="shield-checkmark" size={14} color={colors.success} />
      <Text variant="label" color={colors.success}>
        Verified
      </Text>
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
}) {
  return (
    <PressScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      scaleTo={0.94}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      {icon ? <Icon name={icon} size={16} color={selected ? colors.brandPressed : colors.inkSoft} /> : null}
      <Text variant="label" color={selected ? colors.brandPressed : colors.inkSoft}>
        {label}
      </Text>
    </PressScale>
  );
}

/** A compact two-to-four way switch, e.g. Current / History. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; badge?: number }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.segment} accessibilityRole="tablist">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={[styles.segmentItem, selected && styles.segmentActive]}
          >
            <Text variant="label" color={selected ? colors.ink : colors.muted}>
              {o.label}
            </Text>
            {o.badge ? (
              <View style={styles.segmentBadge}>
                <Text variant="micro" color="#fff">
                  {o.badge > 9 ? '9+' : o.badge}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Label and amount lines with an optional total underneath. */
export function PriceLines({
  lines,
  currency,
  total,
  totalLabel = 'Total',
}: {
  lines: { label: string; amount: number }[];
  currency: string;
  total?: number;
  totalLabel?: string;
}) {
  const money = (n: number) => `${currency} ${Math.round(n).toLocaleString('en-US')}`;
  return (
    <View style={{ gap: space.xs }}>
      {lines.map((l, i) => (
        <Row key={`${l.label}-${i}`} justify="space-between" gap={space.md}>
          <Text variant="caption" color={colors.muted} style={{ flex: 1 }}>
            {l.label}
          </Text>
          <Text variant="caption" color={colors.inkSoft}>
            {money(l.amount)}
          </Text>
        </Row>
      ))}
      {total !== undefined ? (
        <Row justify="space-between" style={styles.priceTotal}>
          <Text variant="bodyStrong">{totalLabel}</Text>
          <Text variant="bodyStrong">{money(total)}</Text>
        </Row>
      ) : null}
    </View>
  );
}

/* ---------- Lists ---------- */

export function ListRow({
  icon,
  iconColor = colors.inkSoft,
  title,
  subtitle,
  right,
  onPress,
  chevron = !!onPress,
  destructive,
}: {
  icon?: IconName;
  iconColor?: string;
  title: string;
  subtitle?: string | null;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  destructive?: boolean;
}) {
  const content = (
    <>
      {icon ? (
        <View style={styles.rowIcon}>
          <Icon name={icon} size={20} color={destructive ? colors.danger : iconColor} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong" color={destructive ? colors.danger : colors.ink}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" color={colors.muted} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {chevron ? <Icon name="chevron-forward" size={18} color={colors.subtle} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.canvas }]}
    >
      {content}
    </Pressable>
  );
}

export function SectionTitle({ children, action }: { children: string; action?: ReactNode }) {
  return (
    <Row justify="space-between" style={{ marginBottom: space.sm }}>
      <Text variant="micro" color={colors.muted}>
        {children.toUpperCase()}
      </Text>
      {action}
    </Row>
  );
}

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <Row gap={1}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Icon
          key={i}
          name={value >= i ? 'star' : value >= i - 0.5 ? 'star-half' : 'star-outline'}
          size={size}
          color="#F5A524"
        />
      ))}
    </Row>
  );
}

export function StarInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <Row gap={space.sm} justify="center">
      {[1, 2, 3, 4, 5].map((i) => (
        <Pressable key={i} onPress={() => onChange(i)} accessibilityLabel={`${i} star${i > 1 ? 's' : ''}`} hitSlop={6}>
          <Icon name={value >= i ? 'star' : 'star-outline'} size={36} color="#F5A524" />
        </Pressable>
      ))}
    </Row>
  );
}

export function Avatar({ name, size = 44, tint = colors.brandSoft }: { name: string; size?: number; tint?: string }) {
  const letters = name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: tint }]}>
      <Text variant="bodyStrong" color={colors.brandPressed} style={{ fontSize: size * 0.38 }}>
        {letters}
      </Text>
    </View>
  );
}

export function IconBadge({
  name,
  glyph,
  color = colors.brand,
  background = colors.brandSoft,
  size = 44,
}: {
  name?: IconName;
  /** MaterialCommunityIcons glyph, used instead of `name`. */
  glyph?: string;
  color?: string;
  background?: string;
  size?: number;
}) {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: background }]}>
      {glyph ? (
        <ServiceIcon name={glyph} size={size * 0.52} color={color} />
      ) : (
        <Icon name={name ?? 'ellipse'} size={size * 0.5} color={color} />
      )}
    </View>
  );
}

export function EmptyState({
  icon,
  art,
  title,
  body,
  action,
}: {
  icon: IconName;
  /** A drawing to show instead of the icon. */
  art?: EmptyArtKind;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <Appear style={styles.empty}>
      {art ? (
        <EmptyArt kind={art} width={168} />
      ) : (
        <IconBadge name={icon} size={56} color={colors.muted} background={colors.canvas} />
      )}
      <Text variant="heading" align="center">
        {title}
      </Text>
      {body ? (
        <Text color={colors.muted} align="center">
          {body}
        </Text>
      ) : null}
      {action}
    </Appear>
  );
}

export function Notice({ tone = 'info', title, body }: { tone?: Tone; title: string; body?: string | null }) {
  const t = TONES[tone];
  const icon: IconName =
    tone === 'danger'
      ? 'alert-circle'
      : tone === 'warning'
        ? 'warning'
        : tone === 'success'
          ? 'checkmark-circle'
          : 'information-circle';
  return (
    <View style={[styles.notice, { backgroundColor: t.bg }]}>
      <Icon name={icon} size={20} color={t.fg} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong" color={t.fg}>
          {title}
        </Text>
        {body ? (
          <Text variant="caption" color={colors.inkSoft}>
            {body}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', padding: 4, borderRadius: radius.md, backgroundColor: colors.line },
  segmentItem: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: space.xs,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
  },
  segmentActive: { backgroundColor: colors.surface },
  segmentBadge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priceTotal: {
    marginTop: space.xs,
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  button: {
    minHeight: 54,
    borderRadius: radius.md,
    paddingHorizontal: space.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    borderWidth: 1,
  },
  buttonMd: { minHeight: 44, paddingHorizontal: space.lg },
  buttonDisabled: { opacity: 0.5 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    ...shadow.card,
  },
  cardPadded: { padding: space.lg },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  chipSelected: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    minHeight: 56,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxxl, paddingHorizontal: space.xl },
  notice: { flexDirection: 'row', gap: space.md, padding: space.md, borderRadius: radius.md },
});
