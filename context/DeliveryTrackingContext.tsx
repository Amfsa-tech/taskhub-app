import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import * as Location from "expo-location";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth/auth-context";
import { logisticsApi } from "@/lib/api/logistics";
import { prepareBackgroundSession } from "@/lib/auth/storage";
import { deliveryTrackingEnded, startBackgroundDelivery, stopBackgroundDelivery, finishBackgroundDelivery } from "@/lib/delivery-background";
const TrackingContext = createContext({
  enable: async () => {}, enableBackground: async () => {}, finish: async (_taskId: string) => {},
  backgroundEnabled: false, needsSettings: false, error: "",
});
/** Mounted above navigation; location sharing belongs to the active rider and delivery. */
export function DeliveryTrackingProvider({ children }: { children: ReactNode }) {
  const { user, accountType } = useAuth();
  const accountId = user?._id;
  const endedTasks = useRef(new Set<string>());
  const prepared = useRef<string | null>(null);
  const [permission, setPermission] = useState(false);
  const [backgroundPermission, setBackgroundPermission] = useState(false);
  const [backgroundEnabled, setBackgroundEnabled] = useState(false);
  const [backgroundChecked, setBackgroundChecked] = useState(false);
  const [needsSettings, setNeedsSettings] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [error, setError] = useState("");
  const config = useQuery({
    queryKey: ["logistics-config"], queryFn: ({ signal }) => logisticsApi.config(signal),
    enabled: accountType === "tasker", staleTime: 60_000, retry: false,
  });
  const active = useQuery({
    queryKey: ["deliveries", accountId, "tracking"],
    queryFn: ({ signal }) => logisticsApi.list("tasker", "active", 1, {}, signal),
    enabled: !!user && accountType === "tasker" && config.data !== undefined,
    refetchInterval: 12_000,
  });
  const taskId = active.data?.data.find(delivery => delivery.stage === "in_transit")?.id;
  useEffect(() => {
    endedTasks.current.clear(); prepared.current = null;
    setPermission(false); setBackgroundPermission(false); setNeedsSettings(false); setError("");
  }, [accountId, accountType]);
  useEffect(() => {
    let cancelled = false;
    if (accountType === "tasker" && foreground) void (async () => {
      const result = await Location.getForegroundPermissionsAsync();
      const background = Platform.OS === "web" ? null : await Location.getBackgroundPermissionsAsync();
      if (!cancelled) {
        setPermission(result.granted); setBackgroundPermission(background?.granted ?? false);
        setNeedsSettings(background ? !background.granted && !background.canAskAgain : false);
      }
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [accountId, accountType, foreground]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => setForeground(state === "active"));
    return () => subscription.remove();
  }, []);
  // Do not put foreground in this cleanup: switching to Maps must keep the native service running.
  useEffect(() => {
    setBackgroundEnabled(false); setBackgroundChecked(false);
    void stopBackgroundDelivery().catch(() => {});
    return () => { void stopBackgroundDelivery().catch(() => {}); };
  }, [taskId, accountId, accountType, backgroundPermission]);
  useEffect(() => {
    if (!taskId || !accountId || accountType !== "tasker" || !permission || !backgroundPermission || !foreground) return;
    let cancelled = false;
    void (async () => {
      if (prepared.current !== accountId) {
        if (!await prepareBackgroundSession(accountId)) return false;
        prepared.current = accountId;
      }
      return startBackgroundDelivery({ taskId, accountId });
    })().then(running => {
      if (!cancelled) { setBackgroundEnabled(Boolean(running)); setBackgroundChecked(true); }
    }).catch(() => {
      if (!cancelled) {
        setBackgroundEnabled(false); setBackgroundChecked(true);
        setError("Background tracking could not start. Keep TaskHub open to share your location.");
      }
    });
    return () => { cancelled = true; };
  }, [taskId, accountId, accountType, permission, backgroundPermission, foreground, active.dataUpdatedAt]);
  useEffect(() => {
    if (!taskId || !accountId || endedTasks.current.has(taskId) || !permission || !foreground || accountType !== "tasker" || backgroundEnabled || (backgroundPermission && !backgroundChecked)) return;
    let stopped = false, sending = false;
    async function send() {
      if (sending || stopped) return;
      sending = true;
      const owner = { taskId: taskId!, accountId: accountId! };
      try {
        if (await deliveryTrackingEnded(owner) || stopped) return;
        const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        if (!stopped) await logisticsApi.action(taskId!, "location", { latitude: location.coords.latitude, longitude: location.coords.longitude });
        if (!stopped) setError("");
      } catch (failure) {
        if ((failure as { body?: { code?: string } }).body?.code === "TRACKING_ENDED") {
          endedTasks.current.add(taskId!); stopped = true;
          await finishBackgroundDelivery(owner);
        } else if (!stopped) setError("Could not share live location. Keep TaskHub open, mobile data on and location enabled.");
      } finally { sending = false; }
    }
    void send();
    const timer = setInterval(send, 12_000);
    return () => { stopped = true; clearInterval(timer); };
  }, [taskId, permission, foreground, accountType, accountId, backgroundEnabled, backgroundPermission, backgroundChecked]);
  async function enable() {
    try {
      const result = await Location.requestForegroundPermissionsAsync();
      setPermission(result.granted);
      setError(result.granted ? "" : "Allow location access in your phone settings to share delivery tracking.");
      await active.refetch();
    } catch { setError("Could not request location access. Please try again."); }
  }
  async function enableBackground() {
    if (!accountId || accountType !== "tasker" || !taskId || Platform.OS === "web") return;
    try {
      const front = await Location.requestForegroundPermissionsAsync();
      setPermission(front.granted);
      if (!front.granted || !await prepareBackgroundSession(accountId)) {
        setError("Allow location access to share delivery tracking."); return;
      }
      const result = await Location.requestBackgroundPermissionsAsync();
      setBackgroundPermission(result.granted); setNeedsSettings(!result.granted && !result.canAskAgain);
      setError(result.granted ? "" : "Background location was not allowed. Keep TaskHub open during delivery, or enable it in location settings.");
    } catch { setError("Could not enable background tracking. Keep TaskHub open during delivery."); }
  }
  async function finish(deliveryId: string) {
    endedTasks.current.add(deliveryId);
    setBackgroundEnabled(false);
    if (accountId) await finishBackgroundDelivery({ taskId: deliveryId, accountId });
  }
  return <TrackingContext.Provider value={{ enable, enableBackground, finish, backgroundEnabled, needsSettings, error }}>{children}</TrackingContext.Provider>;
}
export const useDeliveryTracking = () => useContext(TrackingContext);
