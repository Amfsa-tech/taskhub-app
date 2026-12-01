import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useVerificationStatus } from '@/lib/api/queries';

export function PayoutVerificationNotice() {
  const router = useRouter();
  const verification = useVerificationStatus();
  if (verification.data?.data?.isVerified === true) return null;
  return <View style={styles.card}>
    <Text style={styles.title}>Verify your identity to withdraw</Text>
    <Text style={styles.body}>You can earn on remote, campus and brand campaign tasks before verification. Identity verification is required for withdrawals, payout bank settings and in-person tasks.</Text>
    {verification.isError ? <Pressable accessibilityRole="button" onPress={() => void verification.refetch()}><Text style={styles.action}>Retry verification status</Text></Pressable>
      : verification.isPending ? <Text style={styles.body}>Checking verification status…</Text>
        : <Pressable accessibilityRole="button" onPress={() => router.push('/nin-verification')}><Text style={styles.action}>Verify identity</Text></Pressable>}
  </View>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: '#f3eeff', borderRadius: 16, padding: 16, gap: 8 },
  title: { color: '#111122', fontSize: 15, fontWeight: '600' },
  body: { color: '#5a5a70', fontSize: 13, lineHeight: 20 },
  action: { color: '#6c3bff', fontSize: 14, fontWeight: '600', paddingVertical: 8 },
});
