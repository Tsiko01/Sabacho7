import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { dayKey } from "@/lib/admin/analytics";

export type BookingStatus = "pending" | "confirmed" | "cancelled";
export const BOOKING_STATUSES: BookingStatus[] = ["pending", "confirmed", "cancelled"];
export type Booking = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  booking_date: string;
  booking_time: string | null;
  guests: number;
  experience: string | null;
  message: string | null;
  status: string;
  language: string | null;
  created_at: string;
  updated_at: string;
};

export const EXPERIENCE_LABEL: Record<string, string> = {
  wine: "Wine Tasting",
  supra: "Georgian Supra",
  private: "Private Evening",
};
export const experienceLabel = (e: string | null) =>
  e ? (EXPERIENCE_LABEL[e] ?? e) : "Not specified";

/** All bookings (a winery's booking volume is small; one request feeds every booking view). */
export const bookingsQuery = queryOptions({
  queryKey: ["admin-bookings"],
  queryFn: async (): Promise<Booking[]> => {
    const { data, error } = await supabase
      .from("bookings")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as unknown as Booking[];
  },
  staleTime: 30_000,
});

/**
 * Status change — keeps the existing behaviour of notifying the guest by e-mail (best effort).
 * Returns whether the e-mail function actually accepted the request, so the UI never claims a
 * notification that was not sent (e.g. while `send-booking-email` is not deployed).
 */
export async function updateBookingStatus(
  id: string,
  status: BookingStatus,
): Promise<{ emailed: boolean }> {
  const { error } = await supabase.from("bookings").update({ status }).eq("id", id);
  if (error) throw error;
  try {
    const res = await supabase.functions.invoke("send-booking-email", {
      body: { booking_id: id, kind: status },
    });
    return { emailed: !res.error };
  } catch {
    return { emailed: false }; // e-mail is best-effort, as before
  }
}

export async function deleteBooking(id: string) {
  const { error } = await supabase.from("bookings").delete().eq("id", id);
  if (error) throw error;
}

export function inRange(iso: string, from: Date, to: Date) {
  const t = new Date(iso).getTime();
  return t >= from.getTime() && t < to.getTime();
}

export function countByStatus(list: Booking[]) {
  const c: Record<BookingStatus, number> = { pending: 0, confirmed: 0, cancelled: 0 };
  for (const b of list) if (b.status in c) c[b.status as BookingStatus]++;
  return c;
}

/** Requests per local day (by when they were made), split by status. */
export function bookingsByDay(list: Booking[]) {
  const map = new Map<
    string,
    { requests: number; confirmed: number; cancelled: number; pending: number }
  >();
  for (const b of list) {
    const k = dayKey(new Date(b.created_at));
    const row = map.get(k) ?? { requests: 0, confirmed: 0, cancelled: 0, pending: 0 };
    row.requests++;
    if (b.status === "confirmed" || b.status === "cancelled" || b.status === "pending")
      row[b.status]++;
    map.set(k, row);
  }
  return map;
}

export function experienceCounts(list: Booking[]) {
  const map = new Map<string, { requests: number; guests: number }>();
  for (const b of list) {
    const k = b.experience ?? "unspecified";
    const row = map.get(k) ?? { requests: 0, guests: 0 };
    row.requests++;
    row.guests += b.guests ?? 0;
    map.set(k, row);
  }
  return [...map.entries()]
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => b.requests - a.requests);
}

export function toCsv(list: Booking[]): string {
  const cols: (keyof Booking)[] = [
    "created_at",
    "status",
    "name",
    "email",
    "phone",
    "booking_date",
    "booking_time",
    "guests",
    "experience",
    "language",
    "message",
  ];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [cols.join(","), ...list.map((b) => cols.map((c) => esc(b[c])).join(","))].join("\n");
}
