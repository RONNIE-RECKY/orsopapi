import { useRef, useState, type ReactNode, type Ref } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';
import { colors, radius, space, type as typeScale } from '../theme';
import { Text } from './primitives';

export interface TextFieldProps extends Omit<TextInputProps, 'ref'> {
  ref?: Ref<TextInputInstance>;
  label?: string;
  hint?: string;
  error?: string | null;
  prefix?: ReactNode;
  suffix?: ReactNode;
}

export function TextField({
  ref,
  label,
  hint,
  error,
  prefix,
  suffix,
  style,
  onFocus,
  onBlur,
  multiline,
  ...rest
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Text variant="label" color={colors.inkSoft}>
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.field,
          multiline && styles.fieldMultiline,
          focused && styles.fieldFocused,
          error ? styles.fieldError : null,
        ]}
      >
        {prefix}
        <TextInput
          ref={ref}
          placeholderTextColor={colors.subtle}
          style={[styles.input, multiline && { textAlignVertical: 'top', minHeight: 88 }, style]}
          multiline={multiline}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...rest}
        />
        {suffix}
      </View>
      {error ? (
        <Text variant="caption" color={colors.danger}>
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" color={colors.muted}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const groupDigits = (n: number) => n.toLocaleString('en-US');

/**
 * Whole-shilling amounts with thousands separators as you type. Reports
 * undefined while the field is empty so callers can tell "not set" from zero.
 */
export function AmountField({
  value,
  onChange,
  currency = 'UGX',
  ...rest
}: Omit<TextFieldProps, 'value' | 'onChange' | 'onChangeText' | 'keyboardType' | 'prefix'> & {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  currency?: string;
}) {
  return (
    <TextField
      {...rest}
      value={value === undefined ? '' : groupDigits(value)}
      onChangeText={(text) => {
        const digits = text.replace(/[^\d]/g, '').slice(0, 10);
        onChange(digits ? Number(digits) : undefined);
      }}
      keyboardType="number-pad"
      prefix={<Text color={colors.muted}>{currency}</Text>}
    />
  );
}

/** Six boxes backed by one hidden input so paste and SMS autofill both work. */
export function OtpInput({
  value,
  onChange,
  length = 6,
  error,
  autoFocus = true,
}: {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  error?: boolean;
  autoFocus?: boolean;
}) {
  const input = useRef<TextInputInstance>(null);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable onPress={() => input.current?.focus()} style={styles.otpRow} accessibilityLabel="Verification code">
      {Array.from({ length }, (_, i) => {
        const active = focused && i === Math.min(value.length, length - 1);
        return (
          <View key={i} style={[styles.otpBox, active && styles.fieldFocused, error && styles.fieldError]}>
            <Text variant="title">{value[i] ?? ''}</Text>
          </View>
        );
      })}
      <TextInput
        ref={input}
        value={value}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={length}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.otpHidden}
        caretHidden
      />
    </Pressable>
  );
}

export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  max = 999,
  format = String,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  format?: (v: number) => string;
}) {
  const button = (label: string, next: number, disabled: boolean) => (
    <Pressable
      onPress={() => onChange(next)}
      disabled={disabled}
      accessibilityLabel={label === '−' ? 'Decrease' : 'Increase'}
      style={({ pressed }) => [
        styles.stepperButton,
        pressed && { backgroundColor: colors.canvas },
        disabled && { opacity: 0.4 },
      ]}
    >
      <Text variant="title">{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.stepper}>
      {button('−', Math.max(min, value - step), value <= min)}
      <Text variant="heading" style={{ minWidth: 72, textAlign: 'center' }}>
        {format(value)}
      </Text>
      {button('+', Math.min(max, value + step), value >= max)}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 52,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  fieldMultiline: { alignItems: 'flex-start', paddingVertical: space.sm },
  fieldFocused: { borderColor: colors.brand, borderWidth: 1.5 },
  fieldError: { borderColor: colors.danger },
  // The field's own border shows focus, so the browser outline is dropped in the web preview.
  input: {
    flex: 1,
    ...typeScale.body,
    color: colors.ink,
    paddingVertical: space.sm,
    ...(Platform.OS === 'web' ? { outlineStyle: 'solid', outlineWidth: 0 } : null),
  },
  otpRow: { flexDirection: 'row', gap: space.sm, justifyContent: 'space-between' },
  otpBox: {
    flex: 1,
    aspectRatio: 0.86,
    maxWidth: 56,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  otpHidden: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.md,
    padding: space.xs,
  },
  stepperButton: {
    width: 48,
    height: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
