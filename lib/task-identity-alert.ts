import { Alert } from 'react-native';
import { isIdentityRequiredError } from '@/lib/task-kyc';

export function showTaskActionError(title: string, error: unknown, verifyIdentity: () => void, fallback = 'Please try again.') {
  Alert.alert(title, error instanceof Error ? error.message : fallback,
    isIdentityRequiredError(error) ? [{ text: 'Not now', style: 'cancel' }, { text: 'Verify identity', onPress: verifyIdentity }] : undefined);
}
