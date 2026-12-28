import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Alert, AppState, Platform } from 'react-native';
import { queryClient } from '@/lib/query-client';

type NotificationsModule = typeof import('expo-notifications');
let notifications: NotificationsModule | null | undefined;
let owners = 0;
let disposeListeners: (() => void) | undefined;
let tokenRequest: Promise<string | null> | undefined;
let navigationReady = false;
let pendingResponse: import('expo-notifications').NotificationResponse | undefined;
const handledResponses = new Set<string>();
const entryPaths = new Set(['/', '/splash', '/onboarding', '/purpose', '/login', '/login-form', '/create-account', '/tasker-details', '/country-selection', '/google-complete-signup', '/otp', '/purpose-selection', '/location-university', '/location-permission', '/success']);

/** Let the entry/login redirect finish before opening a queued notification. */
export function isPushNavigationPathReady(pathname: string): boolean {
  return Boolean(pathname) && !entryPaths.has(pathname);
}

function getNotifications(): NotificationsModule | null {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return null;
  if (Constants.executionEnvironment === 'storeClient') return null;
  if (notifications !== undefined) return notifications;
  try { notifications = require('expo-notifications') as NotificationsModule; }
  catch { notifications = null; }
  return notifications;
}
export function isRegisteredPushId(id: unknown): id is string {
  return typeof id === 'string' && /^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$/.test(id);
}

let roleResolver: ((role:'user'|'tasker')=>Promise<void>) | null = null;
export function setPushRoleResolver(resolver: typeof roleResolver) { roleResolver=resolver; }
const openingResponses=new Set<string>();
type PushData = {
  recipientRole?: 'user'|'tasker';
  type?: string;
  taskId?: string;
  conversationId?: string;
  action?: string;
  notificationId?: string;
};

function openFromNotification(data: PushData) {
  if (data.type === 'kyc') {
    router.push('/nin-verification');
  } else if (data.action === 'view_wallet' || data.type === 'escrow_refund') {
    router.push('/wallet');
  } else if ((data.action === 'view_chat' || data.action === 'open_conversation') && data.conversationId) {
    router.push({ pathname: '/chat', params: { id: data.conversationId } });
  } else if (data.taskId && (data.action === 'view_logistics_task' || data.type?.startsWith('logistics_'))) {
    router.push({ pathname: '/delivery-details', params: { id: data.taskId } });
  } else if (data.taskId) {
    router.push({ pathname: '/task-details', params: { id: data.taskId, ...(data.type === 'bid_selection_reminder' || data.action === 'view_task_bids' ? { tab: 'bids' } : {}) } });
  } else if (data.conversationId) {
    router.push({ pathname: '/chat', params: { id: data.conversationId } });
  } else {
    router.push('/notifications');
  }
}

async function handleResponse(response: import('expo-notifications').NotificationResponse) {
  const sdk = getNotifications();
  if (!sdk || response.actionIdentifier !== sdk.DEFAULT_ACTION_IDENTIFIER) return;
  const id = response.notification.request.identifier;
  if (handledResponses.has(id)) return;
  if (!navigationReady) { pendingResponse = response; return; }
  if(openingResponses.has(id))return;
  if(openingResponses.size){pendingResponse=response;return;}
  const data=response.notification.request.content.data as PushData;
  if(data.recipientRole==='user'||data.recipientRole==='tasker') {
    if(!roleResolver){pendingResponse=response;return;}
    openingResponses.add(id);
    try { await roleResolver(data.recipientRole); }
    catch(error){pendingResponse=response;Alert.alert('Could not open notification',error instanceof Error?error.message:'Please try again.',[{text:'Later',style:'cancel'},{text:'Retry',onPress:()=>{void handleResponse(response)}}]);return;}
    finally{openingResponses.delete(id);}
  }
  handledResponses.add(id);
  if (handledResponses.size > 100) handledResponses.delete(handledResponses.values().next().value!);
  const nextResponse = pendingResponse && pendingResponse !== response ? pendingResponse : undefined;
  pendingResponse = undefined;
  openFromNotification(response.notification.request.content.data as PushData);
  void sdk.clearLastNotificationResponseAsync().catch(() => {});
  if(nextResponse)void handleResponse(nextResponse);
}
export function setPushNavigationReady(ready: boolean) {
  navigationReady = ready;
  if (ready && pendingResponse) handleResponse(pendingResponse);
}

/** Set foreground presentation and handle warm/cold notification taps, without custom popups. */
export function initPush(): () => void {
  const sdk = getNotifications();
  if (!sdk) return () => {};
  if (!disposeListeners) {
    let stopped = false;
    sdk.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
    const responseListener = sdk.addNotificationResponseReceivedListener(handleResponse);
    const receivedListener = sdk.addNotificationReceivedListener((notification) => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      const data = notification.request.content.data as PushData;
      if (data.action === 'view_logistics_task' || data.type?.startsWith('logistics_')) {
        for (const key of ['deliveries', 'delivery', 'delivery-applications', 'delivery-tracking', 'delivery-payment-code']) void queryClient.invalidateQueries({ queryKey: [key] });
      }
      if (data.conversationId) void queryClient.invalidateQueries({ queryKey: ['chat'] });
      if (data.taskId) { void queryClient.invalidateQueries({ queryKey: ['tasks'] }); void queryClient.invalidateQueries({ queryKey: ['bids'] }); }
    });
    void sdk.getLastNotificationResponseAsync().then(response => { if (!stopped && response) handleResponse(response); }).catch(() => {});
    disposeListeners = () => { stopped = true; responseListener.remove(); receivedListener.remove(); };
  }
  owners += 1;
  let released = false;
  return () => { if (released) return; released = true; owners -= 1; if (!owners) { disposeListeners?.(); disposeListeners = undefined; } };
}

async function readExpoPushToken(): Promise<string | null> {
  const sdk = getNotifications();
  if (!sdk) return null;
  try {
    const device = require('expo-device') as typeof import('expo-device');
    if (!device.isDevice) return null;
    // Android 13 will not offer permission until a channel exists.
    if (Platform.OS === 'android') await sdk.setNotificationChannelAsync('taskhub-updates', { name: 'TaskHub updates', importance: sdk.AndroidImportance.HIGH, sound: 'default' });
    let permission = await sdk.getPermissionsAsync();
    if (permission.status === 'undetermined' && permission.canAskAgain) permission = await sdk.requestPermissionsAsync();
    if (permission.status !== 'granted') return null;
    const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) return null;
    const token = (await sdk.getExpoPushTokenAsync({ projectId })).data;
    return isRegisteredPushId(token) ? token : null;
  } catch { return null; } // Offline, declined permissions or native setup never block sign-in.
}
function getExpoPushToken() {
  if (!tokenRequest) tokenRequest = readExpoPushToken().finally(() => { tokenRequest = undefined; });
  return tokenRequest;
}

/** Registers only after authentication. Uses the OS permission dialog, never a test/confirmation popup. */
export function watchPushSubscriptionId(onReady: (token: string) => void): () => void {
  const sdk = getNotifications();
  if (!sdk) return () => {};
  let stopped = false;
  const sync = () => { void getExpoPushToken().then(token => { if (!stopped && token) onReady(token); }); };
  // This event contains a native APNs/FCM token. Exchange it for an Expo token;
  // never send the native token to an endpoint expecting an ExpoPushToken.
  const rotated = sdk.addPushTokenListener(sync);
  const state = AppState.addEventListener('change', value => { if (value === 'active') sync(); });
  sync();
  return () => { stopped = true; rotated.remove(); state.remove(); };
}
