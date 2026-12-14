import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

/** Shown to taskers once a poster has funded the task's escrow. */
export function PaymentSecuredBadge() {
  return (
    <View accessibilityLabel="Payment secured" style={styles.badge}>
      <Ionicons name="shield-checkmark" size={14} color="#047857" />
      <Text style={styles.text}>Payment secured</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: '#ecfdf5', alignSelf: 'flex-start' },
  text: { fontFamily: 'Geist_500Medium', fontSize: 12, color: '#047857' },
});
