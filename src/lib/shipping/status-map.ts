import type { shipmentStatus } from "@/lib/db/schema";

export type ShipmentStatus = (typeof shipmentStatus.enumValues)[number];

/** Known Shiprocket shipment_status_id values (fallback when the label text is unfamiliar). */
const BY_ID: Record<number, ShipmentStatus> = {
  6: "in_transit",
  7: "delivered",
  8: "cancelled",
  9: "rto_initiated",
  10: "rto_delivered",
  12: "lost",
  17: "out_for_delivery",
  18: "in_transit",
  21: "undelivered",
  42: "in_transit",
};

/**
 * Maps a provider status label (e.g. "IN TRANSIT", "RTO DELIVERED", "OUT FOR DELIVERY") to our
 * shipment status. Order matters: RTO and UNDELIVERED must be checked before DELIVERED.
 */
export function mapProviderStatus(label: string | null | undefined, id?: number | null): ShipmentStatus | null {
  const s = (label ?? "").toUpperCase().replace(/[_-]+/g, " ").trim();
  if (s) {
    if (s.includes("RTO")) {
      if (s.includes("DELIVERED")) return "rto_delivered";
      return "rto_initiated";
    }
    if (s.includes("UNDELIVERED") || s.includes("NDR") || s.includes("FAILED DELIVERY")) return "undelivered";
    if (s.includes("OUT FOR DELIVERY")) return "out_for_delivery";
    if (s === "DELIVERED" || s.startsWith("DELIVERED")) return "delivered";
    if (s.includes("CANCEL")) return "cancelled";
    if (s.includes("LOST") || s.includes("DESTROYED") || s.includes("DAMAGED")) return "lost";
    if (
      s.includes("IN TRANSIT") ||
      s.includes("PICKED UP") ||
      s.includes("SHIPPED") ||
      s.includes("REACHED") ||
      s.includes("DESTINATION HUB") ||
      s.includes("MISROUTED") ||
      s.includes("DELAYED")
    )
      return "in_transit";
    if (s.includes("PICKUP") || s.includes("MANIFEST") || s.includes("OUT FOR PICKUP")) return "pickup_scheduled";
    if (s.includes("AWB")) return "awb_assigned";
  }
  if (id != null && BY_ID[id]) return BY_ID[id];
  return null;
}

/** Status progression rank; events never move a shipment backwards except into RTO/terminal states. */
const RANK: Record<ShipmentStatus, number> = {
  pending: 0,
  failed: 0,
  creating: 1,
  created: 2,
  awb_assigned: 3,
  pickup_scheduled: 4,
  in_transit: 5,
  undelivered: 6,
  out_for_delivery: 6,
  delivered: 9,
  rto_initiated: 7,
  rto_delivered: 10,
  cancelled: 10,
  lost: 10,
};

export function shouldAdvance(current: ShipmentStatus, next: ShipmentStatus) {
  if (current === next) return false;
  if (current === "delivered" || current === "rto_delivered" || current === "cancelled" || current === "lost") return false;
  if (next === "rto_initiated" || next === "rto_delivered" || next === "cancelled" || next === "lost") return true;
  // undelivered <-> out_for_delivery can alternate on re-attempts
  if ((current === "undelivered" && next === "out_for_delivery") || (current === "out_for_delivery" && next === "undelivered"))
    return true;
  if (current === "rto_initiated") return false;
  return RANK[next] > RANK[current];
}

export const SHIPMENT_STATUS_LABEL: Record<ShipmentStatus, string> = {
  pending: "Awaiting packing",
  creating: "Preparing shipment",
  created: "Shipment created",
  awb_assigned: "Courier assigned",
  pickup_scheduled: "Pickup scheduled",
  in_transit: "In transit",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  undelivered: "Delivery attempt failed",
  cancelled: "Shipment cancelled",
  rto_initiated: "Returning to seller",
  rto_delivered: "Returned to seller",
  lost: "Lost in transit",
  failed: "Shipment error",
};
