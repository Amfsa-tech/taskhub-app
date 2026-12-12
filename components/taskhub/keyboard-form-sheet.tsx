import type { ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Keep a sheet's focused field and actions reachable on small phones. */
export function KeyboardFormSheet({ visible, onClose, children, contentContainerStyle }: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Pressable accessibilityLabel="Close form" style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={[styles.sheet, { marginTop: insets.top + 12 }]}>
        <View style={styles.toolbar}>
          <Pressable onPress={Keyboard.dismiss} accessibilityRole="button" accessibilityLabel="Hide keyboard" hitSlop={8}><Text style={styles.action}>Hide keyboard</Text></Pressable>
          <Pressable onPress={onClose} accessibilityRole="button" hitSlop={8}><Text style={styles.action}>Close</Text></Pressable>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, contentContainerStyle, { paddingBottom: insets.bottom + 20 }]}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator>
          {children}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

export const workNoteStyle = {
  minHeight: 120, padding: 14, borderWidth: 1, borderColor: '#e0e0ea', borderRadius: 12,
  fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 23, letterSpacing: 0,
  textAlign: 'left' as const, textAlignVertical: 'top' as const, color: '#111122', backgroundColor: '#ffffff',
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(17,17,34,0.4)' },
  sheet: { maxHeight: '95%', flexShrink: 1, backgroundColor: '#ffffff', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#e0e0ea' },
  action: { color: '#6c3bff', fontFamily: 'Geist_500Medium', fontSize: 14 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { padding: 20, gap: 16 },
});
