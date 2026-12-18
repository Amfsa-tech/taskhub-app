import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Modal,
  Pressable,
  Share,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "@/lib/auth/auth-context";
import { useDelivery } from "@/hooks/use-delivery";
import { riderName, deliveryStageLabel } from "@/lib/logistics";
import { api } from "@/lib/api/client";
import { createOrGetConversation } from "@/lib/api/chat";
import { useDeliveryTracking } from "@/context/DeliveryTrackingContext";
import { DeliveryMap } from "@/components/logistics/delivery-map";
import {
  DeliveryShell,
  DeliveryButton,
  DeliveryField,
  deliveryStyles as s,
} from "@/components/logistics/ui";

export default function DeliveryDetails() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const router = useRouter();
  const { user, accountType } = useAuth();
  const rider = accountType === "tasker";
  const flow = useDelivery(id, user?._id, accountType);
  const sharing = useDeliveryTracking();
  const {
    delivery,
    detail,
    applications,
    tracking,
    busy,
    error,
    setError,
    preview,
    setPreview,
    editingPrice,
    setEditingPrice,
    run,
    openStart,
  } = flow;
  const [message, setMessage] = useState("");
  const [minutes, setMinutes] = useState("");
  const [code, setCode] = useState("");
  const [price, setPrice] = useState("");
  const [localBusy, setLocalBusy] = useState(false);
  const [rating, setRating] = useState(5);
  const [rated, setRated] = useState(false);
  async function chat(bidId?: string) {
    if (localBusy) return;
    setLocalBusy(true);
    setError("");
    try {
      const { conversation } = await createOrGetConversation({
        taskId: id,
        ...(bidId ? { bidId } : {}),
      });
      router.push({ pathname: "/chat", params: { id: conversation._id } });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not open chat.");
    } finally {
      setLocalBusy(false);
    }
  }
  async function pickup() {
    if (await run("pickup")) await sharing.enable();
  }
  if (!id)
    return (
      <DeliveryShell title="Delivery">
        <Text style={s.error}>Delivery not found.</Text>
      </DeliveryShell>
    );
  if (detail.isPending)
    return (
      <DeliveryShell title="Delivery">
        <ActivityIndicator color="#6c3bff" />
      </DeliveryShell>
    );
  if (!delivery)
    return (
      <DeliveryShell title="Delivery">
        <Text style={s.error}>
          {detail.error?.message || "Delivery unavailable."}
        </Text>
        <DeliveryButton onPress={() => detail.refetch()}>Retry</DeliveryButton>
      </DeliveryShell>
    );
  const disabled = busy || localBusy;
  const live = tracking.data?.live === true && !tracking.isError;
  const paymentCode =
    !rider && delivery.stage === "awaiting_payment_code"
      ? flow.paymentCode.data || delivery.paymentCode
      : null;
  return (
    <DeliveryShell title="Track Task">
      {(delivery.stage === "awaiting_pickup" ||
        delivery.stage === "in_transit") && (
        <View style={s.section}>
          <DeliveryMap location={live ? tracking.data?.lastLocation : null} />
          {!live && tracking.data?.lastLocation?.updatedAt && (
            <Text style={s.muted}>
              Last update:{" "}
              {new Date(tracking.data.lastLocation.updatedAt).toLocaleString()}
            </Text>
          )}
          {live && tracking.data?.mapsUrl && (
            <DeliveryButton
              outline
              onPress={() => Linking.openURL(tracking.data!.mapsUrl!)}
            >
              Open in Google Maps
            </DeliveryButton>
          )}
          {tracking.isError && (
            <DeliveryButton outline onPress={() => tracking.refetch()}>
              Retry tracking
            </DeliveryButton>
          )}
        </View>
      )}
      <View style={s.card}>
        <View
          style={[
            s.row,
            { justifyContent: "space-between", alignItems: "flex-start" },
          ]}
        >
          <Text style={[s.heading, { flex: 1 }]}>{delivery.packageItem}</Text>
          <Text style={s.heading}>₦{delivery.price.toLocaleString()}</Text>
        </View>
        <Text style={s.brand}>{deliveryStageLabel[delivery.stage]}</Text>
        <Text style={s.text}>{delivery.description}</Text>
        <Text style={s.muted}>Pickup: {delivery.pickup.address}</Text>
        <Text style={s.muted}>Drop-off: {delivery.dropoff.address}</Text>
      </View>
      {!rider && delivery.rider && (
        <View style={s.card}>
          <View style={s.row}>
            {delivery.rider.profilePicture && (
              <Image
                source={{ uri: delivery.rider.profilePicture }}
                style={{ height: 52, width: 52, borderRadius: 8 }}
              />
            )}
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={s.heading}>{riderName(delivery.rider)}</Text>
              {!!delivery.rider.ratingCount && (
                <Text style={s.muted}>★ {delivery.rider.averageRating}</Text>
              )}
              {delivery.rider.emailAddress && (
                <Text
                  style={s.muted}
                  onPress={() =>
                    Linking.openURL(`mailto:${delivery.rider!.emailAddress}`)
                  }
                >
                  {delivery.rider.emailAddress}
                </Text>
              )}
            </View>
          </View>
          {delivery.rider.phoneNumber && (
            <DeliveryButton
              outline
              onPress={() =>
                Linking.openURL(`tel:${delivery.rider!.phoneNumber}`)
              }
            >
              Call rider
            </DeliveryButton>
          )}
        </View>
      )}
      {rider && delivery.contacts && (
        <View style={s.card}>
          <Text style={s.heading}>Delivery contacts</Text>
          {delivery.contacts.senderPhone && (
            <DeliveryButton
              outline
              onPress={() =>
                Linking.openURL(`tel:${delivery.contacts!.senderPhone}`)
              }
            >
              Call sender
            </DeliveryButton>
          )}
          {delivery.contacts.recipientName && (
            <Text style={s.text}>{delivery.contacts.recipientName}</Text>
          )}
          {delivery.contacts.recipientPhone && (
            <DeliveryButton
              outline
              onPress={() =>
                Linking.openURL(`tel:${delivery.contacts!.recipientPhone}`)
              }
            >
              Call receiver
            </DeliveryButton>
          )}
        </View>
      )}
      {(delivery.acceptedApplicationId ||
        (rider &&
          delivery.stage !== "posted" &&
          delivery.stage !== "cancelled")) && (
        <DeliveryButton
          outline
          disabled={disabled}
          onPress={() => chat(delivery.acceptedApplicationId || undefined)}
        >
          Chat
        </DeliveryButton>
      )}
      {error && (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      )}
      {flow.needsFunds && (
        <>
          <DeliveryButton onPress={() => router.push("/wallet")}>
            Fund wallet
          </DeliveryButton>
          <DeliveryButton outline disabled={disabled} onPress={openStart}>
            Retry Start task
          </DeliveryButton>
        </>
      )}
      {!rider && delivery.stage === "posted" && (
        <>
          {editingPrice && (
            <View style={s.card}>
              <DeliveryField
                label="Agreed delivery fee (whole naira)"
                keyboardType="number-pad"
                value={price}
                onChangeText={setPrice}
              />
              <Text style={s.muted}>Negotiable in TaskHub chat</Text>
              <DeliveryButton
                disabled={disabled}
                onPress={() => run("price", { price: Number(price) }, "PATCH")}
              >
                Save price and review
              </DeliveryButton>
            </View>
          )}
          <Text style={s.heading}>Rider offers</Text>
          {applications.isPending ? (
            <ActivityIndicator color="#6c3bff" />
          ) : applications.isError ? (
            <DeliveryButton outline onPress={() => applications.refetch()}>
              Retry offers
            </DeliveryButton>
          ) : !applications.data?.length ? (
            <Text style={s.muted}>Riders can now apply. No offers yet.</Text>
          ) : (
            applications.data.map((application) => (
              <View style={s.card} key={application.id}>
                <Text style={s.heading}>{riderName(application.rider)}</Text>
                <Text style={s.text}>{application.message}</Text>
                {application.estimatedDeliveryMinutes !== null && (
                  <Text style={s.muted}>
                    Estimated delivery: {application.estimatedDeliveryMinutes}{" "}
                    minutes
                  </Text>
                )}
                <Text style={s.muted}>
                  {application.rider?.ratingCount
                    ? `★ ${application.rider.averageRating} · `
                    : ""}
                  {application.rider?.completedDeliveries ?? 0} completed
                  deliveries
                </Text>
                <DeliveryButton
                  outline
                  disabled={disabled}
                  onPress={() => chat(application.id)}
                >
                  Chat
                </DeliveryButton>
                {application.accepted ? (
                  <DeliveryButton disabled={disabled} onPress={openStart}>
                    Start task
                  </DeliveryButton>
                ) : (
                  application.status === "pending" && (
                    <DeliveryButton
                      disabled={disabled}
                      onPress={() =>
                        run(`applications/${application.id}/accept`)
                      }
                    >
                      Accept offer
                    </DeliveryButton>
                  )
                )}
              </View>
            ))
          )}
        </>
      )}
      {rider && delivery.stage === "posted" && !delivery.myApplication && (
        <DeliveryButton outline disabled={disabled} onPress={() => chat()}>
          Chat with sender
        </DeliveryButton>
      )}
      {rider && delivery.stage === "posted" && (
        <View style={s.card}>
          {delivery.myApplication &&
          ["pending", "accepted"].includes(delivery.myApplication.status) ? (
            <>
              <Text style={s.text}>
                {delivery.myApplication.status === "accepted"
                  ? "Your offer was accepted. Wait for the sender to start the delivery."
                  : "Your offer has been sent."}
              </Text>
              <DeliveryButton
                disabled={disabled}
                onPress={() => chat(delivery.myApplication!.id)}
              >
                Chat with sender
              </DeliveryButton>
              <DeliveryButton
                outline
                disabled={disabled}
                onPress={() => run("apply", undefined, "DELETE")}
              >
                Withdraw offer
              </DeliveryButton>
            </>
          ) : delivery.eligibility?.canApply !== true ? (
            <>
              <Text style={s.text}>
                {delivery.eligibility?.message ||
                  "You cannot apply for this delivery right now."}
              </Text>
              {delivery.eligibility?.message
                ?.toLowerCase()
                .includes("verif") && (
                <DeliveryButton
                  outline
                  onPress={() => router.push("/nin-verification")}
                >
                  Verify identity
                </DeliveryButton>
              )}
            </>
          ) : (
            <>
              <Text style={s.heading}>Send an offer</Text>
              <DeliveryField
                label="Tell the sender why you are right for this delivery"
                multiline
                maxLength={500}
                value={message}
                onChangeText={setMessage}
              />
              <DeliveryField
                label="Estimated delivery time (minutes)"
                keyboardType="number-pad"
                value={minutes}
                onChangeText={setMinutes}
              />
              <Text style={s.muted}>
                Agree the delivery fee in TaskHub chat.
              </Text>
              <DeliveryButton
                disabled={disabled}
                onPress={() => {
                  if (
                    message.trim().length < 10 ||
                    message.trim().length > 500 ||
                    !Number.isInteger(Number(minutes)) ||
                    Number(minutes) < 5 ||
                    Number(minutes) > 1440
                  )
                    return setError(
                      "Add an offer message (10–500 characters) and estimated delivery time (5–1,440 minutes).",
                    );
                  void run("apply", {
                    message: message.trim(),
                    estimatedDeliveryMinutes: Number(minutes),
                  });
                }}
              >
                Send offer
              </DeliveryButton>
            </>
          )}
        </View>
      )}
      {rider && delivery.stage === "awaiting_pickup" && (
        <DeliveryButton disabled={disabled} onPress={pickup}>
          Confirm pickup
        </DeliveryButton>
      )}
      {rider && delivery.stage === "in_transit" && (
        <View style={s.section}>
          <Text style={s.muted}>
            {sharing.backgroundEnabled
              ? "Keep mobile data and location on until delivery. Do not force-close TaskHub."
              : "Allow background location to keep sharing when you open Google Maps or lock your phone. Otherwise, keep TaskHub open during delivery."}
          </Text>
          {sharing.error && <Text style={s.error}>{sharing.error}</Text>}
          <DeliveryButton outline onPress={sharing.enable}>
            Enable live location
          </DeliveryButton>
          {Platform.OS !== "web" && !sharing.backgroundEnabled && (
            <DeliveryButton outline onPress={sharing.needsSettings ? () => Linking.openSettings() : sharing.enableBackground}>
              {sharing.needsSettings ? "Open location settings" : "Allow background tracking"}
            </DeliveryButton>
          )}
          <DeliveryButton disabled={disabled} onPress={async () => { if (await run("delivered")) await sharing.finish(id); }}>
            Mark delivered
          </DeliveryButton>
        </View>
      )}
      {!rider && delivery.stage === "awaiting_delivery_confirmation" && (
        <DeliveryButton
          disabled={disabled}
          onPress={() => run("confirm-delivery")}
        >
          Confirm delivery received
        </DeliveryButton>
      )}
      {paymentCode && (
        <View style={[s.card, { backgroundColor: "#edfaf3" }]}>
          <Text style={[s.heading, { color: "#0d6639" }]}>
            Share Delivery PIN
          </Text>
          <View style={s.row}>
            {paymentCode.split("").map((digit, index) => (
              <Text
                key={index}
                style={{
                  backgroundColor: "white",
                  borderRadius: 2,
                  padding: 8,
                  color: "#0d6639",
                  fontFamily: "Geist_600SemiBold",
                  fontSize: 20,
                }}
              >
                {digit}
              </Text>
            ))}
          </View>
          <Text style={s.muted}>
            Give this six-digit code to your rider only after receiving your
            parcel.
          </Text>
          <DeliveryButton
            outline
            onPress={() => {
              void Share.share({
                message: `Your TaskHub delivery payment code is ${paymentCode}.`,
              }).catch(() =>
                setError("Could not open sharing. Please try again."),
              );
            }}
          >
            Share code
          </DeliveryButton>
        </View>
      )}
      {!rider && delivery.stage === "awaiting_payment_code" && !paymentCode && (
        <DeliveryButton outline onPress={() => flow.paymentCode.refetch()}>
          Show payment code
        </DeliveryButton>
      )}
      {rider && delivery.stage === "awaiting_delivery_confirmation" && (
        <Text style={s.muted}>Waiting for the sender to confirm delivery.</Text>
      )}
      {rider && delivery.stage === "awaiting_payment_code" && (
        <View style={s.card}>
          <DeliveryField
            label="Enter payment code"
            keyboardType="number-pad"
            maxLength={6}
            value={code}
            editable={!flow.codeLocked}
            autoComplete="off"
            onChangeText={(value) => setCode(value.replace(/\D/g, ""))}
          />
          <Text style={s.muted}>
            Ask the sender for the code after they receive the parcel.
          </Text>
          {flow.codeLocked && (
            <Text style={s.error}>
              Too many attempts. Please wait 30 minutes before trying again.
            </Text>
          )}
          <DeliveryButton
            disabled={disabled || flow.codeLocked || code.length !== 6}
            onPress={async () => {
              if (await run("payment-code", { code })) setCode("");
            }}
          >
            Receive payment
          </DeliveryButton>
        </View>
      )}
      {!rider && delivery.stage === "completed" && (
        <View style={s.card}>
          <Text style={s.heading}>Rate your rider</Text>
          {rated ? (
            <Text style={s.muted}>Thank you for your review.</Text>
          ) : (
            <>
              <View style={s.row}>
                {[1, 2, 3, 4, 5].map((value) => (
                  <Pressable
                    key={value}
                    accessibilityLabel={`${value} stars`}
                    onPress={() => setRating(value)}
                    style={{ padding: 8 }}
                  >
                    <Text
                      style={{
                        color: value <= rating ? "#e9ad03" : "#78788c",
                        fontSize: 24,
                      }}
                    >
                      ★
                    </Text>
                  </Pressable>
                ))}
              </View>
              <DeliveryButton
                disabled={disabled}
                onPress={async () => {
                  setLocalBusy(true);
                  try {
                    await api.post(`/api/tasks/${id}/rate`, { rating });
                    setRated(true);
                  } catch (error) {
                    setError(
                      error instanceof Error
                        ? error.message
                        : "Could not save rating.",
                    );
                  } finally {
                    setLocalBusy(false);
                  }
                }}
              >
                Submit rating
              </DeliveryButton>
            </>
          )}
        </View>
      )}
      {delivery.timeline && (
        <View style={s.section}>
          <Text style={s.heading}>Delivery Updates</Text>
          {(
            [
              ["postedAt", "Delivery posted"],
              ["acceptedAt", "Offer accepted"],
              ["startedAt", "Payment secured"],
              ["pickedUpAt", "Parcel picked up"],
              ["riderDeliveredAt", "Delivered"],
              ["userConfirmedAt", "Delivery confirmed"],
              ["settledAt", "Payment received"],
            ] as const
          ).map(
            ([key, label]) =>
              delivery.timeline?.[key] && (
                <View style={s.row} key={key}>
                  <Text style={s.brand}>✓</Text>
                  <View style={{ gap: 4 }}>
                    <Text style={s.text}>{label}</Text>
                    <Text style={s.muted}>
                      {new Date(delivery.timeline[key]!).toLocaleString()}
                    </Text>
                  </View>
                </View>
              ),
          )}
        </View>
      )}
      {!rider && !["completed", "cancelled"].includes(delivery.stage) && (
        <DeliveryButton
          outline
          disabled={disabled}
          onPress={() =>
            Alert.alert(
              "Cancel delivery?",
              "Before pickup, any held delivery fee will be refunded.",
              [
                { text: "Keep delivery", style: "cancel" },
                {
                  text: "Cancel delivery",
                  style: "destructive",
                  onPress: () => {
                    void run("cancel");
                  },
                },
              ],
            )
          }
        >
          Cancel delivery
        </DeliveryButton>
      )}
      <DeliveryButton outline onPress={() => router.push("/help-support")}>
        Contact support
      </DeliveryButton>
      <Modal
        visible={!!preview}
        transparent
        animationType="fade"
        onRequestClose={() => !busy && setPreview(null)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            backgroundColor: "rgba(17,17,34,0.4)",
            padding: 24,
          }}
        >
          <View accessibilityViewIsModal style={s.card}>
            <Text style={s.title}>Start task</Text>
            <Text style={s.text}>{preview?.confirmationText}</Text>
            {error && (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            )}
            <Text style={s.title}>₦{preview?.fee.toLocaleString()}</Text>
            <DeliveryButton
              outline
              disabled={busy}
              onPress={() => {
                setPrice(String(preview?.fee || delivery.price));
                setPreview(null);
                setEditingPrice(true);
              }}
            >
              Edit price
            </DeliveryButton>
            <DeliveryButton
              disabled={busy}
              onPress={() =>
                preview && run("start", { confirmedFee: preview.fee })
              }
            >
              Start task
            </DeliveryButton>
          </View>
        </View>
      </Modal>
    </DeliveryShell>
  );
}
