import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { api, getApiToken, refreshApiToken } from '@/lib/api/client';
import { loadSession } from '@/lib/auth/storage';
import { validCoordinates } from '@/lib/logistics';

export const DELIVERY_LOCATION_TASK = 'taskhub.delivery-location.v1';
const ACTIVE_KEY = 'taskhub.delivery-tracking.active';
const ENDED_KEY = 'taskhub.delivery-tracking.ended';
type Owner = { taskId: string; accountId: string };
let lifecycle: Promise<unknown> = Promise.resolve();
let sending = false;
let lastSent: { taskId: string; at: number } | null = null;

function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = lifecycle.catch(() => {}).then(work);
  lifecycle = next;
  return next;
}
async function stored(key: string): Promise<Owner | null> {
  const text = await AsyncStorage.getItem(key);
  if (!text) return null;
  try {
    const value = JSON.parse(text);
    return typeof value.taskId === 'string' && typeof value.accountId === 'string' ? value : null;
  } catch { return null; }
}
const same = (a: Owner | null, b: Owner) => a?.taskId === b.taskId && a.accountId === b.accountId;
async function sessionFor(owner: Owner) {
  const session = await loadSession();
  return session?.accountType === 'tasker' && session.user?._id === owner.accountId ? session : null;
}
export async function deliveryTrackingEnded(owner: Owner): Promise<boolean> {
  return same(await stored(ENDED_KEY), owner);
}
async function stopNative() {
  // Clear authorization first, including if the native service cannot be stopped immediately.
  await AsyncStorage.removeItem(ACTIVE_KEY);
  if (await Location.hasStartedLocationUpdatesAsync(DELIVERY_LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(DELIVERY_LOCATION_TASK);
  }
}
export function stopBackgroundDelivery(): Promise<void> {
  return serial(stopNative);
}
export function finishBackgroundDelivery(owner: Owner): Promise<void> {
  return serial(async () => {
    await AsyncStorage.setItem(ENDED_KEY, JSON.stringify(owner));
    if (same(await stored(ACTIVE_KEY), owner)) await stopNative();
  });
}
export function startBackgroundDelivery(owner: Owner): Promise<boolean> {
  return serial(async () => {
    if (await deliveryTrackingEnded(owner) || !await sessionFor(owner)) return false;
    if (!await TaskManager.isAvailableAsync()) return false;
    const permission = await Location.getBackgroundPermissionsAsync();
    if (!permission.granted) return false;
    if (same(await stored(ACTIVE_KEY), owner) && await Location.hasStartedLocationUpdatesAsync(DELIVERY_LOCATION_TASK)) return true;
    await stopNative();
    if (!await sessionFor(owner)) return false;
    await AsyncStorage.setItem(ACTIVE_KEY, JSON.stringify(owner));
    try {
      await Location.startLocationUpdatesAsync(DELIVERY_LOCATION_TASK, {
        accuracy: Location.Accuracy.High,
        activityType: Location.ActivityType.AutomotiveNavigation,
        timeInterval: 12_000,
        distanceInterval: 0,
        deferredUpdatesInterval: 12_000,
        deferredUpdatesDistance: 0,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'Delivery tracking is on',
          notificationBody: 'Sharing your location with the sender until this delivery ends.',
          notificationColor: '#6c3bff',
          killServiceOnDestroy: true,
        },
      });
      return true;
    } catch (error) {
      if (same(await stored(ACTIVE_KEY), owner)) await AsyncStorage.removeItem(ACTIVE_KEY);
      throw error;
    }
  });
}

/** Receives device samples, never starts a sign-in or borrows another account's token. */
export async function sendBackgroundDeliveryLocation(location: { latitude: number; longitude: number }): Promise<void> {
  if (sending || !validCoordinates(location)) return;
  sending = true;
  let owner: Owner | null = null;
  try {
    owner = await stored(ACTIVE_KEY);
    if (!owner || await deliveryTrackingEnded(owner)) return;
    if (lastSent?.taskId === owner.taskId && Date.now() - lastSent.at < 10_000) return;
    let session = await sessionFor(owner);
    if (!session) { await stopBackgroundDelivery(); return; }
    const principal = getApiToken();
    // A foreground sign-in or mode switch may be between publishing and persisting its token.
    if (principal && principal !== session.token) return;
    if (!same(await stored(ACTIVE_KEY), owner)) return;
    const path = `/api/logistics/tasks/${encodeURIComponent(owner.taskId)}/location`;
    try {
      await api.post(path, location, { token: session.token, skipAuthRefresh: true, timeoutMs: 10_000 });
    } catch (error) {
      if ((error as { status?: number }).status !== 401) throw error;
      const renewed = await refreshApiToken(session.token);
      session = await sessionFor(owner);
      if (!renewed || !session || session.token !== renewed || !same(await stored(ACTIVE_KEY), owner)) {
        // Without a running session owner (e.g. after OS termination), resume on the next app open.
        await stopBackgroundDelivery();
        return;
      }
      await api.post(path, location, { token: renewed, skipAuthRefresh: true, timeoutMs: 10_000 });
    }
    if (same(await stored(ACTIVE_KEY), owner)) lastSent = { taskId: owner.taskId, at: Date.now() };
  } catch (error) {
    if (owner && (error as { body?: { code?: string } }).body?.code === 'TRACKING_ENDED') {
      await finishBackgroundDelivery(owner);
    } else if ((error as { status?: number }).status === 401 || (error as { status?: number }).status === 403) {
      await stopBackgroundDelivery();
    }
    // Transient transport failures retain the registration; the next device sample retries.
  } finally { sending = false; }
}

// Must be registered in module scope, before React mounts or a headless task executes.
if (!TaskManager.isTaskDefined(DELIVERY_LOCATION_TASK)) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(DELIVERY_LOCATION_TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    const sample = data.locations[data.locations.length - 1];
    await sendBackgroundDeliveryLocation({ latitude: sample.coords.latitude, longitude: sample.coords.longitude });
  });
}
