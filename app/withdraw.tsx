import { isIdentityRequiredError } from '@/lib/task-kyc';
import { showTaskActionError } from '@/lib/task-identity-alert';
import { getSupportScope, makeSupportIssue } from '@/lib/support-context';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ScreenHeader } from '@/components/taskhub/screen-header';
import { SupportContactButton } from '@/components/taskhub/support-contact';
import { useSavedBankAccounts, useTaskerBalance, useTaskerBankAccount } from '@/lib/api/queries';
import { ApiError } from '@/lib/api/client';
import { formatNaira } from '@/lib/api/tasks';
import { requestWithdrawal } from '@/lib/api/wallet';
import { useAuth } from '@/lib/auth/auth-context';
import { confirmWalletWithdrawalBiometrics } from '@/lib/auth/biometrics';
import { STELLAR_WALLET_ENABLED } from '@/lib/config';

const COLORS = {
  canvas: '#f9f9fb',
  surface: '#ffffff',
  border: '#e0e0ea',
  brand: '#6c3bff',
  brandSubtle: '#f3eeff',
  textPrimary: '#111122',
  textSecondary: '#5a5a70',
  placeholder: '#a0a0ba',
  onBrand: '#ffffff',
  warningBg: '#fffbea',
  warningText: '#92400e',
  error: '#dc2626',
};

const MIN_WITHDRAWAL = 500;

/**
 * Tasker payout request. Bank transfer only — the money goes to the single
 * saved bank account, and the backend holds every request for admin approval
 * (the wallet is debited immediately).
 *
 * A transaction PIN is required when enabled on the account.
 */
export default function WithdrawScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { accountType, user } = useAuth();
  const isTasker = accountType === 'tasker';
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const accountRef = useRef('');
  const requestScopeRef = useRef('');
  accountRef.current = `${accountType}:${user?._id ?? ''}`;
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const balanceQ = useTaskerBalance(isTasker);
  const bankQ = useTaskerBankAccount(isTasker);
  const savedBanksQ = useSavedBankAccounts(isTasker);

  const [amountInput, setAmountInput] = useState('');
  const [method, setMethod] = useState<'bank_transfer' | 'stellar_crypto'>('bank_transfer');
  const [stellarAddress, setStellarAddress] = useState('');
  const payoutMethod = STELLAR_WALLET_ENABLED ? method : 'bank_transfer';
  const [selectedBankId, setSelectedBankId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [needsPin, setNeedsPin] = useState(false);
  const [pinLockedUntil, setPinLockedUntil] = useState(0);

  const available = balanceQ.data?.data?.availableToWithdraw ?? 0;
  const pendingAmount = balanceQ.data?.data?.pendingWithdrawals ?? 0;
  const account = bankQ.data?.data ?? null;
  const savedBanks = savedBanksQ.data?.data ?? [];
  const selectedBank =
    savedBanks.find((bank) => bank._id === selectedBankId) ||
    savedBanks.find((bank) => bank.isDefault) ||
    savedBanks[0] ||
    null;
  const hasPayoutAccount = Boolean(selectedBank || account);

  // The backend allows one open request at a time; a non-zero pending total
  // means the next request would be rejected, so say that up front.
  const hasPendingWithdrawal = pendingAmount > 0;

  const withdrawMutation = useMutation({
    mutationFn: async (amount: number) => {
      const requestScope = getSupportScope();
      requestScopeRef.current = requestScope;
      if (!user?._id || accountType !== 'tasker') throw new Error('Sign in to your tasker account to withdraw.');
      const requestAccount = accountRef.current;
      const isCurrent = () => mountedRef.current && requestAccount === accountRef.current && requestScope === getSupportScope();
      // Freeze the selected amount, destination and PIN for this confirmation.
      const payload = {
        amount,
        pin: pin || undefined,
        payoutMethod,
        bankId: payoutMethod === 'bank_transfer' ? selectedBank?._id : undefined,
        stellarAddress: payoutMethod === 'stellar_crypto' ? stellarAddress.trim() : undefined,
      };
      try {
        const confirmed = await confirmWalletWithdrawalBiometrics(user._id, accountType);
        if (!confirmed || !isCurrent()) return null;
        const result = await requestWithdrawal(payload);
        return isCurrent() ? result : null;
      } catch (error) {
        if (!isCurrent()) return null;
        throw error;
      }
    },
    onSuccess: (res) => {
      if (!res || !mountedRef.current || requestScopeRef.current !== getSupportScope()) return;
      queryClient.invalidateQueries({ queryKey: ['wallet'] });
      Alert.alert(
        'Request submitted',
        `Your withdrawal of ${formatNaira(res.data.amount)} is awaiting approval. The amount has been reserved from your balance.`,
        [{ text: 'OK', onPress: () => router.back() }],
      );
    },
    onError: (err) => {
      if (!mountedRef.current || requestScopeRef.current !== getSupportScope()) return;
      const details = err instanceof ApiError ? err.body as { retryAfter?: number; attemptsRemaining?: number; availableAt?: string } : undefined;
      const message = err instanceof Error ? err.message : 'Could not request a withdrawal.';
      if (err instanceof ApiError) {
        if (err.code === 'PIN_REQUIRED' || err.code === 'INCORRECT_PIN' || err.code === 'PIN_LOCKED' || /transaction pin is required/i.test(message)) {
          setNeedsPin(true);
          setPin('');
        }
        if (err.code === 'PIN_LOCKED' && details?.retryAfter) {
          setPinLockedUntil(Date.now() + details.retryAfter * 1000);
          setError(`${message} Try again in ${Math.ceil(details.retryAfter / 60)} minutes.`);
          return;
        }
        if (err.code === 'PAYOUT_HOLD' && details?.availableAt) {
          setError(`${message} Available ${new Date(details.availableAt).toLocaleString()}.`);
          return;
        }
        if (err.code === 'INCORRECT_PIN' && details?.attemptsRemaining != null) {
          setError(`${message}. Attempts remaining: ${details.attemptsRemaining}.`);
          return;
        }
      }
      setError(message);
      if (isIdentityRequiredError(err)) showTaskActionError('Could not withdraw', err, () => router.push('/nin-verification'));
    },
    onSettled: () => { submittingRef.current = false; },
  });

  const submit = () => {
    if (submittingRef.current || loading || hasPendingWithdrawal || (payoutMethod === 'bank_transfer' && !hasPayoutAccount)) return;
    if (pinLockedUntil > Date.now()) {
      setError(`Your PIN is locked. Try again at ${new Date(pinLockedUntil).toLocaleTimeString()}.`);
      return;
    }
    setError(null);
    if (needsPin && pin.length !== 4) {
      setError('Enter your 4-digit transaction PIN.');
      return;
    }
    const amount = Number(amountInput.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter the amount you want to withdraw.');
      return;
    }
    if (amount < MIN_WITHDRAWAL) {
      setError(`The minimum withdrawal is ${formatNaira(MIN_WITHDRAWAL)}.`);
      return;
    }
    if (amount > available) {
      setError(`That's more than your available balance of ${formatNaira(available)}.`);
      return;
    }
    if (payoutMethod === 'stellar_crypto' && !stellarAddress.trim()) {
      setError('Enter the Stellar destination address.');
      return;
    }
    submittingRef.current = true;
    withdrawMutation.mutate(amount);
  };

  const loading = balanceQ.isLoading || bankQ.isLoading || savedBanksQ.isLoading;
  const submitting = withdrawMutation.isPending;

  if (!isTasker) {
    // Only taskers have payouts — client money leaves via task escrow.
    return (
      <View style={styles.container}>
        <StatusBar style="dark" />
        <ScreenHeader title="Withdraw" />
        <View style={styles.state}>
          <Text style={styles.stateText}>
            Withdrawals are for tasker earnings. Switch to your tasker account to request a payout.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <ScreenHeader title="Withdraw" />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {loading ? (
          <View style={styles.state}>
            <ActivityIndicator color={COLORS.brand} />
          </View>
        ) : (
          <>
            <KeyboardAwareScrollView
              style={styles.flex}
              contentContainerStyle={styles.scroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              {/* Available balance */}
              <View style={styles.balanceCard}>
                <Text style={styles.balanceLabel}>Available to withdraw</Text>
                <Text style={styles.balanceValue}>{formatNaira(available)}</Text>
              </View>

              {hasPendingWithdrawal && (
                <View style={styles.noticeCard}>
                  <Ionicons name="time-outline" size={18} color={COLORS.warningText} />
                  <Text style={styles.noticeText}>
                    You have a withdrawal of {formatNaira(pendingAmount)} awaiting approval. You
                    can request another once it&apos;s processed.
                  </Text>
                </View>
              )}

              {/* Destination account */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Payout method</Text>
                <View style={styles.methodRow}>
                  <Pressable disabled={submitting} style={[styles.methodButton, method === 'bank_transfer' && styles.methodButtonActive]} onPress={() => setMethod('bank_transfer')}><Text style={[styles.methodText, method === 'bank_transfer' && styles.methodTextActive]}>Bank account</Text></Pressable>
                  {STELLAR_WALLET_ENABLED && <Pressable disabled={submitting} style={[styles.methodButton, method === 'stellar_crypto' && styles.methodButtonActive]} onPress={() => setMethod('stellar_crypto')}><Text style={[styles.methodText, method === 'stellar_crypto' && styles.methodTextActive]}>Stellar</Text></Pressable>}
                </View>
                {payoutMethod === 'stellar_crypto' ? (
                  <TextInput
                    style={styles.input}
                    placeholder="Stellar public address"
                    placeholderTextColor={COLORS.placeholder}
                    value={stellarAddress}
                    onChangeText={setStellarAddress}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    editable={!submitting}
                  />
                ) : selectedBank ? (
                  <View style={styles.accountList}>
                    {savedBanks.map((bank) => (
                      <Pressable
                        key={bank._id}
                        disabled={submitting}
                        style={[styles.accountCard, bank._id === selectedBank._id && styles.accountCardSelected]}
                        onPress={() => setSelectedBankId(bank._id)}>
                        <View style={styles.bankIcon}>
                          <Ionicons name="business-outline" size={20} color={COLORS.brand} />
                        </View>
                        <View style={styles.accountInfo}>
                          <Text style={styles.accountName}>{bank.accountName}</Text>
                          <Text style={styles.accountMeta}>{bank.bankName} • {bank.accountNumber}</Text>
                        </View>
                        <Ionicons
                          name={bank._id === selectedBank._id ? 'radio-button-on' : 'radio-button-off'}
                          size={21}
                          color={COLORS.brand}
                        />
                      </Pressable>
                    ))}
                    <Pressable disabled={submitting} hitSlop={8} onPress={() => router.push('/bank-account')}>
                      <Text style={styles.changeLink}>Manage payout accounts</Text>
                    </Pressable>
                  </View>
                ) : account ? (
                  <View style={styles.accountCard}>
                    <View style={styles.bankIcon}>
                      <Ionicons name="business-outline" size={20} color={COLORS.brand} />
                    </View>
                    <View style={styles.accountInfo}>
                      <Text style={styles.accountName}>{account.accountName}</Text>
                      <Text style={styles.accountMeta}>{account.bankName} • {account.accountNumber}</Text>
                    </View>
                    <Pressable disabled={submitting} hitSlop={8} onPress={() => router.push('/bank-account')}>
                      <Text style={styles.changeLink}>Manage</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable style={styles.accountCard} onPress={() => router.push('/bank-account')}>
                    <View style={styles.bankIcon}>
                      <Ionicons name="add" size={20} color={COLORS.brand} />
                    </View>
                    <View style={styles.accountInfo}>
                      <Text style={styles.accountName}>Add a bank account</Text>
                      <Text style={styles.accountMeta}>Required before you can withdraw</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={COLORS.textSecondary} />
                  </Pressable>
                )}
              </View>

              {/* Amount */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Amount (₦)</Text>
                <TextInput
                  style={styles.input}
                  placeholder={`Minimum ${formatNaira(MIN_WITHDRAWAL)}`}
                  placeholderTextColor={COLORS.placeholder}
                  value={amountInput}
                  onChangeText={(text) => {
                    setAmountInput(text);
                    if (error) setError(null);
                  }}
                  keyboardType="numeric"
                  editable={!submitting && !hasPendingWithdrawal && (payoutMethod === 'stellar_crypto' || hasPayoutAccount)}
                />
                <Text style={styles.hint}>
                  Requests are reviewed before payout, the amount is reserved from your balance
                  right away.
                </Text>
              </View>
              {needsPin && <View style={styles.section}>
                <Text style={styles.sectionTitle}>Transaction PIN</Text>
                <TextInput
                  accessibilityLabel="Transaction PIN"
                  style={styles.input}
                  value={pin}
                  onChangeText={(value) => setPin(value.replace(/\D/g, '').slice(0, 4))}
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={4}
                  editable={!submitting}
                />
              </View>}
            </KeyboardAwareScrollView>

            {/* Footer */}
            <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
              {error ? <View style={{ gap: 12 }}>
                <Text style={styles.error}>{error}</Text>
                <SupportContactButton issue={makeSupportIssue("withdrawal", error)} />
              </View> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Request withdrawal"
                style={({ pressed }) => [
                  styles.button,
                  pressed && styles.pressed,
                  (submitting || hasPendingWithdrawal || (payoutMethod === 'bank_transfer' && !hasPayoutAccount)) && styles.buttonDisabled,
                ]}
                onPress={submit}
                disabled={submitting || hasPendingWithdrawal || (payoutMethod === 'bank_transfer' && !hasPayoutAccount)}>
                {submitting ? (
                  <ActivityIndicator color={COLORS.onBrand} />
                ) : (
                  <Text style={styles.buttonLabel}>Request Withdrawal</Text>
                )}
              </Pressable>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.canvas },
  flex: { flex: 1 },
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 24,
  },
  state: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  stateText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.32,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  balanceCard: {
    backgroundColor: COLORS.brand,
    borderRadius: 16,
    padding: 20,
    gap: 6,
  },
  balanceLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 14,
    letterSpacing: -0.15,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  balanceValue: {
    fontFamily: 'Geist_700Bold',
    fontSize: 32,
    letterSpacing: -0.5,
    color: COLORS.onBrand,
  },
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: COLORS.warningBg,
    borderRadius: 12,
    padding: 14,
  },
  noticeText: {
    flex: 1,
    fontFamily: 'Geist_500Medium',
    fontSize: 14,
    lineHeight: 19,
    letterSpacing: -0.15,
    color: COLORS.warningText,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 16,
    letterSpacing: -0.32,
    color: COLORS.textPrimary,
  },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 14,
  },
  methodRow: { flexDirection: 'row', gap: 10 },
  methodButton: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface },
  methodButtonActive: { borderColor: COLORS.brand, backgroundColor: COLORS.brandSubtle },
  methodText: { fontFamily: 'Geist_600SemiBold', fontSize: 14, color: COLORS.textSecondary },
  methodTextActive: { color: COLORS.brand },
  accountList: { gap: 10 },
  accountCardSelected: { borderColor: COLORS.brand },
  bankIcon: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: COLORS.brandSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountInfo: {
    flex: 1,
    gap: 2,
  },
  accountName: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.textPrimary,
  },
  accountMeta: {
    fontFamily: 'Geist_400Regular',
    fontSize: 13,
    letterSpacing: -0.08,
    color: COLORS.textSecondary,
  },
  changeLink: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 14,
    letterSpacing: -0.15,
    color: COLORS.brand,
  },
  input: {
    height: 52,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 16,
    fontFamily: 'Geist_600SemiBold',
    fontSize: 20,
    letterSpacing: -0.26,
    color: COLORS.textPrimary,
  },
  hint: {
    fontFamily: 'Geist_400Regular',
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: -0.08,
    color: COLORS.textSecondary,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 8,
  },
  button: {
    height: 48,
    borderRadius: 12,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.9 },
  buttonDisabled: { opacity: 0.5 },
  buttonLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    letterSpacing: -0.41,
    color: COLORS.onBrand,
  },
  error: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.error,
    textAlign: 'center',
  },
});
