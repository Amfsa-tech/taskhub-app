import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth/auth-context";
import { logisticsApi } from "@/lib/api/logistics";
const TrackingContext = createContext({ enable: async () => {}, error: "" });
/** Mounted above navigation so switching to chat does not stop an active delivery. */
export function DeliveryTrackingProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { user, accountType } = useAuth();
  const endedTasks = useRef(new Set<string>());
  const [permission, setPermission] = useState(false);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  const [error, setError] = useState("");
  const config = useQuery({
    queryKey: ["logistics-config"],
    queryFn: ({ signal }) => logisticsApi.config(signal),
    enabled: accountType === "tasker",
    staleTime: 60_000,
    retry: false,
  });
  const active = useQuery({
    queryKey: ["deliveries", user?._id, "tracking"],
    queryFn: ({ signal }) =>
      logisticsApi.list("tasker", "active", 1, {}, signal),
    enabled: !!user && accountType === "tasker" && config.data !== undefined,
    refetchInterval: 12_000,
  });
  const taskId = active.data?.data.find(
    (delivery) => delivery.stage === "in_transit",
  )?.id;
  useEffect(() => {
    endedTasks.current.clear();
    setPermission(false);
    setError("");
    let cancelled = false;
    if (accountType === "tasker")
      void Location.getForegroundPermissionsAsync()
        .then((result) => {
          if (!cancelled) setPermission(result.granted);
        })
        .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?._id, accountType]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setForeground(state === "active"),
    );
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (
      !taskId ||
      endedTasks.current.has(taskId) ||
      !permission ||
      !foreground ||
      accountType !== "tasker"
    )
      return;
    let stopped = false,
      sending = false;
    async function send() {
      if (sending || stopped) return;
      sending = true;
      try {
        const location = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        if (!stopped)
          await logisticsApi.action(taskId!, "location", {
            latitude: location.coords.latitude,
            longitude: location.coords.longitude,
          });
        if (!stopped) setError("");
      } catch (failure) {
        const apiError = failure as { body?: { code?: string } };
        if (apiError.body?.code === "TRACKING_ENDED") {
          if (!stopped) endedTasks.current.add(taskId!);
          stopped = true;
        } else if (!stopped)
          setError(
            "Could not share live location. Keep TaskHub open, mobile data on and location enabled.",
          );
      } finally {
        sending = false;
      }
    }
    void send();
    const timer = setInterval(send, 12_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [taskId, permission, foreground, accountType, user?._id]);
  async function enable() {
    try {
      const result = await Location.requestForegroundPermissionsAsync();
      setPermission(result.granted);
      setError(
        result.granted
          ? ""
          : "Allow location access in your phone settings to share delivery tracking.",
      );
      await active.refetch();
    } catch {
      setError("Could not request location access. Please try again.");
    }
  }
  return (
    <TrackingContext.Provider value={{ enable, error }}>
      {children}
    </TrackingContext.Provider>
  );
}
export const useDeliveryTracking = () => useContext(TrackingContext);
