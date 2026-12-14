import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { updateNinNames } from '@/lib/api/kyc';
import { ninNamesError } from '@/lib/nin-names';

const COLORS = {
  surface: '#ffffff',
  canvas: '#f9f9fb',
  border: '#e2e2ec',
  textPrimary: '#111122',
  textSecondary: '#5a5a70',
  brand: '#6c3bff',
  error: '#ef4444',
  placeholder: '#a0a0ba',
};

interface Props {
  visible: boolean;
  namesEditable: boolean;
  initial: { firstName: string; middleName: string; lastName: string };
  onClose: () => void;
  /** Fires after names are confirmed (and saved when editable) so the caller can start QoreID. */
  onConfirmed: () => void;
}

/** "Confirm your names exactly as on your NIN" step shown before QoreID opens. */
export function ConfirmNinNamesModal({ visible, namesEditable, initial, onClose, onConfirmed }: Props) {
  const [firstName, setFirstName] = useState(initial.firstName);
  const [middleName, setMiddleName] = useState(initial.middleName);
  const [lastName, setLastName] = useState(initial.lastName);
  const [fieldErrors, setFieldErrors] = useState<{ firstName?: string; middleName?: string; lastName?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Re-sync when the sheet is opened with fresh profile values.
  useEffect(() => {
    if (visible) {
      setFirstName(initial.firstName);
      setMiddleName(initial.middleName);
      setLastName(initial.lastName);
      setFieldErrors({});
      setFormError(null);
      setSaving(false);
    }
  }, [visible, initial.firstName, initial.middleName, initial.lastName]);

  const confirm = async () => {
    setFieldErrors({});
    setFormError(null);
    if (!firstName.trim() || !lastName.trim()) {
      setFieldErrors({
        firstName: firstName.trim() ? undefined : 'First name is required.',
        lastName: lastName.trim() ? undefined : 'Last name is required.',
      });
      return;
    }
    if (namesEditable) {
      setSaving(true);
      try {
        await updateNinNames({ firstName: firstName.trim(), middleName: middleName.trim() || undefined, lastName: lastName.trim() });
      } catch (error) {
        const named = ninNamesError(error);
        if (named?.field) setFieldErrors({ [named.field]: named.message });
        else if (named) setFormError(named.message);
        else setFormError(error instanceof Error ? error.message : 'Could not save your names. Please try again.');
        setSaving(false);
        return;
      }
      setSaving(false);
    }
    onConfirmed();
  };

  const renderField = (
    label: string,
    value: string,
    setValue: (v: string) => void,
    key: 'firstName' | 'middleName' | 'lastName',
  ) => (
    <View style={styles.fieldGroup}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, !namesEditable && styles.inputReadonly, fieldErrors[key] && styles.inputError]}
        value={value}
        onChangeText={setValue}
        editable={namesEditable && !saving}
        placeholder={label}
        placeholderTextColor={COLORS.placeholder}
        autoCapitalize="words"
      />
      {fieldErrors[key] ? <Text style={styles.errorText}>{fieldErrors[key]}</Text> : null}
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false}>
            <Text style={styles.title}>Confirm your names</Text>
            <Text style={styles.subtitle}>
              {namesEditable
                ? 'Enter your names exactly as on your NIN. If they don’t match, verification will fail.'
                : 'These are the names on file for your NIN. They can’t be changed once verification has started.'}
            </Text>

            {renderField('First name', firstName, setFirstName, 'firstName')}
            {renderField('Middle name (optional)', middleName, setMiddleName, 'middleName')}
            {renderField('Last name / Surname', lastName, setLastName, 'lastName')}

            {formError ? <Text style={[styles.errorText, { marginTop: 4 }]}>{formError}</Text> : null}

            <Pressable style={[styles.btn, saving && styles.btnDisabled]} disabled={saving} onPress={() => void confirm()}>
              {saving ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.btnText}>Continue to verification</Text>}
            </Pressable>
            <Pressable style={styles.btnGhost} disabled={saving} onPress={onClose}>
              <Text style={styles.btnGhostText}>Cancel</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '90%' },
  sheetContent: { padding: 20, gap: 14 },
  title: { fontFamily: 'Geist_700Bold', fontSize: 20, color: COLORS.textPrimary },
  subtitle: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20, color: COLORS.textSecondary },
  fieldGroup: { gap: 6 },
  label: { fontFamily: 'Geist_600SemiBold', fontSize: 13, color: COLORS.textSecondary },
  input: {
    fontFamily: 'Geist_500Medium', fontSize: 16, color: COLORS.textPrimary,
    borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: COLORS.canvas,
  },
  inputReadonly: { color: COLORS.textSecondary, backgroundColor: '#f1f1f6' },
  inputError: { borderColor: COLORS.error },
  errorText: { fontFamily: 'Geist_500Medium', fontSize: 13, color: COLORS.error },
  btn: { backgroundColor: COLORS.brand, borderRadius: 12, height: 52, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  btnDisabled: { backgroundColor: '#cbcbda' },
  btnText: { fontFamily: 'Geist_700Bold', fontSize: 16, color: '#ffffff' },
  btnGhost: { height: 48, alignItems: 'center', justifyContent: 'center' },
  btnGhostText: { fontFamily: 'Geist_700Bold', fontSize: 15, color: COLORS.textSecondary },
});
