import { clearSupportIssue, getSupportScope, makeSupportIssue, recordSupportIssue, type SupportIssue } from '@/lib/support-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PayoutVerificationNotice } from '@/components/taskhub/payout-verification-notice';
import { FundWalletModal } from '@/components/taskhub/fund-wallet-modal';
import { ScreenHeader } from '@/components/taskhub/screen-header';
import { continueOnWebsite } from '@/lib/mobile-web-handoff';
import { SupportContactModal } from '@/components/taskhub/support-contact';
import {
  useTaskerBalance,
  useTaskerTransactions,
  useWalletBalance,
  useWalletTransactions,
} from '@/lib/api/queries';
import { useAuth } from '@/lib/auth/auth-context';
import { confirmWalletFundingBiometrics } from '@/lib/auth/biometrics';
import { formatNaira, formatShortDate } from '@/lib/api/tasks';
import { initializeFunding, verifyFunding, transactionStatus, type WalletTransaction } from '@/lib/api/wallet';
import { STELLAR_WALLET_ENABLED } from '@/lib/config';
import { fundingReferenceFromUrl, fundingReturnReference } from '@/lib/wallet-payment-return';

const COLORS = {
  canvas: '#f9f9fb',
  surface: '#ffffff',
  sunken: '#f2f2f7',
  brand: '#6c3bff',
  onBrand: '#ffffff',
  textPrimary: '#111122',
  textSecondary: '#5a5a70',
  credit: '#15803d',
  error: '#dc2626',
  pending: '#b45309',
  pendingSurface: '#fff8e6',
  pendingBorder: '#f3c969',
};

type PendingFunding = {
  reference: string;
  authorizationUrl: string;
  amount: number;
  initiatedAt: string;
  restored?: boolean;
  accountKey?: string;
};

const PENDING_FUNDING_KEY = '@taskhub/pending-wallet-funding';

function statusNote(tx: WalletTransaction): string {
  if (tx.status === 'success') return '';
  return ` · ${tx.status}`;
}

function TransactionRow({ tx }: { tx: WalletTransaction }) {
  const credit = tx.type === 'credit';
  return (
    <View style={styles.txRow}>
      <View style={styles.txLeft}>
        <Text style={styles.txDesc} numberOfLines={1}>
          {tx.description || 'Transaction'}
        </Text>
        <Text style={styles.txDate}>
          {formatShortDate(tx.createdAt)}
          {statusNote(tx)}
        </Text>
      </View>
      <Text style={[styles.txAmount, { color: transactionStatus(tx).color }]}>
        {credit ? '+' : '-'}
        {formatNaira(tx.amount)}
      </Text>
    </View>
  );
}

export default function WalletScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { paymentReference, topUpAmount } = useLocalSearchParams<{ paymentReference?: string; topUpAmount?: string }>();
  const returnReference = fundingReturnReference(paymentReference);
  const queryClient = useQueryClient();
  const { accountType, user } = useAuth();
  const isTasker = accountType === 'tasker';

  /*
   * User and tasker wallets are different endpoints with different shapes, and
   * they are not interchangeable: `GET /api/wallet/user/balance` resolves a
   * `User` by id, so a tasker token 404s rather than 401s. Each pair is enabled
   * only for the account type it belongs to.
   */
  const userBalanceQ = useWalletBalance(!isTasker);
  const userTxQ = useWalletTransactions(!isTasker);
  const taskerBalanceQ = useTaskerBalance(isTasker);
  const taskerTxQ = useTaskerTransactions(isTasker);

  const balanceQ = isTasker ? taskerBalanceQ : userBalanceQ;
  const txQ = isTasker ? taskerTxQ : userTxQ;

  const [supportIssue, setSupportIssue] = useState<SupportIssue | null>(null);
  const [fundOpen, setFundOpen] = useState(false);
  useEffect(()=>{if(topUpAmount && Number.isFinite(Number(topUpAmount)) && Number(topUpAmount)>0)setFundOpen(true);},[topUpAmount]);
  const [funding, setFunding] = useState(false);
  const fundingRef = useRef(false);
  const fundingDismissRef = useRef<((dismissed: boolean) => void) | null>(null);
  const checkoutRef = useRef(false);
  const returnedCheckoutRef = useRef<string | null>(null);
  const [checkoutOpening, setCheckoutOpening] = useState(false);
  const mountedRef = useRef(true);
  const fundingAccountRef = useRef('');
  fundingAccountRef.current = `${accountType}:${user?._id ?? ''}`;
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fundingDismissRef.current?.(false);
      fundingDismissRef.current = null;
    };
  }, []);
  const onFundingDismiss = useCallback(() => {
    const resolve = fundingDismissRef.current;
    fundingDismissRef.current = null;
    resolve?.(true);
  }, []);
  useEffect(() => {
    // Android checkout uses a separate Activity. Commit the hidden sheet before
    // launching it; iOS must wait for the native dismissal-completion event.
    if (!fundOpen && Platform.OS !== 'ios') onFundingDismiss();
  }, [fundOpen, onFundingDismiss]);
  const [storedFunding, setPendingFunding] = useState<PendingFunding | null>(null);
  const [checkingFunding, setCheckingFunding] = useState(false);
  const checkingRef = useRef(false);
  const checkVersionRef = useRef(0);
  const pendingKey = user?._id ? `${PENDING_FUNDING_KEY}:${user._id}` : null;
  const pendingFunding = storedFunding?.accountKey === pendingKey ? storedFunding : null;

  const transactions = txQ.data?.transactions ?? [];

  // Taskers have no escrow of their own (escrow is held against the client's
  // wallet) but do have pending withdrawals, so the secondary line differs.
  const available = isTasker
    ? (taskerBalanceQ.data?.data?.availableToWithdraw ?? 0)
    : (userBalanceQ.data?.data?.availableBalance ?? 0);
  const secondaryAmount = isTasker
    ? (taskerBalanceQ.data?.data?.pendingWithdrawals ?? 0)
    : (userBalanceQ.data?.data?.totalInEscrow ?? 0);
  const secondaryLabel = isTasker ? 'pending withdrawal' : 'held in escrow';

  useEffect(() => {
    let cancelled = false;
    // A different account must never inherit the previous account's checkout UI.
    checkVersionRef.current += 1;
    checkingRef.current = false;
    setCheckingFunding(false);
    setPendingFunding(null);
    if (!pendingKey || isTasker) {
      setPendingFunding(null);
      return;
    }

    AsyncStorage.getItem(pendingKey)
      .then((stored) => {
        if (!cancelled && stored) setPendingFunding({ ...JSON.parse(stored), accountKey: pendingKey, restored: true } as PendingFunding);
      })
      .catch(() => {
        // A storage failure must not make the wallet unusable.
      });

    return () => {
      cancelled = true;
    };
  }, [isTasker, pendingKey]);

  const checkFundingStatus = useCallback(
    async (payment: PendingFunding, notify = true) => {
      if (checkingRef.current || !pendingKey) return;
      const requestScope = getSupportScope();
      const requestAccount = fundingAccountRef.current;
      const version = ++checkVersionRef.current;
      const isCurrent = () => mountedRef.current && version === checkVersionRef.current
        && requestScope === getSupportScope() && requestAccount === fundingAccountRef.current;
      checkingRef.current = true;
      setCheckingFunding(true);
      try {
        const result = await verifyFunding(payment.reference);
        if (!isCurrent()) return;
        const status = result.data.transactionStatus;
        const issue = status === 'failed' ? makeSupportIssue('payment-failed', undefined, payment.reference, requestScope)
          : status === 'pending' ? makeSupportIssue('payment-pending', undefined, payment.reference, requestScope) : undefined;
        if (issue) recordSupportIssue(issue, `payment:${payment.reference}`, requestScope);
        else if (status === 'success') clearSupportIssue(`payment:${payment.reference}`, requestScope);
        await queryClient.invalidateQueries({ queryKey: ['wallet'] });
        if (!isCurrent()) return;

        if (status === 'success' || status === 'failed') {
          await AsyncStorage.removeItem(pendingKey);
          if (!isCurrent()) return;
          setPendingFunding(null);
        }

        if (notify && requestScope === getSupportScope()) {
          if (status === 'success') {
            Alert.alert('Wallet funded', `${formatNaira(payment.amount)} was added to your wallet.`);
          } else if (status === 'failed') {
            Alert.alert('Payment not completed', 'Flutterwave reported that this payment did not go through.', [
              { text: 'Close', style: 'cancel' },
              { text: 'Contact Support', onPress: () => setSupportIssue(issue || makeSupportIssue("payment-failed", undefined, payment.reference)) },
            ]);
          } else {
            Alert.alert(
              'Payment still pending',
              'If you used bank transfer, return to Flutterwave and tap I have paid after completing the transfer.',
            );
          }
        }
      } catch (error) {
        if (!isCurrent()) return;
        const issue = makeSupportIssue('check-payment', error, payment.reference, requestScope);
        recordSupportIssue(issue, `payment:${payment.reference}`, requestScope);
        if (notify && requestScope === getSupportScope()) {
          Alert.alert(
            'Could not check payment',
            error instanceof Error ? error.message : 'Please check your connection and try again.',
            [
              { text: 'Close', style: 'cancel' },
              { text: 'Contact Support', onPress: () => setSupportIssue(issue) },
            ],
          );
        }
      } finally {
        if (isCurrent()) {
          checkingRef.current = false;
          setCheckingFunding(false);
        }
      }
    },
    [pendingKey, queryClient],
  );

  const restoredCheck = useRef(new Set<string>());
  // Resolve a saved checkout on entry too, including a wallet opened from push.
  // Background AppState events alone miss an already-active app and cold starts.
  useEffect(() => {
    if (!pendingFunding?.restored || isTasker) return;
    const key = `${pendingKey}:${pendingFunding.reference}`;
    if (restoredCheck.current.has(key)) return;
    restoredCheck.current.add(key);
    void checkFundingStatus(pendingFunding, false);
  }, [pendingFunding, isTasker, checkFundingStatus, pendingKey]);

  useEffect(() => {
    if (!pendingFunding || isTasker) return;
    const scope = getSupportScope();
    const returned = (reference: string | null) => {
      if (reference !== pendingFunding.reference || scope !== getSupportScope()) return;
      returnedCheckoutRef.current = reference;
      // Expo Router handles navigation, but Safari still needs explicit dismissal.
      if (Platform.OS === 'ios' && checkoutRef.current) {
        void WebBrowser.dismissBrowser().catch(() => {});
      }
      void checkFundingStatus(pendingFunding, false);
    };
    const listener = Linking.addEventListener('url', ({ url }) => returned(fundingReferenceFromUrl(url)));
    returned(returnReference);
    return () => listener.remove();
  }, [checkFundingStatus, isTasker, pendingFunding, returnReference]);

  useEffect(() => {
    if (!pendingFunding) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkFundingStatus(pendingFunding, false);
    });
    return () => subscription.remove();
  }, [checkFundingStatus, pendingFunding]);

  const openFundingCheckout = useCallback(async (payment: PendingFunding) => {
    if (checkoutRef.current || !mountedRef.current) return;
    checkoutRef.current = true;
    returnedCheckoutRef.current = null;
    const requestScope = getSupportScope();
    setCheckoutOpening(true);
    try {
      await WebBrowser.openBrowserAsync(payment.authorizationUrl, {
        createTask: true,
        showInRecents: true,
        showTitle: true,
      });
      if (!mountedRef.current || requestScope !== getSupportScope()) return;
      clearSupportIssue('funding', requestScope);
      // Android resolves when its separate Activity opens; iOS resolves on close.
      if (Platform.OS === 'ios' && returnedCheckoutRef.current !== payment.reference) await checkFundingStatus(payment, true);
    } catch (error) {
      if (!mountedRef.current || requestScope !== getSupportScope()) return;
      const issue = makeSupportIssue('fund-wallet', error, payment.reference, requestScope);
      recordSupportIssue(issue, 'funding', requestScope);
      Alert.alert('Could not open payment', 'Your checkout is saved. Tap Return to payment to try again.', [
        { text: 'Close', style: 'cancel' },
        { text: 'Contact Support', onPress: () => setSupportIssue(issue) },
      ]);
    } finally {
      checkoutRef.current = false;
      if (mountedRef.current) setCheckoutOpening(false);
    }
  }, [checkFundingStatus]);

  const startFunding = async (amount: number) => {
    if (fundingRef.current) return;
    fundingRef.current = true;
    const requestScope = getSupportScope();
    const requestAccount = fundingAccountRef.current;
    const isCurrentAccount = () => mountedRef.current && requestAccount === fundingAccountRef.current && requestScope === getSupportScope();
    let confirmingBiometrics = true;
    setFunding(true);
    try {
      if (!user?._id || accountType !== 'user' || !pendingKey) throw new Error('Your session is not ready. Please sign in again.');
      const confirmed = await confirmWalletFundingBiometrics(user._id, accountType);
      if (!confirmed || !isCurrentAccount()) return;
      confirmingBiometrics = false;
      const init = await initializeFunding(amount);
      if (!isCurrentAccount()) return;
      const { authorizationUrl, reference } = init.data;
      const payment: PendingFunding = {
        authorizationUrl,
        reference,
        amount,
        initiatedAt: new Date().toISOString(),
        accountKey: pendingKey,
      };

      if (!pendingKey) throw new Error('Your session is not ready. Please sign in again.');
      await AsyncStorage.setItem(pendingKey, JSON.stringify(payment));
      if (!isCurrentAccount()) return;
      setPendingFunding(payment);
      const dismissed = await new Promise<boolean>((resolve) => {
        fundingDismissRef.current = resolve;
        setFundOpen(false);
      });
      if (!dismissed || !isCurrentAccount()) return;
      await openFundingCheckout(payment);
    } catch (err) {
      if (!isCurrentAccount()) return;
      if (confirmingBiometrics) {
        Alert.alert('Payment not started', err instanceof Error ? err.message : 'Could not confirm biometrics. Please try again.');
        return;
      }
      const issue = makeSupportIssue('fund-wallet', err, undefined, requestScope);
      recordSupportIssue(issue, 'funding', requestScope);
      if (requestScope !== getSupportScope()) return;
      Alert.alert('Funding failed', err instanceof Error ? err.message : 'Please try again.', [
        { text: 'Close', style: 'cancel' },
        { text: 'Contact Support', onPress: () => { setFundOpen(false); setSupportIssue(issue); } },
      ]);
    } finally {
      fundingRef.current = false;
      if (mountedRef.current) setFunding(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <ScreenHeader title="Wallet" onBack={() => router.canGoBack() ? router.back() : router.replace('/(main)/home')} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 100 }]}
        showsVerticalScrollIndicator={false}>
        {/* Balance card */}
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Available balance</Text>
          {balanceQ.isLoading ? (
            <View accessibilityRole="progressbar" accessibilityLabel="Loading wallet balances" style={styles.balanceLoading}>
              <View style={styles.balanceSkeleton} />
              <View style={styles.escrowSkeleton} />
            </View>
          ) : balanceQ.isError ? (
            <Text style={styles.balanceError}>Couldn’t load balance</Text>
          ) : (
            <>
              <Text style={styles.balanceValue}>{formatNaira(available)}</Text>
              {secondaryAmount > 0 ? (
                <Text style={styles.escrow}>
                  {formatNaira(secondaryAmount)} {secondaryLabel}
                </Text>
              ) : null}
            </>
          )}

          {!isTasker && (
            <Pressable
              disabled={funding || checkoutOpening}
              style={({ pressed }) => [styles.fundButton, pressed && styles.pressed]}
              onPress={() => setFundOpen(true)}>
              <Text style={styles.fundLabel}>Fund Wallet</Text>
            </Pressable>
          )}
          {isTasker && (
            <Pressable
              style={({ pressed }) => [styles.fundButton, pressed && styles.pressed]}
              onPress={() => router.push('/withdraw' as any)}>
              <Text style={styles.fundLabel}>Withdraw</Text>
            </Pressable>
          )}
          {STELLAR_WALLET_ENABLED && <Pressable
            style={({ pressed }) => [styles.stellarLink, pressed && styles.pressed]}
            onPress={() => router.push('/stellar-deposit' as any)}>
            <Text style={styles.stellarLinkText}>Stellar deposit details</Text>
          </Pressable>}
        </View>

        {!isTasker && pendingFunding ? (
          <View style={styles.pendingCard}>
            <Text style={styles.pendingTitle}>Payment awaiting confirmation</Text>
            <Text style={styles.pendingCopy}>
              Your {formatNaira(pendingFunding.amount)} Flutterwave checkout is saved. You can switch
              to your bank app, then reopen the same checkout to tap I have paid.
            </Text>
            <View style={styles.pendingActions}>
              <Pressable
                style={({ pressed }) => [styles.pendingPrimary, pressed && styles.pressed]}
                disabled={funding || checkoutOpening}
                onPress={() => openFundingCheckout(pendingFunding)}>
                <Text style={styles.pendingPrimaryLabel}>Return to payment</Text>
              </Pressable>
              <Pressable
                disabled={checkingFunding}
                style={({ pressed }) => [
                  styles.pendingSecondary,
                  pressed && styles.pressed,
                  checkingFunding && styles.disabled,
                ]}
                onPress={() => checkFundingStatus(pendingFunding, true)}>
                {checkingFunding ? (
                  <ActivityIndicator size="small" color={COLORS.brand} />
                ) : (
                  <Text style={styles.pendingSecondaryLabel}>Check payment status</Text>
                )}
              </Pressable>
            </View>
            <Pressable accessibilityRole="button"
              style={styles.pendingSecondary}
              onPress={() => void continueOnWebsite({ action: 'payment-verification', reference: pendingFunding.reference })
                .catch((error) => Alert.alert('Could not open TaskHub', error instanceof Error ? error.message : 'Please try again.'))}>
              <Text style={styles.pendingSecondaryLabel}>Check payment on the website</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={async () => {
              const key = pendingKey;
              const account = fundingAccountRef.current;
              if (!key) return;
              try {
                await AsyncStorage.removeItem(key);
                if (fundingAccountRef.current === account) {
                  checkVersionRef.current += 1;
                  checkingRef.current = false;
                  setCheckingFunding(false);
                  setPendingFunding(null);
                }
              } catch { Alert.alert('Could not dismiss reminder', 'Please try again.'); }
            }}><Text style={styles.pendingCopy}>Dismiss checkout reminder</Text></Pressable>
            <Text style={styles.pendingCopy}>Dismissing this reminder does not cancel a payment. Its status stays in transaction history.</Text>
          </View>
        ) : null}

        {isTasker && <PayoutVerificationNotice />}

        {/* Transactions */}
        <Text style={styles.sectionTitle}>{isTasker ? 'Earnings' : 'Transactions'}</Text>

        {txQ.isLoading ? (
          <View style={styles.state}>
            <ActivityIndicator color={COLORS.brand} />
          </View>
        ) : txQ.isError ? (
          <View style={styles.state}>
            <Text style={styles.errorText}>Couldn’t load transactions.</Text>
            <Pressable hitSlop={8} onPress={() => txQ.refetch()}>
              <Text style={styles.retry}>Retry</Text>
            </Pressable>
          </View>
        ) : transactions.length === 0 ? (
          <View style={styles.state}>
            <Text style={styles.emptyText}>No transactions yet.</Text>
          </View>
        ) : (
          <View style={styles.txList}>
            {transactions.map((tx) => (
              <TransactionRow key={tx._id} tx={tx} />
            ))}
          </View>
        )}
      </ScrollView>

      <SupportContactModal visible={supportIssue !== null} onClose={() => setSupportIssue(null)} issue={supportIssue ?? undefined} />
      <FundWalletModal
        visible={fundOpen}
        initialAmount={Number(topUpAmount)||undefined}
        pending={funding}
        onClose={() => setFundOpen(false)}
        onSubmit={startFunding}
        onDismiss={onFundingDismiss}
      />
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
  balanceCard: {
    backgroundColor: COLORS.brand,
    borderRadius: 16,
    padding: 20,
    gap: 6,
  },
  balanceLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.onBrand,
    opacity: 0.85,
  },
  balanceValue: {
    fontFamily: 'Geist_700Bold',
    fontSize: 34,
    letterSpacing: -0.5,
    color: COLORS.onBrand,
  },
  balanceLoading: {
    alignSelf: 'flex-start',
    marginVertical: 8,
  },
  balanceSkeleton: { width: 170, height: 40, borderRadius: 8, backgroundColor: '#ffffff40' },
  escrowSkeleton: { width: 125, height: 16, borderRadius: 4, backgroundColor: '#ffffff40', marginTop: 8 },
  balanceError: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    color: COLORS.onBrand,
    marginVertical: 4,
  },
  escrow: {
    fontFamily: 'Geist_500Medium',
    fontSize: 13,
    letterSpacing: -0.08,
    color: COLORS.onBrand,
    opacity: 0.85,
  },
  fundButton: {
    marginTop: 12,
    height: 44,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.9 },
  disabled: { opacity: 0.5 },
  fundLabel: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 16,
    letterSpacing: -0.32,
    color: COLORS.brand,
  },
  stellarLink: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  stellarLinkText: { fontFamily: 'Geist_600SemiBold', fontSize: 14, color: COLORS.onBrand, textDecorationLine: 'underline' },
  pendingCard: {
    backgroundColor: COLORS.pendingSurface,
    borderWidth: 1,
    borderColor: COLORS.pendingBorder,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  pendingTitle: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 17,
    color: COLORS.textPrimary,
  },
  pendingCopy: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
  },
  pendingActions: { gap: 8 },
  pendingPrimary: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingPrimaryLabel: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    color: COLORS.onBrand,
  },
  pendingSecondary: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingSecondaryLabel: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    color: COLORS.brand,
  },
  sectionTitle: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.45,
    color: COLORS.textPrimary,
  },
  txList: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    paddingHorizontal: 16,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.sunken,
  },
  txLeft: { flex: 1, gap: 2 },
  txDesc: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.textPrimary,
  },
  txDate: {
    fontFamily: 'Geist_400Regular',
    fontSize: 13,
    letterSpacing: -0.08,
    color: COLORS.textSecondary,
  },
  txAmount: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 16,
    letterSpacing: -0.32,
  },
  state: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.textSecondary,
  },
  errorText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.error,
  },
  retry: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.brand,
  },
});
