import { useEffect, useRef } from "react";
import { Text, View, Platform } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import Constants from "expo-constants";
import { validCoordinates, type DeliveryPlace } from "@/lib/logistics";
export function DeliveryMap({
  location,
  onSelect,
}: {
  location?: Partial<DeliveryPlace> | null;
  onSelect?: (latitude: number, longitude: number) => void;
}) {
  const map = useRef<MapView>(null);
  const latitude = location?.latitude,
    longitude = location?.longitude;
  useEffect(() => {
    const point = { latitude, longitude };
    if (onSelect && validCoordinates(point))
      map.current?.animateToRegion({
        latitude: point.latitude,
        longitude: point.longitude,
        latitudeDelta: 0.015,
        longitudeDelta: 0.015,
      });
  }, [latitude, longitude, onSelect]);
  const configured =
    Constants.expoConfig?.extra?.googleMaps?.[
      Platform.OS === "ios" ? "ios" : "android"
    ] === true;
  if (!configured || !validCoordinates(location))
    return (
      <View
        style={{
          minHeight: 242,
          borderRadius: 16,
          backgroundColor: "#f2f2f7",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
      >
        <Text
          style={{
            color: "#5a5a70",
            fontFamily: "Geist_400Regular",
            fontSize: 13,
          }}
        >
          {onSelect
            ? "Enter an address to choose a location."
            : "Live location unavailable"}
        </Text>
      </View>
    );
  const point = { latitude: location.latitude, longitude: location.longitude };
  return (
    <View style={{ height: 242, borderRadius: 16, overflow: "hidden" }}>
      <MapView
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        ref={map}
        {...(onSelect
          ? {
              initialRegion: {
                ...point,
                latitudeDelta: 0.015,
                longitudeDelta: 0.015,
              },
            }
          : {
              region: { ...point, latitudeDelta: 0.015, longitudeDelta: 0.015 },
            })}
        onPress={
          onSelect
            ? (event) =>
                onSelect(
                  event.nativeEvent.coordinate.latitude,
                  event.nativeEvent.coordinate.longitude,
                )
            : undefined
        }
      >
        <Marker coordinate={point} pinColor="#6c3bff" />
      </MapView>
    </View>
  );
}
