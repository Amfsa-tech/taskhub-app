/** The 1.0.1 native runtime has no Expo notifications module. Do not restart
 * the retired engagement SDK. Native Expo push requires the held 1.0.2 builds.
 * Keep these shell/auth hooks available while shipping compatible UI fixes. */
export function initPush(): void {}
export function watchPushSubscriptionId(onReady: (id: string) => void): () => void {
  void onReady;
  return () => {};
}
