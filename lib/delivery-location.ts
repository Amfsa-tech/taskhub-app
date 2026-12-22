export const ADDRESS_GUIDANCE =
  "Enter the full address (at least 5 characters), including an area or landmark.";
export const LOCATION_GUIDANCE =
  "To use your current location, turn on your device's location services and allow location access. You can also type the address manually.";

export class AddressLookupError extends Error {}

export function locationFailureMessage(error: unknown, native = false): string {
  if (error instanceof AddressLookupError) return error.message;
  const code = (error as { code?: string | number })?.code;
  if (
    code === 1 ||
    code === "E_LOCATION_UNAUTHORIZED" ||
    code === "E_LOCATION_PERMISSIONS_DENIED"
  )
    return native
      ? "Allow location access for TaskHub in your device settings, or type the address manually."
      : "Allow location access for this website in your browser settings and turn on device location, or type the address manually.";
  if (code === 2 || code === "E_LOCATION_SERVICES_DISABLED")
    return "Turn on your device's location services and try again, or type the address manually.";
  if (code === 3 || code === "E_LOCATION_TIMEOUT")
    return "Finding your location took too long. Try again or type the address manually.";
  return "Map lookup is unavailable right now. Enter the full address and select it without using the map.";
}
