import { Ionicons } from '@expo/vector-icons';
import { useRef } from 'react';
import { Platform, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const COLORS = {
  surface: '#ffffff',
  brand: '#6c3bff',
  textPrimary: '#111122',
  textSecondary: '#5a5a70',
  backdrop: 'rgba(17, 17, 34, 0.4)',
  danger: '#b01515',
};

interface Props {
  visible: boolean;
  onClose: () => void;
  onEdit?: () => void;
  onCancel?: () => void;
  /** Shown only when provided — the backend refuses to delete in-progress or completed tasks. */
  onDelete?: () => void;
  onReport?: () => void;
}

export function TaskActionsModal({
  visible,
  onClose,
  onEdit,
  onCancel,
  onDelete,
  onReport,
}: Props) {
  const insets = useSafeAreaInsets();
  const pendingAction = useRef<(() => void) | null>(null);
  const openAction = (action: () => void) => {
    // On iOS, wait for this native modal to finish dismissing before opening another.
    if (Platform.OS === 'ios') pendingAction.current = action;
    onClose();
    if (Platform.OS !== 'ios') action();
  };
  const dismissed = () => {
    const action = pendingAction.current;
    pendingAction.current = null;
    action?.();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onDismiss={dismissed}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { marginBottom: insets.bottom + 16 }]} onPress={() => {}}>
          <View style={styles.header}>
            <Text style={styles.title}>Task Actions</Text>
          </View>

          <View style={styles.body}>
            {/* Edit Task */}
            {onEdit ? <Pressable
              style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
              onPress={() => {
                openAction(onEdit);
              }}>
              <Ionicons name="pencil-outline" size={22} color={COLORS.textSecondary} />
              <Text style={styles.actionText}>Edit Task</Text>
            </Pressable> : null}

            {/* Cancel Task */}
            {onCancel ? <Pressable
              style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
              onPress={() => {
                openAction(onCancel);
              }}>
              <Ionicons name="close-circle-outline" size={22} color={COLORS.danger} />
              <Text style={styles.actionTextDanger}>Cancel task</Text>
            </Pressable> : null}

            {/* Delete Task */}
            {onDelete ? (
              <Pressable
                style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
                onPress={() => {
                  openAction(onDelete);
                }}>
                <Ionicons name="trash-outline" size={22} color={COLORS.danger} />
                <Text style={styles.actionTextDanger}>Delete task</Text>
              </Pressable>
            ) : null}

            {/* Report Issue */}
            <Pressable
              style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
              onPress={() => {
                if (onReport) openAction(onReport);
              }}>
              <Ionicons name="warning-outline" size={22} color={COLORS.danger} />
              <Text style={styles.actionTextDanger}>Report Issue</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.backdrop,
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 24,
    gap: 20,
  },
  header: {
    marginBottom: 4,
  },
  title: {
    fontFamily: 'Geist_700Bold',
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.26,
    color: COLORS.textPrimary,
  },
  body: {
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  actionText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    letterSpacing: -0.41,
    color: COLORS.textPrimary,
  },
  actionTextDanger: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    letterSpacing: -0.41,
    color: COLORS.danger,
  },
  pressed: {
    opacity: 0.7,
  },
});
