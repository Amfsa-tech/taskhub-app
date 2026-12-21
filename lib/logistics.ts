export type DeliveryStage =
  | "posted"
  | "awaiting_pickup"
  | "in_transit"
  | "awaiting_delivery_confirmation"
  | "awaiting_payment_code"
  | "completed"
  | "cancelled";
export type DeliveryPlace = {
  address: string;
  city?: string;
  state?: string;
  latitude?: number | null;
  longitude?: number | null;
};
export type LogisticsConfig = {
  available: boolean;
  categoryId: string | null;
  minFee: number;
  maxFee: number;
  vehicleTypes: ("bike" | "car")[];
};
export type DeliveryInput = {
  packageItem: string;
  description: string;
  pickup: DeliveryPlace;
  dropoff: DeliveryPlace;
  price: number;
  vehicleType?: "bike" | "car";
  senderPhone: string;
  recipientName?: string;
  recipientPhone: string;
};
export type Rider = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  profilePicture?: string | null;
  averageRating?: number;
  ratingCount?: number;
  phoneNumber?: string | null;
  emailAddress?: string | null;
  completedDeliveries?: number;
};
export type Eligibility = {
  canApply: boolean;
  message?: string;
  code?: string;
};
export type Delivery = DeliveryInput & {
  id: string;
  taskType: "logistics";
  stage: DeliveryStage;
  status: string;
  createdAt?: string;
  timeline?: Record<string, string | null>;
  rider?: Rider;
  contacts?: {
    senderPhone?: string;
    recipientName?: string;
    recipientPhone?: string;
  };
  acceptedApplicationId?: string | null;
  paymentCode?: string | null;
  paymentCodeLockedUntil?: string | null;
  paymentStatus?: string;
  eligibility?: Eligibility;
  myApplication?: {
    id: string;
    status: string;
    message: string;
    estimatedDeliveryMinutes: number;
  };
  applicationsCount?: number;
};
export type DeliveryApplication = {
  id: string;
  status: string;
  accepted: boolean;
  message: string;
  estimatedDeliveryMinutes: number | null;
  rider: Rider | null;
};
export type StartPreview = {
  fee: number;
  riderName: string;
  confirmationText: string;
  rider: Rider;
  applicationId: string;
};
export type Tracking = {
  stage: DeliveryStage;
  live: boolean;
  mapsUrl?: string | null;
  lastLocation?: {
    latitude: number;
    longitude: number;
    updatedAt: string;
  } | null;
};
export type DeliveryList = {
  status: string;
  data: Delivery[];
  eligibility?: Eligibility;
  pagination: { page: number; pages: number; total: number };
};
export const deliveryStageLabel: Record<DeliveryStage, string> = {
  posted: "Posted",
  awaiting_pickup: "Awaiting pickup",
  in_transit: "In transit",
  awaiting_delivery_confirmation: "Awaiting delivery confirmation",
  awaiting_payment_code: "Awaiting payment code",
  completed: "Completed",
  cancelled: "Cancelled",
};
export const isTrackingStage = (stage?: DeliveryStage) =>
  stage === "awaiting_pickup" || stage === "in_transit";
export const riderName = (rider?: Rider | null) =>
  [rider?.firstName, rider?.lastName].filter(Boolean).join(" ");
/** Some server validators return a generic field such as "address". Always show it. */
export function deliveryFormError(error: unknown): {
  field: string;
  message: string;
} {
  const failure = error as {
    message?: string;
    body?: { field?: string };
    data?: { field?: string };
  };
  const requested = failure?.body?.field || failure?.data?.field || "form";
  const known = [
    "packageItem",
    "description",
    "pickup",
    "dropoff",
    "pickup.address",
    "dropoff.address",
    "price",
    "vehicleType",
    "senderPhone",
    "recipientName",
    "recipientPhone",
  ];
  return {
    field: known.includes(requested) ? requested : "form",
    message:
      failure?.message || "Could not post this delivery. Please try again.",
  };
}
export function validCoordinates(
  place?: { latitude?: number | null; longitude?: number | null } | null,
): place is { latitude: number; longitude: number } {
  return (
    typeof place?.latitude === "number" &&
    Number.isFinite(place.latitude) &&
    Math.abs(place.latitude) <= 90 &&
    typeof place.longitude === "number" &&
    Number.isFinite(place.longitude) &&
    Math.abs(place.longitude) <= 180
  );
}
export function validateDelivery(
  input: DeliveryInput,
  config: LogisticsConfig,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!config.available)
    errors.form = "Parcel delivery is currently unavailable.";
  if (
    input.packageItem.trim().length < 2 ||
    input.packageItem.trim().length > 100
  )
    errors.packageItem = "Enter the package or item (2–100 characters).";
  if (
    input.description.trim().length < 5 ||
    input.description.trim().length > 1000
  )
    errors.description = "Describe the package (5–1,000 characters).";
  for (const [field, label] of [
    ["senderPhone", "sender"],
    ["recipientPhone", "receiver"],
  ] as const) {
    if (!input[field]?.trim()) errors[field] = `Enter the ${label} phone number.`;
  }
  for (const key of ["pickup", "dropoff"] as const) {
    const place = input[key];
    if (place.address.trim().length < 5 || place.address.trim().length > 300)
      errors[`${key}.address`] = "Enter the full address (5–300 characters).";
    if (
      (place.latitude != null || place.longitude != null) &&
      !validCoordinates(place)
    )
      errors[key] =
        "Select a valid location or enter its address without a map pin.";
  }
  if (
    !Number.isSafeInteger(input.price) ||
    input.price < config.minFee ||
    input.price > config.maxFee
  )
    errors.price = `Enter a whole-naira fee between ₦${config.minFee.toLocaleString()} and ₦${config.maxFee.toLocaleString()}.`;
  return errors;
}
