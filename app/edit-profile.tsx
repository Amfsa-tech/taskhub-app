import { writtenAddress } from '@/lib/task-address';
import { useMutation } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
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

import Camera from '@/assets/icons/camera.svg';
import { PrimaryButton } from '@/components/taskhub/primary-button';
import { ScreenHeader } from '@/components/taskhub/screen-header';
import { updateProfile, updateProfilePicture } from '@/lib/auth/auth-api';
import { useAuth } from '@/lib/auth/auth-context';
import type { UpdateProfilePayload } from '@/lib/auth/types';
import { pickImages, type PickedImage } from '@/lib/image-picker';
import { profileNameParts } from '@/lib/profile-name';
import { SupportContactButton } from '@/components/taskhub/support-contact';

const COLORS = {
  canvas: '#f9f9fb',
  surface: '#ffffff',
  border: '#e0e0ea',
  brand: '#6c3bff',
  brandStrong: '#4621c0',
  textPrimary: '#111122',
  textSecondary: '#5a5a70',
  placeholder: '#a0a0ba',
  avatarBg: '#4621c0',
  onBrand: '#ffffff',
};

const BIO_MAX = 500;

/** `Elliot Eniola` -> `EE`. Falls back to the first letter of the email. */
function initialsOf(name: string, email: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]);
  return (letters.join('') || email[0] || '?').toUpperCase();
}

export default function EditProfileScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, accountType, refreshProfile } = useAuth();

  // Seeded from the live profile — never from placeholder copy.
  const [email, setEmail] = useState(user?.emailAddress ?? '');
  const names = profileNameParts(user);
  const dateOfBirth = typeof user?.dateOfBirth === 'string' && Number.isFinite(Date.parse(user.dateOfBirth)) ? user.dateOfBirth.slice(0, 10) : '';
  const [firstName, setFirstName] = useState(names.firstName);
  const [lastName, setLastName] = useState(names.lastName);
  const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
  const dirty = useRef(new Set<string>());
  const edit = (field: string, setter: (value: string) => void) => (value: string) => { dirty.current.add(field); setter(value); };
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber ?? '');
  const [bio, setBio] = useState(typeof user?.bio === 'string' ? user.bio : '');
  const [address, setAddress] = useState(writtenAddress(user?.address));
  const [city, setCity] = useState(typeof user?.city === 'string' ? user.city : '');
  const [residentState, setResidentState] = useState(typeof user?.residentState === 'string' ? user.residentState : '');
  const [photo, setPhoto] = useState<PickedImage | null>(null);
  // Changing the email needs the current password (backend: 403 CURRENT_PASSWORD_REQUIRED/INCORRECT).
  const [currentPassword, setCurrentPassword] = useState('');
  const emailChanging = email.trim().toLowerCase() !== (user?.emailAddress?.trim().toLowerCase() ?? '');
  useEffect(() => {
    if (!user) return;
    const nextNames = profileNameParts(user);
    for (const [field, value, setter] of [
      ['firstName', nextNames.firstName, setFirstName], ['lastName', nextNames.lastName, setLastName],
      ['email', user.emailAddress || '', setEmail], ['phoneNumber', user.phoneNumber || '', setPhoneNumber],
      ['bio', user.bio || '', setBio], ['address', writtenAddress(user.address), setAddress],
      ['city', user.city || '', setCity], ['residentState', user.residentState || '', setResidentState],
    ] as [string, string, (value: string) => void][]) if (!dirty.current.has(field)) setter(value);
  }, [user]);

  const choosePhoto = async () => {
    // Square crop; `edit` also makes iOS deliver JPEG rather than HEIC.
    const picked = await pickImages(1, { edit: true, aspect: [1, 1] });
    if (picked.length > 0) setPhoto(picked[0]);
  };

  const save = useMutation({
    mutationFn: async () => {
      // The picture has its own multipart endpoint, so it goes first and
      // separately from the JSON field update.
      if (photo) {
        await updateProfilePicture(photo);
      }

      // Send only what actually changed — the backend applies the keys present.
      const payload: UpdateProfilePayload = {};
      const nextName = fullName.trim();
      const nextPhone = phoneNumber.trim();
      const nextBio = bio.trim();
      const nextAddress = address.trim();

      const nextEmail = email.trim().toLowerCase();
      if (nextEmail !== user?.emailAddress?.trim().toLowerCase()) {
        payload.emailAddress = nextEmail;
        payload.currentPassword = currentPassword;
      }
      if (accountType !== 'tasker' && nextName !== names.fullName) payload.fullName = nextName;
      if (nextPhone !== (user?.phoneNumber ?? '')) payload.phoneNumber = nextPhone;
      if (nextBio !== (typeof user?.bio === 'string' ? user.bio : '')) payload.bio = nextBio;
      if (nextAddress !== writtenAddress(user?.address)) {
        payload.address = nextAddress;
      }
      if (city.trim() !== (typeof user?.city === 'string' ? user.city : '')) payload.city = city.trim();
      if (residentState.trim() !== (typeof user?.residentState === 'string' ? user.residentState : '')) payload.residentState = residentState.trim();

      if (Object.keys(payload).length > 0) {
        return updateProfile(payload);
      }
    },
    onSuccess: async (result) => {
      setCurrentPassword('');
      if (result?.emailVerificationRequired && accountType) {
        router.replace({ pathname: '/otp', params: { email: result.emailAddress || email.trim().toLowerCase(), type: accountType } });
        return;
      }
      // Pull the canonical profile back so the Profile screen's name, avatar
      // and badges update immediately.
      await refreshProfile();
      router.back();
    },
    onError: (err: Error) => {
      const code = (err as { code?: string })?.code;
      if (code === 'CURRENT_PASSWORD_REQUIRED') {
        Alert.alert('Password needed', err.message || 'Enter your current password to change your email.');
        return;
      }
      if (code === 'CURRENT_PASSWORD_INCORRECT') {
        Alert.alert('Incorrect password', err.message || 'That password is incorrect. Please try again.');
        return;
      }
      const suggestion = (err as { body?: { suggestion?: string } })?.body?.suggestion;
      if (code === 'EMAIL_DOMAIN_TYPO') {
        Alert.alert('Check your email', suggestion ? `Did you mean ${suggestion}?` : (err.message || 'Please check your email address.'));
        return;
      }
      Alert.alert('Could not save', err.message);
    },
  });

  const onSave = () => {
    if (accountType !== 'tasker' && !firstName.trim()) {
      Alert.alert('Name required', 'Please enter your first name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      Alert.alert('Email required', 'Enter a valid email address.');
      return;
    }
    if (emailChanging && !currentPassword.trim()) {
      Alert.alert('Password needed', 'Enter your current password to change your email.');
      return;
    }
    if (address.trim() && !writtenAddress(address)) {
      Alert.alert('Written address needed', 'Enter an address instead of coordinates.');
      return;
    }
    if (bio.length > BIO_MAX) {
      Alert.alert('Bio too long', `Please keep your bio under ${BIO_MAX} characters.`);
      return;
    }
    save.mutate();
  };

  const pending = save.isPending;
  const avatarUri = photo?.uri || (user?.profilePicture ? String(user.profilePicture) : '');
  const initials = initialsOf(fullName || (user?.fullName ?? ''), user?.emailAddress ?? '');

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      <ScreenHeader
        title="Edit Profile"
        right={
          <Pressable hitSlop={8} onPress={onSave} disabled={pending}>
            <Text style={[styles.saveAction, pending && styles.saveActionDisabled]}>
              {pending ? 'Saving…' : 'Save'}
            </Text>
          </Pressable>
        }
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <KeyboardAwareScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {/* Avatar */}
          <View style={styles.avatarSection}>
            <Pressable style={styles.avatarWrap} onPress={choosePhoto} disabled={pending}>
              <View style={styles.avatarCircle}>
                {avatarUri ? (
                  <Image source={{ uri: avatarUri }} style={styles.avatar} contentFit="cover" />
                ) : (
                  <View style={styles.avatarFallback}>
                    <Text style={styles.avatarInitials}>{initials}</Text>
                  </View>
                )}
              </View>
              <View style={styles.cameraBadge}>
                <Camera width={18} height={18} />
              </View>
            </Pressable>
            <Text style={styles.changePhoto}>
              {photo ? 'New photo selected' : 'Tap to change photo'}
            </Text>
          </View>

          {/* Fields */}
          <View style={styles.fields}>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>First name</Text>
              <View style={styles.input}>
                <TextInput
                  style={styles.inputText}
                  accessibilityLabel="First name"
                  value={firstName}
                  onChangeText={edit('firstName', setFirstName)}
                  placeholder="Enter your first name"
                  placeholderTextColor={COLORS.placeholder}
                  autoCorrect={false}
                  editable={!pending && accountType !== 'tasker'}
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Last name</Text>
              <View style={styles.input}><TextInput accessibilityLabel="Last name" style={styles.inputText}
                value={lastName} onChangeText={edit('lastName', setLastName)} placeholder="Enter your last name"
                placeholderTextColor={COLORS.placeholder} autoCorrect={false} editable={!pending && accountType !== 'tasker'} /></View>
              {accountType === 'tasker' && <><Text style={{ color: COLORS.textSecondary, fontSize: 13, lineHeight: 19 }}>Your name and date of birth must match your government ID. Contact support to change them.</Text><SupportContactButton /></>}
            </View>

            {accountType === 'tasker' && <View style={styles.field}><Text style={styles.fieldLabel}>Date of birth</Text><View style={styles.input}><TextInput accessibilityLabel="Date of birth" style={styles.inputText} value={dateOfBirth} placeholder="Not provided" placeholderTextColor={COLORS.placeholder} editable={false} /></View></View>}

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Email address</Text>
              <View style={styles.input}>
                <TextInput
                  accessibilityLabel="Email address"
                  style={styles.inputText}
                  value={email}
                  onChangeText={edit('email', setEmail) }
                  placeholder="Enter your email address"
                  placeholderTextColor={COLORS.placeholder}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!pending}
                />
              </View>
            </View>

            {emailChanging && (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Current password</Text>
                <View style={styles.input}>
                  <TextInput
                    accessibilityLabel="Current password"
                    style={styles.inputText}
                    value={currentPassword}
                    onChangeText={setCurrentPassword}
                    placeholder="Enter your current password"
                    placeholderTextColor={COLORS.placeholder}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!pending}
                  />
                </View>
                <Text style={{ color: COLORS.textSecondary, fontSize: 13, lineHeight: 19 }}>For your security, confirm your password to change your email.</Text>
              </View>
            )}

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Phone number</Text>
              <View style={styles.input}>
                <TextInput
                  style={styles.inputText}
                  value={phoneNumber}
                  onChangeText={edit('phoneNumber', setPhoneNumber) }
                  placeholder="+234 800 000 0000"
                  placeholderTextColor={COLORS.placeholder}
                  keyboardType="phone-pad"
                  autoCorrect={false}
                  editable={!pending}
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Address</Text>
              <View style={styles.input}><TextInput style={styles.inputText} value={address} onChangeText={edit('address', setAddress) } placeholder="Street, area or landmark" placeholderTextColor={COLORS.placeholder} editable={!pending} /></View>
            </View>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>City</Text>
              <View style={styles.input}><TextInput style={styles.inputText} value={city} onChangeText={edit('city', setCity) } placeholder="Your city" placeholderTextColor={COLORS.placeholder} editable={!pending} /></View>
            </View>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>State</Text>
              <View style={styles.input}><TextInput style={styles.inputText} value={residentState} onChangeText={edit('residentState', setResidentState) } placeholder="Your state" placeholderTextColor={COLORS.placeholder} editable={!pending} /></View>
            </View>

            {/* Bio */}
            <View style={styles.field}>
              <View style={styles.bioLabelRow}>
                <Text style={styles.fieldLabel}>BIO</Text>
                <Text style={styles.bioCount}>
                  {bio.length}/{BIO_MAX}
                </Text>
              </View>
              <View style={[styles.input, styles.textArea]}>
                <TextInput
                  style={[styles.inputText, styles.textAreaInput]}
                  value={bio}
                  onChangeText={edit('bio', setBio) }
                  placeholder="Tell others a bit about yourself..."
                  placeholderTextColor={COLORS.placeholder}
                  maxLength={BIO_MAX}
                  multiline
                  textAlignVertical="top"
                  editable={!pending}
                />
              </View>
            </View>
          </View>
        </KeyboardAwareScrollView>

        {/* Footer */}
        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <PrimaryButton
            label={pending ? 'Saving…' : 'Save changes'}
            onPress={onSave}
            disabled={pending}
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.canvas },
  flex: { flex: 1 },
  saveAction: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.brandStrong,
  },
  saveActionDisabled: { opacity: 0.5 },
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 24,
    paddingBottom: 24,
  },
  // Avatar
  avatarSection: {
    alignItems: 'center',
    gap: 8,
  },
  avatarWrap: {
    width: 78,
    height: 78,
  },
  avatarCircle: {
    width: 78,
    height: 78,
    borderRadius: 999,
    backgroundColor: COLORS.avatarBg,
    overflow: 'hidden',
  },
  avatar: { width: '100%', height: '100%' },
  avatarFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 28,
    letterSpacing: -0.45,
    color: COLORS.onBrand,
  },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 28,
    height: 28,
    borderRadius: 999,
    backgroundColor: COLORS.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changePhoto: {
    fontFamily: 'Geist_400Regular',
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.24,
    color: COLORS.textSecondary,
  },
  // Fields
  fields: {
    marginTop: 32,
    gap: 16,
  },
  field: { gap: 4 },
  fieldLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    letterSpacing: -0.41,
    color: COLORS.textPrimary,
  },
  bioLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bioCount: {
    fontFamily: 'Geist_400Regular',
    fontSize: 13,
    letterSpacing: -0.08,
    color: COLORS.textSecondary,
  },
  input: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 16,
  },
  inputText: {
    flex: 1,
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.41,
    color: COLORS.textPrimary,
    padding: 0,
  },
  textArea: {
    height: 125,
    alignItems: 'stretch',
    paddingVertical: 12,
  },
  textAreaInput: {
    height: '100%',
  },
  // Footer
  footer: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
});
