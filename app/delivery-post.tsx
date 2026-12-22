import PickupPin from "@/assets/icons/logistics/pickup.svg";
import DropoffPin from "@/assets/icons/logistics/dropoff.svg";
import LocationCaret from "@/assets/icons/logistics/caret-down.svg";
import { useState, useRef } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  Text,
  View,
  Platform,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import {
  ADDRESS_GUIDANCE,
  LOCATION_GUIDANCE,
  AddressLookupError,
  locationFailureMessage,
} from "@/lib/delivery-location";
import {
  logisticsApi,
  validateDelivery,
  deliveryFormError,
  type DeliveryInput,
  type DeliveryPlace,
} from "@/lib/api/logistics";
import { useAuth } from "@/lib/auth/auth-context";
import {
  DeliveryShell,
  DeliveryButton,
  DeliveryField,
  deliveryStyles as s,
} from "@/components/logistics/ui";
import { DeliveryMap } from "@/components/logistics/delivery-map";
import { KeyboardFormSheet } from "@/components/taskhub/keyboard-form-sheet";

export default function DeliveryPost() {
  const router = useRouter();
  const { accountType } = useAuth();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState<DeliveryInput>({
    packageItem: "",
    description: "",
    pickup: { address: "" },
    dropoff: { address: "" },
    price: 0,
    vehicleType: "bike",
    senderPhone: "",
    recipientName: "",
    recipientPhone: "",
  });
  const [editing, setEditing] = useState<"pickup" | "dropoff" | null>(null);
  const [place, setPlace] = useState<DeliveryPlace>({ address: "" });
  const [finding, setFinding] = useState(false);
  const [locationError, setLocationError] = useState("");
  const config = useQuery({
    queryKey: ["logistics-config"],
    queryFn: ({ signal }) => logisticsApi.config(signal),
    staleTime: 60_000,
    retry: false,
  });
  const update = (key: keyof DeliveryInput, value: unknown) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors({});
  };
  async function reverse(latitude: number, longitude: number) {
    const results = await Location.reverseGeocodeAsync({ latitude, longitude });
    const result = results[0];
    if (!result)
      throw new AddressLookupError(
        "Could not find this address. Please type the full address.",
      );
    const address = [
      result.name,
      result.street,
      result.district,
      result.city,
      result.region,
      result.country,
    ]
      .filter((value, index, all) => value && all.indexOf(value) === index)
      .join(", ");
    setPlace({
      address,
      latitude,
      longitude,
      ...(result.city ? { city: result.city } : {}),
      ...(result.region ? { state: result.region } : {}),
    });
  }
  async function locate(current: boolean) {
    setFinding(true);
    setLocationError("");
    try {
      if (current || Platform.OS === "android") {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted)
          throw new AddressLookupError(
            "Allow location access for TaskHub in your device settings, or type the address manually.",
          );
      }
      if (current) {
        if (!(await Location.hasServicesEnabledAsync()))
          throw new AddressLookupError(
            "Turn on your device's location services and try again, or type the address manually.",
          );
        const { coords } = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        await reverse(coords.latitude, coords.longitude);
      } else {
        if (place.address.trim().length < 5)
          throw new AddressLookupError("Enter the full address first.");
        const results = await Location.geocodeAsync(place.address);
        if (!results[0])
          throw new AddressLookupError(
            "Address not found. You can save the typed address instead.",
          );
        await reverse(results[0].latitude, results[0].longitude);
      }
    } catch (error) {
      setLocationError(locationFailureMessage(error, true));
    } finally {
      setFinding(false);
    }
  }
  async function next() {
    if (!config.data || working.current) return;
    const checks = validateDelivery(form, config.data);
    if (step === 0) delete checks.price;
    if (Object.keys(checks).length) return setErrors(checks);
    if (step < 2) return setStep(step + 1);
    working.current = true;
    setBusy(true);
    try {
      const result = await logisticsApi.create(form);
      router.replace({
        pathname: "/delivery-details",
        params: { id: result.id },
      });
    } catch (error) {
      const failure = deliveryFormError(error);
      setErrors({ [failure.field]: failure.message });
      if (failure.field === "price") setStep(1);
      else if (failure.field !== "form") setStep(0);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return (
    <DeliveryShell
      title={
        step === 0
          ? "Parcel Delivery"
          : step === 1
            ? "Details"
            : "Review delivery"
      }
      onBack={() => (step ? setStep(step - 1) : router.back())}
    >
      {accountType !== "user" ? (
        <Text style={s.muted}>Switch to user mode to post a delivery.</Text>
      ) : config.isPending ? (
        <ActivityIndicator color="#6c3bff" />
      ) : config.data?.available !== true ? (
        <Text style={s.muted}>Parcel delivery is currently unavailable.</Text>
      ) : (
        <>
          {step === 0 ? (
            <>
              <View
                style={[s.card, { paddingTop: 12, paddingBottom: 24, gap: 18 }]}
              >
                {(["pickup", "dropoff"] as const).map((key, index) => (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    onPress={() => {
                      setEditing(key);
                      setPlace(form[key]);
                      setLocationError("");
                    }}
                    style={{
                      gap: 8,
                      ...(index
                        ? {
                            paddingTop: 19,
                            borderTopWidth: 1,
                            borderColor: "#eaeaf0",
                          }
                        : {}),
                    }}
                  >
                    <Text style={s.muted}>
                      {key === "pickup" ? "PICKUP LOCATION" : "DROP OFF"}
                    </Text>
                    <View style={[s.row, { gap: 8 }]}>
                      {key === "pickup" ? (
                        <PickupPin width={18} height={18} />
                      ) : (
                        <DropoffPin width={18} height={18} />
                      )}
                      <Text
                        numberOfLines={2}
                        style={[s.text, { flex: 1, lineHeight: 20 }]}
                      >
                        {form[key].address ||
                          (key === "pickup"
                            ? "Choose pickup location"
                            : "Choose delivery location")}
                      </Text>
                      <LocationCaret width={18} height={18} />
                    </View>
                    {(errors[`${key}.address`] || errors[key]) && (
                      <Text style={s.error}>
                        {errors[`${key}.address`] || errors[key]}
                      </Text>
                    )}
                  </Pressable>
                ))}
              </View>
              <View style={s.section}>
                <Text style={s.heading}>Choose delivery vehicle</Text>
                <View style={s.row}>
                  {(["bike", "car"] as const).map((vehicle) => (
                    <Pressable
                      key={vehicle}
                      accessibilityRole="radio"
                      accessibilityState={{
                        checked: form.vehicleType === vehicle,
                      }}
                      onPress={() => update("vehicleType", vehicle)}
                      style={{
                        flex: 1,
                        minHeight: 127,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor:
                          form.vehicleType === vehicle ? "#6c3bff" : "#e0e0ea",
                        backgroundColor:
                          form.vehicleType === vehicle ? "#f3eeff" : "#f9f9fb",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: 16,
                        gap: 8,
                      }}
                    >
                      <Image
                        source={
                          vehicle === "bike"
                            ? require("@/assets/images/logistics/bike.png")
                            : require("@/assets/images/logistics/car.png")
                        }
                        resizeMode="contain"
                        style={{ height: 44, width: 84 }}
                      />
                      <Text style={s.text}>
                        {vehicle === "bike" ? "Bike" : "Car"}
                      </Text>
                      <Text style={[s.muted, { textAlign: "center" }]}>
                        {vehicle === "bike"
                          ? "Quick · small parcels"
                          : "Larger parcels"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <View style={s.section}>
                <Text style={s.heading}>Parcel Details</Text>
                <DeliveryField
                  label="Package or item"
                  placeholder="What are you sending?"
                  value={form.packageItem}
                  maxLength={100}
                  error={errors.packageItem}
                  onChangeText={(value) => update("packageItem", value)}
                />
                {(
                  [
                    [
                      "senderPhone",
                      "Sender number (required)",
                      "Enter sender phone number",
                    ],
                    [
                      "recipientName",
                      "Receiver name (optional)",
                      "Enter receiver name",
                    ],
                    [
                      "recipientPhone",
                      "Receiver number (required)",
                      "Enter receiver phone number",
                    ],
                  ] as const
                ).map(([key, label, placeholder]) => (
                  <DeliveryField
                    key={key}
                    label={label}
                    placeholder={placeholder}
                    value={form[key] || ""}
                    keyboardType={
                      key.endsWith("Phone") ? "phone-pad" : "default"
                    }
                    error={errors[key]}
                    onChangeText={(value) => update(key, value)}
                  />
                ))}
                <DeliveryField
                  label="Describe the package"
                  placeholder="Describe the package"
                  multiline
                  maxLength={1000}
                  value={form.description}
                  error={errors.description}
                  onChangeText={(value) => update("description", value)}
                />
              </View>
            </>
          ) : step === 1 ? (
            <View style={s.section}>
              <Text style={s.heading}>Your delivery offer</Text>
              <View style={[s.card, { paddingVertical: 24, gap: 24 }]}>
                <Text
                  style={{
                    fontFamily: "Geist_700Bold",
                    fontSize: 28,
                    textAlign: "center",
                    color: "#111122",
                  }}
                >
                  {form.price
                    ? `₦${form.price.toLocaleString()}`
                    : "Enter your offer"}
                </Text>
                <Text style={[s.muted, { textAlign: "center" }]}>
                  Negotiable in TaskHub chat
                </Text>
                <View style={s.row}>
                  <DeliveryButton
                    outline
                    onPress={() =>
                      update(
                        "price",
                        Math.max(config.data!.minFee, form.price - 100),
                      )
                    }
                  >
                    −
                  </DeliveryButton>
                  <View style={{ flex: 1 }}>
                    <DeliveryField
                      label="Delivery fee (₦)"
                      keyboardType="number-pad"
                      value={form.price ? String(form.price) : ""}
                      onChangeText={(value) => update("price", Number(value))}
                      error={errors.price}
                      style={{
                        textAlign: "center",
                        fontFamily: "Geist_600SemiBold",
                        fontSize: 20,
                      }}
                    />
                  </View>
                  <DeliveryButton
                    onPress={() =>
                      update(
                        "price",
                        Math.min(
                          config.data!.maxFee,
                          Math.max(config.data!.minFee, form.price + 100),
                        ),
                      )
                    }
                  >
                    +
                  </DeliveryButton>
                </View>
              </View>
            </View>
          ) : (
            <View style={s.card}>
              <Text style={s.heading}>{form.packageItem}</Text>
              <Text style={s.text}>{form.description}</Text>
              <Text style={s.text}>Pickup: {form.pickup.address}</Text>
              <Text style={s.text}>Drop-off: {form.dropoff.address}</Text>
              <Text style={s.text}>Vehicle: {form.vehicleType}</Text>
              <Text style={s.heading}>₦{form.price.toLocaleString()}</Text>
              <Text style={s.muted}>
                Negotiable in TaskHub chat. You pay when you start the delivery.
              </Text>
            </View>
          )}
          {errors.form && (
            <Text accessibilityRole="alert" style={s.error}>
              {errors.form}
            </Text>
          )}
          <View style={{ flexGrow: 1 }} />
          <DeliveryButton disabled={busy} onPress={next}>
            {busy
              ? "Posting..."
              : step === 0
                ? "Enter offer amount"
                : step === 1
                  ? "Review and post"
                  : "Post delivery"}
          </DeliveryButton>
        </>
      )}
      <KeyboardFormSheet visible={!!editing} onClose={() => setEditing(null)}>
        <Text style={s.title}>Location</Text>
        <DeliveryField
          label="Full address"
          value={place.address}
          maxLength={300}
          editable={!finding}
          accessibilityHint={ADDRESS_GUIDANCE}
          onChangeText={(address) => {
            setPlace({ address });
            setLocationError("");
          }}
          placeholder="Enter new address"
        />
        <Text style={s.muted}>{ADDRESS_GUIDANCE}</Text>
        <Text style={s.muted}>{LOCATION_GUIDANCE}</Text>
        <DeliveryButton outline disabled={finding} onPress={() => locate(true)}>
          Use your current location
        </DeliveryButton>
        <DeliveryButton
          outline
          disabled={finding || place.address.trim().length < 5}
          onPress={() => locate(false)}
        >
          Find address on map
        </DeliveryButton>
        <DeliveryMap
          location={place}
          onSelect={async (latitude, longitude) => {
            try {
              setLocationError("");
              await reverse(latitude, longitude);
            } catch {
              setLocationError(
                "Could not find this address. Please type it instead.",
              );
            }
          }}
        />
        {locationError && <Text style={s.error}>{locationError}</Text>}
        <DeliveryButton
          disabled={finding || place.address.trim().length < 5}
          onPress={() => {
            if (editing)
              update(editing, { ...place, address: place.address.trim() });
            setEditing(null);
          }}
        >
          Select this location
        </DeliveryButton>
      </KeyboardFormSheet>
    </DeliveryShell>
  );
}
