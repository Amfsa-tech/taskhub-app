import { Text, View } from "react-native";
import type { DeliveryPlace } from "@/lib/logistics";
export function DeliveryMap(_props: {
  location?: Partial<DeliveryPlace> | null;
  onSelect?: (latitude: number, longitude: number) => void;
}) {
  return (
    <View
      style={{
        minHeight: 242,
        padding: 24,
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <Text>Live location unavailable</Text>
    </View>
  );
}
