import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { Alert, AppState, Platform } from 'react-native';

// Public OneSignal App ID, not a REST API key. All builds use the supplied app.
export const ONESIGNAL_APP_ID = '5b0e51fe-23be-4617-84b6-1b81845bdca6';
const PROMPT_KEY = '@taskhub/push-permission-prompt:v1';
const development = typeof __DEV__ !== 'undefined' && __DEV__;
type OneSignalModule = typeof import('react-native-onesignal').OneSignal;
let oneSignal: OneSignalModule | null | undefined;
let initialized = false;
let owners = 0;
let disposeListeners: (() => void) | undefined;
let dialogShown = false;

function getOneSignal(): OneSignalModule | null {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return null;
  if (oneSignal !== undefined) return oneSignal;
  try {
    // Native SDKs are unavailable in Expo Go and old binaries.
    oneSignal = (require('react-native-onesignal') as typeof import('react-native-onesignal')).OneSignal;
  } catch {
    oneSignal = null;
  }
  return oneSignal;
}

function initializedSdk(): OneSignalModule | null {
  const sdk = getOneSignal();
  if (!sdk) return null;
  if (!initialized) {
    try {
      const { LogLevel } = require('react-native-onesignal') as typeof import('react-native-onesignal');
      sdk.Debug.setLogLevel(development ? LogLevel.Verbose : LogLevel.Error);
      sdk.initialize(ONESIGNAL_APP_ID);
      initialized = true;
    } catch {
      // A push setup failure must never prevent signing in or using the app.
      return null;
    }
  }
  return sdk;
}

export function isRegisteredPushId(id: unknown): id is string {
  return typeof id === 'string' && Boolean(id.trim()) && !id.startsWith('local-');
}

/** Notification payloads the backend sends — see utils/notificationUtils.js. */
type PushData = {
  type?: string;
  taskId?: string;
  conversationId?: string;
  action?: string;
};

function openFromNotification(data: PushData) {
  if (data.action === 'view_wallet' || data.type === 'escrow_refund') {
    router.push('/wallet');
  } else if ((data.action === 'view_chat' || data.action === 'open_conversation') && data.conversationId) {
    router.push({ pathname: '/chat', params: { id: data.conversationId } });
  } else if (data.taskId) {
    router.push({ pathname: '/task-details', params: { id: data.taskId, ...(data.type === 'bid_selection_reminder' || data.action === 'view_task_bids' ? { tab: 'bids' } : {}) } });
  } else if (data.conversationId) {
    router.push({ pathname: '/chat', params: { id: data.conversationId } });
  } else {
    router.push('/notifications');
  }
}

/** Initialize once and retain listeners for the mounted root layout. No OS prompt at launch. */
export function initPush(): () => void {
  const sdk = initializedSdk();
  if (!sdk) return () => {};
  if (!disposeListeners) {
    let stopped = false;
    let checkingDialog = false;
    const active = () => !stopped && (!AppState.currentState || AppState.currentState === 'active');
    const maybeShowVerification = async (id: string | null | undefined) => {
      if (!isRegisteredPushId(id) || dialogShown || checkingDialog || !active()) return;
      checkingDialog = true;
      try {
        if (!development) {
          const [permission, shown] = await Promise.all([
            sdk.Notifications.getPermissionAsync(),
            AsyncStorage.getItem(PROMPT_KEY).catch(() => null),
          ]);
          if (!active()) return;
          if (permission || shown) { dialogShown = true; return; }
        }
        if (!active() || dialogShown) return;
        dialogShown = true;
        // Technical verification copy belongs in development. Customers get TaskHub copy.
        Alert.alert(
          development ? 'Your OneSignal SDK integration is complete!' : 'Enable TaskHub notifications',
          development
            ? 'You can now send Push Notifications & In-App Messages through OneSignal. Tap below to enable push notifications.'
            : 'Get updates about your tasks, messages and payments. Tap below to enable notifications on this device.',
          [{ text: 'Got it', onPress: () => {
            if (!development) void AsyncStorage.setItem(PROMPT_KEY, 'shown').catch(() => {});
            sdk.Notifications.requestPermission(true).catch(() => {
              Alert.alert('Could not enable notifications', 'You can enable TaskHub notifications in your device settings.');
            });
          } }],
          { cancelable: false },
        );
      } catch {
        // Registration/permission status may be temporarily unavailable; resume retries it.
      } finally { checkingDialog = false; }
    };
    const syncCurrentId = () => {
      void sdk.User.pushSubscription.getIdAsync().then(maybeShowVerification).catch(() => {});
    };
    const subscriptionListener = (event: { current: { id?: string | null } }) => {
      void maybeShowVerification(event.current.id);
    };
    const clickListener = (event: { notification: { additionalData?: unknown } }) => {
      openFromNotification((event.notification.additionalData ?? {}) as PushData);
    };
    sdk.Notifications.addEventListener('click', clickListener);
    sdk.User.pushSubscription.addEventListener('change', subscriptionListener);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncCurrentId();
    });
    syncCurrentId();
    disposeListeners = () => {
      stopped = true;
      sdk.Notifications.removeEventListener('click', clickListener);
      sdk.User.pushSubscription.removeEventListener('change', subscriptionListener);
      appState.remove();
    };
  }
  owners += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    owners -= 1;
    if (owners === 0) { disposeListeners?.(); disposeListeners = undefined; }
  };
}

/** The existing auth layer binds real device subscriptions to the signed-in backend account. */
export function watchPushSubscriptionId(onReady: (id: string) => void): () => void {
  const sdk = initializedSdk();
  if (!sdk) return () => {};
  let stopped = false;
  const deliver = (id: string | null | undefined) => {
    if (!stopped && isRegisteredPushId(id)) onReady(id);
  };
  const syncCurrentId = () => {
    void sdk.User.pushSubscription.getIdAsync().then(deliver).catch(() => {});
  };
  const listener = (event: { current: { id?: string | null } }) => deliver(event.current.id);
  sdk.User.pushSubscription.addEventListener('change', listener);
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') syncCurrentId();
  });
  syncCurrentId();
  return () => {
    stopped = true;
    sdk.User.pushSubscription.removeEventListener('change', listener);
    appState.remove();
  };
}
