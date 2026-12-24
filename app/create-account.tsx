import { CaptchaNotice } from "@/components/taskhub/captcha-notice";
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ArrowLeft } from '@/components/icons/arrow-left';
import { ArrowRight } from '@/components/icons/arrow-right';
import { CaretDown } from '@/components/icons/caret-down';
import { Check } from '@/components/icons/check';
import { Eye } from '@/components/icons/eye';
import { Headset } from '@/components/icons/headset';
import { setPendingEmailLogin } from '@/lib/auth/pending-email-login';
import { referralCodeValue, referralFieldError } from '@/lib/referral-code';
import { emailDomainTypoMessage } from '@/lib/email-errors';
import { latestSignupBirthDate, signupAgeError } from '@/lib/auth/age';
import { DateField } from '@/components/taskhub/date-field';
import { registerUser } from '@/lib/auth/auth-api';
import { useAuth } from '@/lib/auth/auth-context';
import { COUNTRIES, setSelectedCountry, useSelectedCountry } from '@/lib/onboarding/country';

const COLORS = {
  canvas: '#f9f9fb',
  surface: '#ffffff',
  border: '#e0e0ea',
  primary: '#6c3bff',
  textPrimary: '#111122',
  textSecondary: '#5a5a70',
  placeholder: '#a0a0ba',
  iconSecondary: '#78788c',
  onBrand: '#ffffff',
};

type FieldProps = {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  secureTextEntry?: boolean;
  keyboardType?: 'default' | 'email-address' | 'numbers-and-punctuation';
  autoCapitalize?: 'none' | 'words';
};

function Field({
  label,
  placeholder,
  value,
  onChangeText,
  secureTextEntry,
  keyboardType = 'default',
  autoCapitalize = 'none',
}: FieldProps) {
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = !!secureTextEntry;

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.inputWrap}>
        <TextInput
          style={[styles.input, isPassword && styles.inputWithToggle]}
          placeholder={placeholder}
          placeholderTextColor={COLORS.placeholder}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={isPassword && !showPassword}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
        />
        {isPassword ? (
          <Pressable
            style={styles.toggle}
            hitSlop={8}
            onPress={() => setShowPassword((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
            <Eye size={20} color={showPassword ? COLORS.primary : COLORS.iconSecondary} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export default function CreateAccountScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { type, ref, chooseRole } = useLocalSearchParams<{ type?: string; ref?: string; chooseRole?: string }>();
  const { accountType, createRoleAndSwitch, refreshProfile, isAuthenticated, user } = useAuth();
  // Tasker signup runs in two steps: this screen collects the account basics,
  // then /tasker-details gathers the rest of what `tasker-register` requires
  // (phone, DOB, states, address) — the endpoint 400s without all ten fields.
  const isTasker = type === 'tasker';
  const targetType = isTasker ? 'tasker' : 'user';
  const [isLinkedRoleCreation] = useState(() => isAuthenticated && accountType !== targetType);
  const [fullName, setFullName] = useState(() => user?.fullName || [user?.firstName, user?.lastName].filter(Boolean).join(' '));
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState(referralCodeValue(ref));
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [agreed, setAgreed] = useState(false);
  const country = useSelectedCountry();
  const countryInitialized = useRef(false);
  useEffect(() => {
    if (!isLinkedRoleCreation || countryInitialized.current || !user?.country) return;
    const inheritedCountry = COUNTRIES.find((value) => value === user.country);
    if (inheritedCountry) setSelectedCountry(inheritedCountry);
    countryInitialized.current = true;
  }, [isLinkedRoleCreation, user?.country]);
  const needsProfileRetry = isLinkedRoleCreation && accountType === targetType;
  const [error, setError] = useState<string | null>(null);
  const [referralError, setReferralError] = useState<string | null>(null);
  useEffect(() => {
    if (typeof ref === 'string') { setReferralCode(referralCodeValue(ref)); setReferralError(null); }
  }, [ref]);

  const registerMutation = useMutation<unknown, Error, void>({
    mutationFn: () => isLinkedRoleCreation
      ? accountType === targetType ? refreshProfile() : createRoleAndSwitch({ user_type: 'user', fullName: fullName.trim(), country })
      : registerUser({
        fullName: fullName.trim(),
        emailAddress: email.trim().toLowerCase(),
        password,
        referralCode: referralCodeValue(referralCode) || undefined,
        country,
        dateOfBirth: dateOfBirth.trim(),
      }),
    onSuccess: () => {
      if (isLinkedRoleCreation) {
        router.replace('/(main)/home');
        return;
      }
      const address = email.trim().toLowerCase();
      setPendingEmailLogin('user', { emailAddress: address, password }, true);
      router.push({ pathname: '/otp', params: { email: address, type: 'user' } });
    },
    onError: (err) => {
      const fieldError = referralFieldError(err);
      if (fieldError) {
        setReferralError(fieldError);
        return;
      }
      const typo = emailDomainTypoMessage(err);
      if (typo) {
        setError(typo);
        return;
      }
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    },
  });

  const submit = () => {
    setError(null);
    if (isLinkedRoleCreation && isTasker) {
      router.replace({ pathname: '/tasker-services', params: { creation: 'tasker' } });
      return;
    }
    if (isLinkedRoleCreation && accountType === targetType) { registerMutation.mutate(); return; }
    const nameMissing = isTasker ? !firstName.trim() || !lastName.trim() : !fullName.trim();
    if (nameMissing || (!isLinkedRoleCreation && (!email.trim() || !password))) {
      setError(isLinkedRoleCreation ? 'Please fill in your name.' : 'Please fill in your name, email, and password.');
      return;
    }
    if (!isLinkedRoleCreation && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (!isTasker && !isLinkedRoleCreation) {
      const ageError = signupAgeError(dateOfBirth);
      if (ageError) {
        setError(ageError);
        return;
      }
    }
    if (!agreed) {
      setError('Please agree to the Terms of Service to continue.');
      return;
    }
    if (isTasker) {
      // No API call yet — registration happens on the details step.
      router.push({
        pathname: '/tasker-details' as any,
        params: {
          firstName: firstName.trim(),
          middleName: middleName.trim() || undefined,
          lastName: lastName.trim(),
          email: email.trim().toLowerCase(),
          password,
          referralCode: referralCodeValue(referralCode) || undefined,
          country,
          linked: isLinkedRoleCreation ? 'true' : undefined,
        },
      });
      return;
    }
    registerMutation.mutate();
  };

  const isSubmitting = registerMutation.isPending;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <KeyboardAwareScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {/* Top bar */}
          <View style={styles.topBar}>
            <Pressable style={styles.tabButton} hitSlop={8} onPress={() => router.back()}>
              <ArrowLeft size={18} color={COLORS.textSecondary} />
              <Text style={styles.tabLabel}>Back</Text>
            </Pressable>
            <Pressable style={styles.tabButton} hitSlop={8} onPress={() => router.push('/help-support')}>
              <Headset size={18} color={COLORS.textSecondary} />
              <Text style={styles.tabLabel}>Support</Text>
            </Pressable>
          </View>

          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.title}>{isTasker ? 'Become a Tasker' : 'Create Account'}</Text>
            <Text style={styles.subtitle}>
              {isLinkedRoleCreation ? `Add this role to ${user?.emailAddress ?? 'your Taskhub identity'}` : isTasker ? 'Earn on NGTaskHub, step 1 of 2' : 'Join NGTaskHub today'}
            </Text>
          </View>

          {/* Fields */}
          <View style={styles.fields}>
            {isTasker ? (
              <>
                <Text style={styles.ninHint}>Enter your names exactly as on your NIN</Text>
                <Field
                  label="First name"
                  placeholder="e.g Bamidele"
                  value={firstName}
                  onChangeText={setFirstName}
                  autoCapitalize="words"
                />
                <Field
                  label="Middle name (optional)"
                  placeholder="e.g Johnson"
                  value={middleName}
                  onChangeText={setMiddleName}
                  autoCapitalize="words"
                />
                <Field
                  label="Last name / Surname"
                  placeholder="e.g Okoro"
                  value={lastName}
                  onChangeText={setLastName}
                  autoCapitalize="words"
                />
              </>
            ) : (
              <Field
                label="Full name"
                placeholder="e.g Elliot Eniola"
                value={fullName}
                onChangeText={setFullName}
                autoCapitalize="words"
              />
            )}
            {!isLinkedRoleCreation ? (
              <>
                <Field label="Email Address" placeholder="Enter your email address" value={email} onChangeText={setEmail} keyboardType="email-address" />
                {chooseRole === 'true' && (
                  <Pressable onPress={() => router.setParams({ type: isTasker ? 'user' : 'tasker' })}>
                    <Text style={{ color: COLORS.primary }}>{isTasker ? 'Sign up as a User instead' : 'Sign up as a Tasker instead'}</Text>
                  </Pressable>
                )}
                <Field label="Referral code (optional)" placeholder="Enter referral code" value={referralCode} onChangeText={(value) => { setReferralCode(value); setReferralError(null); }} />
                {referralError && <Text accessibilityRole="alert" style={styles.error}>{referralError}</Text>}
                <Field label="Password" placeholder="At least 8 characters" value={password} onChangeText={setPassword} secureTextEntry />
              </>
            ) : null}
            {!isTasker && !isLinkedRoleCreation ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Date of birth</Text>
                <DateField
                  value={dateOfBirth}
                  onChange={setDateOfBirth}
                  placeholder="Select your date of birth"
                  accessibilityLabel="Date of birth"
                  style={styles.input}
                  textColor={COLORS.textPrimary}
                  placeholderColor={COLORS.placeholder}
                  maximumDate={latestSignupBirthDate()}
                  defaultDate={latestSignupBirthDate()}
                />
              </View>
            ) : null}
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Country</Text>
              <Pressable
                style={styles.select}
                onPress={() => router.push('/country-selection')}
                accessibilityRole="button"
                accessibilityLabel={`Country: ${country}. Tap to change.`}>
                <Text style={styles.selectValue}>{country}</Text>
                <CaretDown size={18} color={COLORS.iconSecondary} />
              </Pressable>
            </View>
          </View>
        </KeyboardAwareScrollView>

        {/* Footer */}
        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.consent}>
            <Pressable
              hitSlop={8}
              onPress={() => setAgreed((prev) => !prev)}
              accessibilityRole="checkbox"
              accessibilityLabel="Agree to the legal terms"
              accessibilityState={{ checked: agreed }}>
              <View style={[styles.checkbox, agreed && styles.checkboxChecked]}>
                {agreed ? <Check size={14} color={COLORS.onBrand} /> : null}
              </View>
            </Pressable>
            <Text style={styles.consentText}>
              Yes, I understand and agree to the{' '}
              <Text style={styles.consentLink} onPress={() => void Linking.openURL('https://www.ngtaskhub.com/terms')}>Taskhub Terms of Service</Text> including the{' '}
              <Text style={styles.consentLink} onPress={() => void Linking.openURL('https://www.ngtaskhub.com/legal')}>User Agreement</Text> and{' '}
              <Text style={styles.consentLink} onPress={() => void Linking.openURL('https://www.ngtaskhub.com/privacy')}>Privacy Policy.</Text>
            </Text>
          </View>

          <CaptchaNotice />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable
            style={({ pressed }) => [
              styles.button,
              pressed && styles.buttonPressed,
              (isSubmitting || (!agreed && !needsProfileRetry)) && styles.buttonDisabled,
            ]}
            onPress={submit}
            disabled={isSubmitting || (!agreed && !needsProfileRetry)}>
            {isSubmitting ? (
              <ActivityIndicator color={COLORS.onBrand} />
            ) : (
              <>
                <Text style={styles.buttonLabel}>{needsProfileRetry ? 'Retry loading profile' : isTasker ? 'Continue' : isLinkedRoleCreation ? 'Create & switch' : 'Create Account'}</Text>
                <ArrowRight size={18} color={COLORS.onBrand} />
              </>
            )}
          </Pressable>

          {!isLinkedRoleCreation ? <Pressable
            hitSlop={8}
            onPress={() => router.replace({ pathname: '/login-form', params: { type, ref: referralCode.trim() } })}
            style={styles.loginRow}>
            <Text style={styles.loginMuted}>
              Already have an account? <Text style={styles.loginLink}>Login</Text>
            </Text>
          </Pressable> : null}
        </View>
      </KeyboardAvoidingView>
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
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 8,
  },
  tabLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.textSecondary,
  },
  header: {
    marginTop: 24,
    gap: 6,
  },
  title: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 24,
    lineHeight: 30.5,
    letterSpacing: -0.26,
    color: COLORS.textPrimary,
  },
  subtitle: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    lineHeight: 21.9,
    letterSpacing: -0.41,
    color: COLORS.textSecondary,
  },
  fields: {
    marginTop: 24,
    gap: 16,
  },
  ninHint: {
    fontFamily: 'Geist_500Medium',
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.textSecondary,
    marginBottom: -4,
  },
  field: {
    gap: 4,
  },
  fieldLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    letterSpacing: -0.41,
    color: COLORS.textPrimary,
  },
  inputWrap: {
    justifyContent: 'center',
  },
  input: {
    height: 48,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 16,
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    letterSpacing: -0.41,
    color: COLORS.textPrimary,
  },
  inputWithToggle: {
    paddingRight: 48,
  },
  toggle: {
    position: 'absolute',
    right: 0,
    height: 48,
    width: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  select: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 48,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 16,
  },
  selectValue: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    letterSpacing: -0.41,
    color: COLORS.textPrimary,
  },
  consent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 4,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: COLORS.placeholder,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxChecked: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  consentText: {
    flex: 1,
    fontFamily: 'Geist_400Regular',
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.24,
    color: COLORS.iconSecondary,
  },
  consentLink: {
    color: COLORS.primary,
    textDecorationLine: 'underline',
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 8,
  },
  button: {
    height: 48,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
  },
  buttonPressed: {
    opacity: 0.9,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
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
    color: '#dc2626',
    textAlign: 'center',
  },
  loginRow: {
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginMuted: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    letterSpacing: -0.41,
    color: COLORS.iconSecondary,
  },
  loginLink: {
    color: COLORS.primary,
  },
});
