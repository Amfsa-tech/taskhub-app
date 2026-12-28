import { profileNameParts } from '@/lib/profile-name';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isNameMismatch, isDuplicateIdentity, verificationRetryBlocked, verificationMessage } from '@/lib/verification-status';
import { SupportContactButton } from '@/components/taskhub/support-contact';
import { ScreenHeader } from '@/components/taskhub/screen-header';
import { createDiditKycSession, initiateNinKyc, reportKycFailure, getKycStatus, type KycStatusResponse, type NinKycSession } from '@/lib/api/kyc';
import { queryKeys, useKycStatus, useVerificationStatus } from '@/lib/api/queries';
import { prepareNativeKyc, type KycProvider } from '@/lib/native-kyc';
import { useAuth } from '@/lib/auth/auth-context';
import { useKycProviders } from '@/hooks/use-kyc-providers';
import { kycProviderEnabled } from '@/lib/kyc-providers';
import { ApiError } from '@/lib/api/client';
import { pollVerificationResult, VERIFICATION_CHECKING_MESSAGE, VERIFICATION_PROCESSING_MESSAGE } from '@/lib/verification-result';
import { ConfirmNinNamesModal } from '@/components/taskhub/confirm-nin-names-modal';

const COLORS = {
  canvas: '#f9f9fb',
  surface: '#ffffff',
  border: '#e2e2ec',
  textPrimary: '#111122',
  textSecondary: '#5a5a70',
  brand: '#6c3bff',
  success: '#12b76a',
  warning: '#b45309',
  error: '#dc2626',
  placeholder: '#a0a0ba',
};

/** Native capture submits identity; only the authenticated backend decides KYC. */
export default function NinVerificationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { accountType, user, refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const accountQ = useVerificationStatus();
  const recordQ = useKycStatus();
  const authExpired = [accountQ.error, recordQ.error].some(error=>error instanceof ApiError && error.status===401);
  useEffect(()=>{if(authExpired)router.replace('/login-form');},[authExpired,router]);
  const providers = useKycProviders(accountType === 'tasker');
  const qoreidEnabled = kycProviderEnabled(providers.data, 'qoreid');
  const diditEnabled = kycProviderEnabled(providers.data, 'didit');
  const refetchAccount = accountQ.refetch;
  const refetchRecord = recordQ.refetch;
  const mountedRef = useRef(false);
  const pollCleanupRef = useRef<(() => void) | null>(null);
  const capturePendingRef = useRef(false);
  const captureCleanupRef = useRef<(() => void) | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [resultPhase, setResultPhase] = useState<'idle' | 'checking' | 'processing'>('idle');
  const [nameModalVisible, setNameModalVisible] = useState(false);

  const record = recordQ.data?.data;
  const decision = record;
  const duplicate = isDuplicateIdentity(decision) || decision?.isFraudFlagged === true;
  const retryBlocked = verificationRetryBlocked(decision);
  // The provider record is authoritative; a stale account flag cannot override it.
  const mismatch = isNameMismatch(decision);
  const isVerified = !mismatch && !duplicate && record?.status === 'approved' && record.isVerified === true;
  const rejectionReasons = record?.rejectionReasons ?? [];
  const isRejected = record?.status === 'rejected';
  const isPending = !duplicate && record?.status === 'under_review';
  const namesEditable = record?.namesEditable === true;
  const profileNames = profileNameParts(user);
  const initialNames = { firstName: profileNames.firstName, middleName: (user?.middleName || '').trim(), lastName: profileNames.lastName };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      capturePendingRef.current = false;
      captureCleanupRef.current?.();
      pollCleanupRef.current?.();
    };
  }, []);

  const checkResult = useCallback(() => {
    if (!mountedRef.current) return;
    pollCleanupRef.current?.();
    setCaptureOpen(false);
    setResultPhase('checking');
    pollCleanupRef.current = pollVerificationResult({
      fetchStatus: async (signal) => (await getKycStatus(signal)).data,
      onStatus: (status) => {
        queryClient.setQueryData<KycStatusResponse>(queryKeys.kycStatus(), (old) => ({ ...old, success: true, data: status }));
      },
      onSettled: (status) => {
        if (!mountedRef.current) return;
        setResultPhase(status ? 'idle' : 'processing');
        if (status?.status === 'approved' && status.isVerified) void refreshProfile().catch(() => {});
      },
    });
  }, [queryClient, refreshProfile]);

  const refresh = () => {
    void providers.refetch();
    if (resultPhase !== 'idle') checkResult();
    else { void refetchRecord(); void refetchAccount(); }
  };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !capturePendingRef.current) {
        void refetchRecord();
        void refetchAccount();
      }
    });
    return () => subscription.remove();
  }, [checkResult, refetchAccount, refetchRecord]);

  const canStart = accountType === 'tasker' && !isVerified && !retryBlocked
    && Boolean(record) && resultPhase === 'idle' && !captureOpen && !recordQ.isError;

  const checkCanStart = async () => {
    const latest = await refetchRecord();
    if (latest.error) throw latest.error;
    if (!latest.data) throw new Error('Could not check verification status. Please try again.');
    if (verificationRetryBlocked(latest.data.data)) throw new Error(verificationMessage(latest.data.data));
  };

  const startMutation = useMutation({
    mutationFn: async (provider: KycProvider) => {
      if (capturePendingRef.current) return;
      capturePendingRef.current = true;
      setCaptureOpen(true);
      let capture: ReturnType<typeof prepareNativeKyc> | undefined;
      let reference: string | undefined;
      try {
        await providers.checkEnabled(provider);
        await checkCanStart();
        if (!mountedRef.current) return;
        capture = prepareNativeKyc(provider);
        captureCleanupRef.current = capture.dispose;
        const response = provider === 'qoreid' ? await initiateNinKyc() : await createDiditKycSession();
        if (provider === 'qoreid' && 'clientReference' in response.data) reference = response.data.clientReference;
        if (!mountedRef.current) return;
        // Prefer the server-resolved applicant (first/middle/last) so QoreID gets the names exactly;
        // fall back to the profile-derived parts for older backends.
        const serverApplicant = provider === 'qoreid' && 'applicant' in response.data ? (response.data as NinKycSession).applicant : undefined;
        const names = profileNameParts(user);
        const applicant = serverApplicant?.firstname && serverApplicant?.lastname
          ? { firstName: serverApplicant.firstname, middleName: serverApplicant.middlename, lastName: serverApplicant.lastname, email: user?.emailAddress, phoneNumber: user?.phoneNumber }
          : { firstName: names.firstName, middleName: (user?.middleName || '').trim() || undefined, lastName: names.lastName, email: user?.emailAddress, phoneNumber: user?.phoneNumber };
        const result = await capture.launch(response.data, applicant);
        if (!mountedRef.current) return;
        if (result === 'completed') checkResult();
        else {
          if (reference) await reportKycFailure(reference, 'Identity capture was cancelled.', 'SDK_CANCELLED').catch(() => {});
          void refetchRecord();
          void refetchAccount();
        }
      } catch (error) {
        if (reference && mountedRef.current) {
          const timeout = error instanceof Error && /timed out during preparation/.test(error.message);
          await reportKycFailure(reference, timeout ? 'Verification timed out during preparation' : 'The mobile SDK could not complete capture.', timeout ? 'SDK_TIMEOUT' : 'SDK_ERROR').catch(() => {});
        }
        throw error;
      } finally {
        capture?.dispose();
        captureCleanupRef.current = null;
        capturePendingRef.current = false;
        if (mountedRef.current) setCaptureOpen(false);
      }
    },
    onError: (error) => {
      if (!mountedRef.current) return;
      if (error instanceof ApiError && error.code === 'KYC_PROVIDER_DISABLED') void providers.refetch();
      // A QoreID session failure carries a code + retryable flag: retryable → try again,
      // otherwise it's unavailable and the tasker should share the code with support.
      if (error instanceof ApiError && typeof error.code === 'string' && /^qoreid_/.test(error.code)) {
        const retryable = (error.body as { retryable?: boolean } | undefined)?.retryable === true || error.code === 'qoreid_unavailable';
        Alert.alert(
          'Verification unavailable',
          retryable
            ? 'Identity verification is temporarily unavailable. Please wait a moment and try again.'
            : `Identity verification is currently unavailable. Please contact support and share this code: ${error.code}.`,
        );
        return;
      }
      Alert.alert('Could not start verification', error instanceof Error ? error.message : 'Please try again later.');
    },
  });

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <ScreenHeader title="Identity Verification" />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
        showsVerticalScrollIndicator={false}>
        {authExpired ? <ActivityIndicator color={COLORS.brand} /> : resultPhase !== 'idle' ? (
          <View style={styles.formContainer}>
            {resultPhase === 'checking' && <ActivityIndicator color={COLORS.brand} />}
            <Text accessibilityLiveRegion="polite" style={styles.instructions}>
              {resultPhase === 'checking' ? VERIFICATION_CHECKING_MESSAGE : VERIFICATION_PROCESSING_MESSAGE}
            </Text>
            {resultPhase === 'processing' && <Pressable style={styles.btnSecondary} onPress={refresh}><Text style={styles.btnSecondaryText}>Refresh status</Text></Pressable>}
          </View>
        ) : duplicate || (mismatch && retryBlocked) ? (
          <View style={styles.formContainer}>
            <Text accessibilityRole="alert" style={styles.errorText}>{verificationMessage(decision)}</Text>
            <SupportContactButton issue={{ action: 'verification', explanation: verificationMessage(decision) }} />
            <Pressable style={styles.btnSecondary} onPress={refresh}><Text style={styles.btnSecondaryText}>Refresh status</Text></Pressable>
          </View>
        ) : recordQ.isLoading ? (
          <View style={styles.successContainer}>
            <ActivityIndicator color={COLORS.brand} />
          </View>
        ) : recordQ.isError ? (
          <View style={styles.formContainer}>
            <Text style={styles.instructions}>Could not check your verification status. Please try again.</Text>
            <Pressable style={styles.btn} onPress={refresh}><Text style={styles.btnText}>Retry status check</Text></Pressable>
          </View>
        ) : isVerified ? (
          <View style={styles.successContainer}>
            <View style={styles.successIconBox}>
              <Ionicons name="checkmark-circle" size={80} color={COLORS.success} />
            </View>
            <Text style={styles.successTitle}>Identity Verified</Text>
            <Text style={styles.successDescription}>
              Your identity has been verified{record?.maskedNin ? ` (NIN ${record.maskedNin})` : ''}.
              Your profile badge is active.
            </Text>
            <Pressable
              style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
              onPress={() => router.replace('/settings')}>
              <Text style={styles.btnText}>Back to Settings</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.formContainer}>
            <View style={styles.card}>
              <Text style={styles.inputLabel}>CURRENT STATUS</Text>
              <Text
                style={[
                  styles.statusValue,
                  isRejected && { color: COLORS.error },
                  isPending && { color: COLORS.warning },
                ]}>
                {isRejected ? 'Rejected' : isPending ? 'Your verification is under review' : record?.status === 'in_progress' || record?.status === 'pending' ? 'Pending' : 'Not verified'}
              </Text>

              {isRejected && <Text accessibilityRole="alert" style={styles.errorText}>{verificationMessage(decision)}</Text>}
              {isRejected && rejectionReasons.length > 0 ? (
                <View style={styles.reasonList}>
                  {rejectionReasons.map((reason) => (
                    <Text key={reason} style={styles.reasonText}>
                      • {reason}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>

            <Text style={styles.instructions}>
              {captureOpen ? 'Opening identity verification…' : isPending
                ? 'Your documents are being reviewed. This usually takes a few minutes, check back shortly.'
                : 'Choose an available verification option below.'}
            </Text>

            {isRejected && <SupportContactButton issue={{ action: 'verification', explanation: verificationMessage(decision) }} />}
            {canStart && providers.isPending && <Text accessibilityRole="text" style={styles.instructions}>Loading verification options…</Text>}
            {canStart && providers.isError && (
              <View style={{ gap: 8 }}>
                <Text accessibilityRole="alert" style={styles.errorText}>Could not load verification options. Please try again.</Text>
                <Pressable accessibilityRole="button" style={styles.btnSecondary} onPress={() => void providers.refetch()}>
                  <Text style={styles.btnSecondaryText}>Retry verification options</Text>
                </Pressable>
              </View>
            )}
            {canStart && providers.data && !qoreidEnabled && !diditEnabled && (
              <Text style={styles.instructions}>Identity verification is temporarily unavailable. Please check back later.</Text>
            )}
            {canStart && qoreidEnabled && (
              <Pressable accessibilityRole="button" style={styles.btn}
                disabled={startMutation.isPending || captureOpen} onPress={() => setNameModalVisible(true)}>
                <Text style={styles.btnText}>
                  {startMutation.isPending ? 'Opening verification…' : isRejected ? 'Retry with QoreID' : 'NIN Verification (QoreID)'}
                </Text>
              </Pressable>
            )}

            {canStart && diditEnabled ? (
              <Pressable
                style={({ pressed }) => [
                  styles.btnSecondary,
                  startMutation.isPending && styles.btnDisabled,
                  pressed && styles.btnPressed,
                ]}
                disabled={startMutation.isPending || captureOpen}
                onPress={() => startMutation.mutate('didit')}>
                {startMutation.isPending ? (
                  <ActivityIndicator color={COLORS.brand} size="small" />
                ) : (
                  <Text style={styles.btnSecondaryText}>
                    {isRejected ? 'Retry with Didit' : 'Document Upload (Didit)'}
                  </Text>
                )}
              </Pressable>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.btnSecondary,
                (accountQ.isRefetching || recordQ.isRefetching) && styles.btnDisabled,
                pressed && styles.btnPressed,
              ]}
              disabled={accountQ.isRefetching || recordQ.isRefetching}
              onPress={refresh}>
              {accountQ.isRefetching || recordQ.isRefetching ? (
                <ActivityIndicator color={COLORS.brand} size="small" />
              ) : (
                <Text style={styles.btnSecondaryText}>Refresh status</Text>
              )}
            </Pressable>
          </View>
        )}
      </ScrollView>

      <ConfirmNinNamesModal
        visible={nameModalVisible}
        namesEditable={namesEditable}
        initial={initialNames}
        onClose={() => setNameModalVisible(false)}
        onConfirmed={() => {
          setNameModalVisible(false);
          startMutation.mutate('qoreid');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 24,
  },
  formContainer: {
    gap: 24,
  },
  instructions: {
    fontFamily: 'Geist_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textSecondary,
    paddingHorizontal: 4,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  inputLabel: {
    fontFamily: 'Geist_700Bold',
    fontSize: 11,
    letterSpacing: 0.8,
    color: COLORS.textSecondary,
  },
  input: {
    fontFamily: 'Geist_500Medium',
    fontSize: 16,
    color: COLORS.textPrimary,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: COLORS.canvas,
  },
  inputError: {
    borderColor: '#ef4444',
  },
  statusValue: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 20,
    color: COLORS.textPrimary,
    marginTop: 4,
  },
  reasonList: {
    marginTop: 10,
    gap: 4,
  },
  reasonText: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
  },
  errorText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 13,
    color: '#ef4444',
  },
  btn: {
    backgroundColor: COLORS.brand,
    borderRadius: 12,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPressed: {
    opacity: 0.9,
  },
  btnSecondary: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.brand,
    borderRadius: 12,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondaryText: {
    fontFamily: 'Geist_700Bold',
    fontSize: 16,
    color: COLORS.brand,
  },
  btnDisabled: {
    backgroundColor: '#cbcbda',
  },
  btnText: {
    fontFamily: 'Geist_700Bold',
    fontSize: 16,
    color: '#ffffff',
  },
  successContainer: {
    alignItems: 'center',
    paddingTop: 40,
    gap: 16,
  },
  successIconBox: {
    marginBottom: 8,
  },
  successTitle: {
    fontFamily: 'Geist_700Bold',
    fontSize: 24,
    color: COLORS.textPrimary,
  },
  successDescription: {
    fontFamily: 'Geist_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textSecondary,
    textAlign: 'center',
    paddingHorizontal: 20,
    marginBottom: 20,
  },
});
