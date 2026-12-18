import { KeyboardFormSheet } from "@/components/taskhub/keyboard-form-sheet";
import { useState, useEffect } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useAuth } from "@/lib/auth/auth-context";
import { logisticsApi, deliveryStageLabel } from "@/lib/api/logistics";
import {
  DeliveryShell,
  DeliveryButton,
  DeliveryField,
  deliveryStyles as s,
} from "@/components/logistics/ui";
export default function Deliveries() {
  const router = useRouter();
  const { user, accountType } = useAuth();
  const rider = accountType === "tasker";
  const [scope, setScope] = useState("");
  const [page, setPage] = useState(1);
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState({
    city: "",
    state: "",
    vehicle: "",
  });
  useEffect(() => {
    setScope("");
    setPage(1);
    setCity("");
    setState("");
    setVehicle("");
  }, [user?._id, accountType]);
  const active = scope || (rider ? "feed" : "open");
  const config = useQuery({
    queryKey: ["logistics-config"],
    queryFn: ({ signal }) => logisticsApi.config(signal),
    staleTime: 60_000,
    retry: false,
  });
  const list = useQuery({
    queryKey: [
      "deliveries",
      user?._id,
      accountType,
      active,
      page,
      city,
      state,
      vehicle,
    ],
    queryFn: ({ signal }) =>
      logisticsApi.list(
        rider ? "tasker" : "user",
        active,
        page,
        active === "feed" ? { city, state, vehicleType: vehicle } : {},
        signal,
      ),
    enabled: !!user && config.data !== undefined,
    refetchInterval: 15_000,
  });
  const scopes = rider
    ? [
        ["applied", "Pending"],
        ["active", "In progress"],
      ]
    : [
        ["open", "Posted"],
        ["ongoing", "In progress"],
      ];

  return (
    <DeliveryShell
      title={
        active === "history"
          ? "Delivery history"
          : active === "feed"
            ? "Available deliveries"
            : "Parcel deliveries"
      }
    >
      {config.isPending ? (
        <ActivityIndicator color="#6c3bff" />
      ) : config.data === undefined ? (
        <Text style={s.muted}>Parcel delivery is currently unavailable.</Text>
      ) : (
        <>
          {!rider && config.data?.available === true && (
            <DeliveryButton onPress={() => router.push("/delivery-post")}>
              Post a delivery
            </DeliveryButton>
          )}
          {active !== "feed" && active !== "history" && (
            <View style={[s.row, { flexWrap: "wrap" }]}>
              {scopes.map(([value, label]) => (
                <Pressable
                  key={value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active === value }}
                  onPress={() => {
                    setScope(value);
                    setPage(1);
                  }}
                  style={{
                    padding: 12,
                    borderRadius: 8,
                    backgroundColor: active === value ? "#f3eeff" : "white",
                  }}
                >
                  <Text style={active === value ? s.brand : s.muted}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          <View style={[s.row, { flexWrap: "wrap" }]}>
            {rider && (
              <DeliveryButton
                outline
                onPress={() => {
                  setScope(active === "feed" ? "applied" : "feed");
                  setPage(1);
                }}
              >
                {active === "feed" ? "My deliveries" : "Browse deliveries"}
              </DeliveryButton>
            )}
            <DeliveryButton
              outline
              onPress={() => {
                setScope(
                  active === "history"
                    ? rider
                      ? "applied"
                      : "open"
                    : "history",
                );
                setPage(1);
              }}
            >
              {active === "history" ? "Back to deliveries" : "Delivery history"}
            </DeliveryButton>
          </View>
          {active === "feed" && (
            <>
              <DeliveryButton
                outline
                onPress={() => {
                  setDraftFilters({ city, state, vehicle });
                  setFiltersOpen(true);
                }}
              >
                {[city, state, vehicle].filter(Boolean).length
                  ? `Filters (${[city, state, vehicle].filter(Boolean).length})`
                  : "Filters"}
              </DeliveryButton>
              <KeyboardFormSheet
                visible={filtersOpen}
                onClose={() => setFiltersOpen(false)}
              >
                <Text style={s.heading}>Filter deliveries</Text>
                <DeliveryField
                  label="City"
                  value={draftFilters.city}
                  onChangeText={(city) =>
                    setDraftFilters((previous) => ({ ...previous, city }))
                  }
                />
                <DeliveryField
                  label="State"
                  value={draftFilters.state}
                  onChangeText={(state) =>
                    setDraftFilters((previous) => ({ ...previous, state }))
                  }
                />
                <View style={s.row}>
                  {[
                    ["", "Any vehicle"],
                    ["bike", "Bike"],
                    ["car", "Car"],
                  ].map(([value, label]) => (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{
                        checked: draftFilters.vehicle === value,
                      }}
                      onPress={() =>
                        setDraftFilters((previous) => ({
                          ...previous,
                          vehicle: value,
                        }))
                      }
                    >
                      <Text
                        style={
                          draftFilters.vehicle === value ? s.brand : s.muted
                        }
                      >
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <DeliveryButton
                  outline
                  onPress={() =>
                    setDraftFilters({ city: "", state: "", vehicle: "" })
                  }
                >
                  Clear all
                </DeliveryButton>
                <DeliveryButton
                  onPress={() => {
                    setCity(draftFilters.city.trim());
                    setState(draftFilters.state.trim());
                    setVehicle(draftFilters.vehicle);
                    setPage(1);
                    setFiltersOpen(false);
                  }}
                >
                  Apply filters
                </DeliveryButton>
              </KeyboardFormSheet>
            </>
          )}
          {list.data?.eligibility?.canApply === false && (
            <Text style={s.muted}>{list.data.eligibility.message}</Text>
          )}
          {list.isPending ? (
            <ActivityIndicator color="#6c3bff" />
          ) : list.isError ? (
            <>
              <Text style={s.error}>{list.error.message}</Text>
              <DeliveryButton outline onPress={() => list.refetch()}>
                Retry
              </DeliveryButton>
            </>
          ) : !list.data?.data.length ? (
            <Text style={s.muted}>No deliveries here yet.</Text>
          ) : (
            list.data.data.map((delivery) => (
              <Pressable
                accessibilityRole="button"
                key={delivery.id}
                onPress={() =>
                  router.push({
                    pathname: "/delivery-details",
                    params: { id: delivery.id },
                  })
                }
                style={s.card}
              >
                <View style={[s.row, { justifyContent: "space-between" }]}>
                  <Text style={s.brand}>
                    {deliveryStageLabel[delivery.stage]}
                  </Text>
                  <Text style={s.heading}>
                    ₦{delivery.price.toLocaleString()}
                  </Text>
                </View>
                <Text style={s.heading}>{delivery.packageItem}</Text>
                <Text numberOfLines={1} style={s.muted}>
                  Pickup: {delivery.pickup.address}
                </Text>
                <Text numberOfLines={1} style={s.muted}>
                  Drop-off: {delivery.dropoff.address}
                </Text>
              </Pressable>
            ))
          )}
          {list.data && list.data.pagination.pages > 1 && (
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <DeliveryButton
                outline
                disabled={page === 1}
                onPress={() => setPage(page - 1)}
              >
                Previous
              </DeliveryButton>
              <Text style={s.muted}>
                {page} of {list.data.pagination.pages}
              </Text>
              <DeliveryButton
                outline
                disabled={page >= list.data.pagination.pages}
                onPress={() => setPage(page + 1)}
              >
                Next
              </DeliveryButton>
            </View>
          )}
        </>
      )}
    </DeliveryShell>
  );
}
