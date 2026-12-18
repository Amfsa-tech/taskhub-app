type Owner = { taskId: string; accountId: string };
export const DELIVERY_LOCATION_TASK = 'taskhub.delivery-location.v1';
export async function deliveryTrackingEnded(_owner: Owner): Promise<boolean> { return false; }
export async function startBackgroundDelivery(_owner: Owner): Promise<boolean> { return false; }
export async function stopBackgroundDelivery(): Promise<void> {}
export async function finishBackgroundDelivery(_owner: Owner): Promise<void> {}
export async function sendBackgroundDeliveryLocation(_location: { latitude: number; longitude: number }): Promise<void> {}
