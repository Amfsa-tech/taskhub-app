import type { ReactNode } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
export const deliveryStyles = StyleSheet.create({
  canvas: { flex: 1, backgroundColor: "#f9f9fb" },
  content: { padding: 16, gap: 20, flexGrow: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    minHeight: 56,
  },
  title: { fontFamily: "Geist_600SemiBold", fontSize: 20, color: "#111122" },
  heading: {
    fontFamily: "Geist_600SemiBold",
    fontSize: 17,
    lineHeight: 22,
    color: "#111122",
  },
  text: {
    fontFamily: "Geist_400Regular",
    fontSize: 15,
    lineHeight: 21,
    color: "#111122",
  },
  muted: {
    fontFamily: "Geist_400Regular",
    fontSize: 13,
    lineHeight: 18,
    color: "#5a5a70",
  },
  brand: { color: "#6c3bff", fontFamily: "Geist_500Medium", fontSize: 15 },
  card: { padding: 16, gap: 12, backgroundColor: "white", borderRadius: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  input: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderColor: "#e0e0ea",
    borderWidth: 1,
    borderRadius: 8,
    backgroundColor: "white",
    fontFamily: "Geist_400Regular",
    color: "#111122",
    fontSize: 15,
    letterSpacing: 0,
  },
  error: {
    color: "#b42318",
    fontFamily: "Geist_400Regular",
    fontSize: 13,
    lineHeight: 18,
  },
  button: {
    minHeight: 48,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: "#6c3bff",
    justifyContent: "center",
    alignItems: "center",
  },
  buttonText: { color: "white", fontSize: 17, fontFamily: "Geist_500Medium" },
  outline: { backgroundColor: "white", borderWidth: 1, borderColor: "#e0e0ea" },
  section: { gap: 16 },
});
export function DeliveryButton({
  children,
  onPress,
  disabled,
  outline = false,
}: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  outline?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      onPress={() => {
        Keyboard.dismiss();
        onPress();
      }}
      disabled={disabled}
      style={[
        deliveryStyles.button,
        outline && deliveryStyles.outline,
        disabled && { opacity: 0.5 },
      ]}
    >
      <Text
        style={[deliveryStyles.buttonText, outline && { color: "#6c3bff" }]}
      >
        {children}
      </Text>
    </Pressable>
  );
}
export function DeliveryField({
  label,
  error,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={deliveryStyles.text}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#a0a0ba"
        {...props}
        style={[
          deliveryStyles.input,
          props.multiline && {
            minHeight: 125,
            textAlignVertical: "top",
            textAlign: "left",
          },
          props.style,
        ]}
      />
      {error && (
        <Text accessibilityRole="alert" style={deliveryStyles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}
export function DeliveryShell({
  title,
  children,
  onBack,
}: {
  title: string;
  children: ReactNode;
  onBack?: () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={[deliveryStyles.canvas, { paddingTop: insets.top }]}
    >
      <View style={deliveryStyles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={
            onBack ||
            (() =>
              router.canGoBack() ? router.back() : router.replace("/tasks"))
          }
          style={{ minWidth: 44, minHeight: 44, justifyContent: "center" }}
        >
          <Text style={deliveryStyles.title}>←</Text>
        </Pressable>
        <Text accessibilityRole="header" style={deliveryStyles.title}>
          {title}
        </Text>
        <View style={{ width: 44 }} />
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          deliveryStyles.content,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
