import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { logisticsApi } from "@/lib/api/logistics";
import { DeliveryButton } from "./ui";
export function LogisticsEntry({ post = false }: { post?: boolean }) {
  const router = useRouter();
  const config = useQuery({
    queryKey: ["logistics-config"],
    queryFn: ({ signal }) => logisticsApi.config(signal),
    staleTime: 60_000,
    retry: false,
  });
  if (post ? config.data?.available !== true : config.data === undefined)
    return null;
  return (
    <DeliveryButton
      outline
      onPress={() => router.push(post ? "/delivery-post" : "/deliveries")}
    >
      {post ? "Logistics Task" : "Parcel deliveries"}
    </DeliveryButton>
  );
}
