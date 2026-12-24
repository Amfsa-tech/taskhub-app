import { useState } from 'react';
import { Pressable, StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { CalendarOverlay, formatYmd } from './calendar-overlay';

/**
 * A tappable date control that opens the shared calendar, so dates and
 * birthdays are always picked from a calendar instead of typed as free text.
 * Renders only the control; wrap it with the screen's own label/field markup.
 * `value` is the backend's YYYY-MM-DD string (empty means not set).
 */
export function DateField({
  value,
  onChange,
  placeholder = 'Select a date',
  minimumDate,
  maximumDate,
  defaultDate,
  style,
  textStyle,
  textColor,
  placeholderColor,
  accessibilityLabel,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minimumDate?: Date;
  maximumDate?: Date;
  /** Where the calendar opens when no value is set yet. */
  defaultDate?: Date;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  textColor: string;
  placeholderColor: string;
  accessibilityLabel?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel ?? placeholder}${value ? `: ${value}` : ''}. Tap to choose a date.`}
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[style, styles.center]}>
        <Text style={[styles.value, textStyle, { color: value ? textColor : placeholderColor }]} numberOfLines={1}>
          {value || placeholder}
        </Text>
      </Pressable>
      {open ? (
        <CalendarOverlay
          value={parsed ?? defaultDate ?? maximumDate ?? new Date()}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          onDismiss={() => setOpen(false)}
          onSelect={(date) => onChange(formatYmd(date))}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  center: { justifyContent: 'center' },
  value: { fontFamily: 'Geist_500Medium', fontSize: 17, letterSpacing: -0.41 },
});
