// 일반 서버 모듈 — 서버 액션 아님(보안-6). 클라이언트용은 *-actions.ts
import { deleteBookingEvents } from "@/lib/event-records-cleanup";
import { nfc } from "@/lib/nfc";
import { errorSummary } from "@/lib/log-safe";
import { googleErrorSummary } from "@/lib/google-error";
import { revalidatePath } from "next/cache";
import { guestBookingsSince } from "@/lib/email-lookup";
import { changeBookingListState, type BookingListChange } from "@/lib/booking-list-state";
import { removeBookingCalendarEvent } from "@/lib/booking-calendar";
import { getAdminClient } from "@/lib/supabase";
import { getSession } from "@/lib/auth";
import { getUserId, requireUserId } from "@/lib/db";
import { logBookingEvent } from "@/lib/booking-events";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { getAuthenticatedCalendar } from "@/lib/google";
import { computeAutoAvailability } from "@/lib/slot-availability";
import type { WorkingHours, AutoSlotOption } from "@/lib/slot-availability";

export type SlotType = "1on1" | "companion" | "group";
export type LocationType = "online" | "in_person" | "phone";
export type SlotMode = "manual" | "auto";

export type PricingModel = "fixed" | "auction";

export type TimeSlot = {
  id: string;
  host_id: string;
  slug: string;
  title: string;
  description: string | null;
  duration_min: number;
  price_cents: number;
  currency: string;
  capacity: number;
  slot_type: SlotType;
  location_type: LocationType | null;
  location_detail: string | null;
  /** Candidate meeting locations the guest can pick from. When
   * singular the UI hides the picker and uses this location
   * automatically for travel-buffer matching. */
  locations: string[];
  active: boolean;
  mode: SlotMode;
  working_hours: WorkingHours;
  slot_interval_min: number;
  min_notice_hours: number;
  max_advance_days: number;
  buffer_min: number;
  pricing_model: PricingModel;
  reserve_price_cents: number | null;
  auction_ends_at: string | null;
  current_high_bid_cents: number | null;
  current_high_bidder_id: string | null;
  calendar_id: string | null;
  valid_from: string | null;
  valid_until: string | null;
  auto_approve: boolean;
  payment_method: "online" | "offline";
  image_urls: string[];
  show_on_feed: boolean;
  created_at: string;
};

export type Availability = {
  id: string;
  slot_id: string;
  start_at: string;
  capacity: number;
  booked_count: number;
};

export type SlotInput = {
  title: string;
  description?: string | null;
  duration_min: number;
  price_cents: number;
  capacity: number;
  slot_type: SlotType;
  location_type?: LocationType | null;
  location_detail?: string | null;
  locations?: string[];
  active?: boolean;
  mode?: SlotMode;
  working_hours?: WorkingHours;
  slot_interval_min?: number;
  min_notice_hours?: number;
  max_advance_days?: number;
  buffer_min?: number;
  /** ISO datetime strings for initial availability windows (manual mode only) */
  availability_starts?: string[];
  pricing_model?: PricingModel;
  reserve_price_cents?: number | null;
  auction_ends_at?: string | null;
  calendar_id?: string | null;
  valid_from?: string | null;
  valid_until?: string | null;
  auto_approve?: boolean;
  payment_method?: "online" | "offline";
  image_urls?: string[];
  show_on_feed?: boolean;
};

function normalizeLocationList(list: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const v = (raw ?? "").trim();
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function slugify(title: string) {
  const base = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9가-힣]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || "slot"}-${suffix}`;
}

export async function listMySlots(): Promise<TimeSlot[]> {
  const userId = await requireUserId();
  const db = getAdminClient();
  const { data } = await db
    .from("time_slots")
    .select("*")
    .eq("host_id", userId)
    .is("archived_at", null) // 보관한 링크는 목록에서 뺀다(예약 기록은 그대로)
    .order("created_at", { ascending: false });
  return (data ?? []) as TimeSlot[];
}

export async function listPublicSlotsByUsername(username: string): Promise<TimeSlot[]> {
  const db = getAdminClient();
  const { data: user } = await db
    .from("users")
    .select("id")
    .eq("username", username)
    .single();
  if (!user) return [];

  const { data } = await db
    .from("time_slots")
    .select("*")
    .eq("host_id", user.id)
    .eq("active", true)
    .order("created_at", { ascending: false });
  const slots = (data ?? []) as TimeSlot[];

  // 시간을 직접 고르는(수동) 슬롯은 앞으로 남은 시간이 하나도 없으면 공개 페이지에서
  // 뺀다 — 눌렀는데 "예약 가능한 시간이 없어요"만 나오는 막다른 길이 된다.
  const manualIds = slots
    .filter((s) => s.mode !== "auto" && s.pricing_model !== "auction")
    .map((s) => s.id);
  if (manualIds.length === 0) return slots;
  const { data: avail } = await db
    .from("slot_availabilities")
    .select("slot_id, capacity, booked_count")
    .in("slot_id", manualIds)
    .gte("start_at", new Date().toISOString());
  const open = new Set(
    ((avail ?? []) as Array<{ slot_id: string; capacity: number; booked_count: number }>)
      .filter((a) => a.booked_count < a.capacity)
      .map((a) => a.slot_id),
  );
  return slots.filter((s) => !manualIds.includes(s.id) || open.has(s.id));
}

export async function getSlotBySlug(
  username: string,
  slug: string,
): Promise<{
  slot: TimeSlot;
  host: { username: string; display_name: string | null; avatar_url: string | null };
} | null> {
  const db = getAdminClient();
  const { data: user } = await db
    .from("users")
    .select("id, username, display_name, avatar_url")
    .eq("username", username)
    .single();
  if (!user) return null;

  const decoded = safeDecode(slug);
  const { data: slot } = await db
    .from("time_slots")
    .select("*")
    .eq("host_id", user.id)
    .eq("slug", decoded)
    .is("archived_at", null) // 보관한 링크는 열리지 않는다
    .maybeSingle();
  if (!slot) return null;

  return {
    slot: slot as TimeSlot,
    host: {
      username: user.username as string,
      display_name: user.display_name as string | null,
      avatar_url: (user.avatar_url as string | null) ?? null,
    },
  };
}

export type BookableOption = {
  /** For manual slots: availability row id. For auto: null. */
  availability_id: string | null;
  start_at: string;
  end_at: string;
  remaining: number;
  /** 호스트가 닫은 시간 — includeClosed 일 때만 담겨 온다. */
  closed?: boolean;
};

/** 호스트가 닫은 앞으로의 시작 시각(ms) 집합 */
async function closedStartTimes(slotId: string): Promise<Set<number>> {
  const { data } = await getAdminClient()
    .from("slot_closed_times")
    .select("start_at")
    .eq("slot_id", slotId)
    .gte("start_at", new Date().toISOString());
  return new Set(((data ?? []) as { start_at: string }[]).map((r) => new Date(r.start_at).getTime()));
}

/**
 * 예약 가능한 시간. 호스트가 닫은 시간은 빼고 돌려주며,
 * includeClosed(호스트 본인 화면)면 빼지 않고 closed 로 표시한다.
 */
export async function getBookableOptions(
  slot: TimeSlot,
  /** When the slot offers multiple locations, the guest's pick drives
   * which times are bookable. Defaults to the slot's first location. */
  pickedLocation?: string | null,
  opts: { includeClosed?: boolean } = {},
): Promise<BookableOption[]> {
  const [options, closed] = await Promise.all([
    computeBookableOptions(slot, pickedLocation),
    closedStartTimes(slot.id),
  ]);
  if (closed.size === 0) return options;
  const isClosed = (o: BookableOption) => closed.has(new Date(o.start_at).getTime());
  return opts.includeClosed
    ? options.map((o) => (isClosed(o) ? { ...o, closed: true } : o))
    : options.filter((o) => !isClosed(o));
}

/** 호스트가 예약 링크의 한 시간을 닫는다(게스트에게 숨김). */
export async function closeSlotTime(slotId: string, startAt: string) {
  const userId = await requireUserId();
  const db = getAdminClient();
  const { data: slot } = await db.from("time_slots").select("host_id").eq("id", slotId).single();
  if (!slot || slot.host_id !== userId) return { error: "권한 없음" };
  const t = new Date(startAt);
  if (Number.isNaN(t.getTime())) return { error: "시간이 올바르지 않아요." };
  const { error } = await db
    .from("slot_closed_times")
    .upsert({ slot_id: slotId, start_at: t.toISOString() }, { onConflict: "slot_id,start_at" });
  if (error) return { error: "시간을 닫지 못했어요." };
  revalidatePath("/", "layout");
  return { success: true };
}

/** 닫았던 시간을 다시 연다. */
export async function reopenSlotTime(slotId: string, startAt: string) {
  const userId = await requireUserId();
  const db = getAdminClient();
  const { data: slot } = await db.from("time_slots").select("host_id").eq("id", slotId).single();
  if (!slot || slot.host_id !== userId) return { error: "권한 없음" };
  const t = new Date(startAt);
  if (Number.isNaN(t.getTime())) return { error: "시간이 올바르지 않아요." };
  const { error } = await db
    .from("slot_closed_times")
    .delete()
    .eq("slot_id", slotId)
    .eq("start_at", t.toISOString());
  if (error) return { error: "다시 열지 못했어요." };
  revalidatePath("/", "layout");
  return { success: true };
}

async function computeBookableOptions(
  slot: TimeSlot,
  pickedLocation?: string | null,
): Promise<BookableOption[]> {
  const from = slot.valid_from ? new Date(slot.valid_from).getTime() : null;
  const until = slot.valid_until ? new Date(slot.valid_until).getTime() : null;
  const withinWindow = (iso: string) => {
    const t = new Date(iso).getTime();
    if (from !== null && t < from) return false;
    if (until !== null && t > until) return false;
    return true;
  };

  if (slot.mode === "auto") {
    // When valid_until is set, extend the horizon to cover the full
    // validity period instead of being capped by max_advance_days.
    let effectiveMaxDays = slot.max_advance_days;
    if (until !== null) {
      const daysToEnd = Math.ceil((until - Date.now()) / 86_400_000);
      effectiveMaxDays = Math.max(effectiveMaxDays, Math.min(daysToEnd, 365));
    }
    const resolvedLocation =
      pickedLocation ??
      (slot.locations && slot.locations.length > 0
        ? slot.locations[0]
        : slot.location_detail ?? null);
    const opts = await computeAutoAvailability(slot.host_id, {
      duration_min: slot.duration_min,
      slot_interval_min: slot.slot_interval_min,
      working_hours: slot.working_hours ?? {},
      min_notice_hours: slot.min_notice_hours,
      max_advance_days: effectiveMaxDays,
      buffer_min: slot.buffer_min,
      slot_title: slot.title ?? null,
      slot_location: resolvedLocation,
      slot_id: slot.id,
      capacity: slot.capacity ?? 1,
    });
    return opts
      .filter((o: AutoSlotOption) => withinWindow(o.start_at))
      .map((o: AutoSlotOption) => ({
        availability_id: null,
        start_at: o.start_at,
        end_at: o.end_at,
        remaining: o.remaining,
      }));
  }

  const avails = await getUpcomingAvailabilities(slot.id);
  return avails
    .filter((a) => a.booked_count < a.capacity)
    .filter((a) => withinWindow(a.start_at))
    .map((a) => ({
      availability_id: a.id,
      start_at: a.start_at,
      end_at: new Date(
        new Date(a.start_at).getTime() + slot.duration_min * 60_000,
      ).toISOString(),
      remaining: a.capacity - a.booked_count,
    }));
}

export async function getUpcomingAvailabilities(slotId: string): Promise<Availability[]> {
  const db = getAdminClient();
  const nowIso = new Date().toISOString();
  const { data } = await db
    .from("slot_availabilities")
    .select("*")
    .eq("slot_id", slotId)
    .gte("start_at", nowIso)
    .order("start_at", { ascending: true });
  return (data ?? []) as Availability[];
}

export async function createSlot(input: SlotInput) {
  const userId = await requireUserId();
  const db = getAdminClient();

  // Validate or resolve target calendar.
  let calendarId = input.calendar_id ?? null;
  let calendarVisibility: string | null = null;
  if (calendarId) {
    const { data: cal } = await db
      .from("calendars")
      .select("user_id, visibility")
      .eq("id", calendarId)
      .single();
    if (!cal || cal.user_id !== userId) {
      return { error: "선택한 캘린더에 권한이 없어요." };
    }
    calendarVisibility = cal.visibility as string;
  } else {
    const { data: def } = await db
      .from("calendars")
      .select("id, visibility")
      .eq("user_id", userId)
      .eq("is_default", true)
      .maybeSingle();
    calendarId = def?.id ?? null;
    calendarVisibility = (def?.visibility as string) ?? null;
  }

  // (예전엔 유료 슬롯에 공개 캘린더를 요구했다. 슬롯은 캘린더 공개 여부와 상관없이
  //  공개 페이지에 나오므로 의미가 없고, 코치가 일정 전체를 공개해야 하는 부작용만
  //  있어 없앴다 — 캘린더는 기본 비공개로 둔다.)
  void calendarVisibility;

  const slug = slugify(input.title);
  const { data: slot, error } = await db
    .from("time_slots")
    .insert({
      host_id: userId,
      slug,
      title: nfc(input.title),
      description: input.description ?? null,
      duration_min: input.duration_min,
      price_cents: input.price_cents,
      capacity: input.capacity,
      slot_type: input.slot_type,
      location_type: input.location_type ?? null,
      location_detail:
        input.location_detail ??
        (input.locations && input.locations.length > 0
          ? input.locations[0]
          : null),
      locations: normalizeLocationList(
        input.locations ?? (input.location_detail ? [input.location_detail] : []),
      ),
      active: input.active ?? true,
      mode: input.mode ?? "manual",
      working_hours: input.working_hours ?? {},
      slot_interval_min: input.slot_interval_min ?? 30,
      min_notice_hours: input.min_notice_hours ?? 4,
      max_advance_days: input.max_advance_days ?? 30,
      buffer_min: input.buffer_min ?? 0,
      pricing_model: input.pricing_model ?? "fixed",
      reserve_price_cents: input.reserve_price_cents ?? null,
      auction_ends_at: input.auction_ends_at ?? null,
      calendar_id: calendarId,
      valid_from: input.valid_from ?? null,
      valid_until: input.valid_until ?? null,
      auto_approve: input.auto_approve ?? true,
      payment_method: input.payment_method ?? "offline",
      image_urls: input.image_urls ?? [],
      show_on_feed: input.show_on_feed ?? true,
    })
    .select()
    .single();

  if (error || !slot) return { error: "예약 링크를 만들지 못했어요." };

  if (input.availability_starts && input.availability_starts.length > 0) {
    const rows = input.availability_starts.map((start_at) => ({
      slot_id: slot.id as string,
      start_at,
      capacity: input.capacity,
    }));
    await db.from("slot_availabilities").insert(rows);
  }

  // 팔로워에게 새 슬롯 알림 — 예약을 트리거하는 핵심 신호 (실패해도 생성은 유효).
  try {
    await notifyFollowersOfNewSlot(
      userId,
      slot.title as string,
      slot.slug as string,
    );
  } catch (err) {
    console.error("notifyFollowersOfNewSlot", errorSummary(err));
  }

  revalidatePath("/", "layout");
  return { success: true, slug: slot.slug as string, id: slot.id as string };
}

/** 새 타임슬롯을 열면 팔로워(최대 200명)에게 인앱 알림을 보낸다. */
async function notifyFollowersOfNewSlot(
  hostId: string,
  slotTitle: string,
  slug: string,
) {
  const db = getAdminClient();
  const { data: host } = await db
    .from("users")
    .select("username, display_name")
    .eq("id", hostId)
    .single();
  if (!host) return;
  const { data: followers } = await db
    .from("follows")
    .select("follower_id")
    .eq("following_id", hostId)
    .limit(200);
  if (!followers || followers.length === 0) return;

  const label = (host.display_name as string | null) || (host.username as string);
  const { createNotification } = await import("@/lib/notifications");
  await Promise.all(
    followers.map((f) =>
      createNotification({
        userId: f.follower_id as string,
        type: "new_slot",
        title: `${label}님이 '${slotTitle}' 예약 링크를 열었어요`,
        body: "지금 예약할 수 있어요",
        link: `/${host.username}/s/${slug}`,
        actorId: hostId,
      }),
    ),
  );
}

export async function updateSlot(id: string, patch: Partial<SlotInput>) {
  const userId = await requireUserId();
  const db = getAdminClient();
  const updateData: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  const fields: (keyof SlotInput)[] = [
    "title",
    "description",
    "duration_min",
    "price_cents",
    "capacity",
    "slot_type",
    "location_type",
    "location_detail",
    "active",
    "mode",
    "working_hours",
    "slot_interval_min",
    "min_notice_hours",
    "max_advance_days",
    "buffer_min",
    "calendar_id",
    "valid_from",
    "valid_until",
    "auto_approve",
    "payment_method",
    "image_urls",
    "show_on_feed",
  ];
  for (const f of fields) {
    if (patch[f] !== undefined) updateData[f] = patch[f];
  }
  if (typeof updateData.title === "string") updateData.title = nfc(updateData.title);
  // 예약이 들어오면 이 캘린더에 일정이 생긴다 — 내 캘린더만(보안-7, createSlot 과 같은 규칙)
  if (typeof updateData.calendar_id === "string" && updateData.calendar_id) {
    const { data: cal } = await db
      .from("calendars")
      .select("user_id")
      .eq("id", updateData.calendar_id)
      .maybeSingle();
    if (!cal || cal.user_id !== userId) return { error: "선택한 캘린더에 권한이 없어요." };
  }
  if (patch.locations !== undefined) {
    const normalized = normalizeLocationList(patch.locations);
    updateData.locations = normalized;
    // Keep location_detail in sync (first element) for legacy display.
    if (patch.location_detail === undefined) {
      updateData.location_detail = normalized[0] ?? null;
    }
  }
  // 사진을 바꾸면 빠진 옛 사진 파일을 지운다(⑨) — 바꾸기 전 목록을 먼저 읽어 둔다
  const prevImages = patch.image_urls !== undefined
    ? (((await db.from("time_slots").select("image_urls").eq("id", id).eq("host_id", userId).maybeSingle()).data?.image_urls as string[] | null) ?? [])
    : [];
  const { data: updated, error } = await db
    .from("time_slots")
    .update(updateData)
    .eq("id", id)
    .eq("host_id", userId)
    .is("archived_at", null) // 보관한 링크는 다시 켜거나 고치지 않는다
    .select("id");
  if (error) return { error: "수정 실패" };
  if (!updated?.length) return { error: "예약 링크를 찾을 수 없어요." };
  if (patch.image_urls !== undefined) {
    const kept = new Set(patch.image_urls ?? []);
    const removed = prevImages.filter((u) => !kept.has(u));
    if (removed.length) {
      const { removeSlotImagesIfUnused } = await import("@/lib/storage-cleanup");
      await removeSlotImagesIfUnused(userId, removed);
    }
  }
  revalidatePath("/", "layout");
  return { success: true };
}

/** Duplicate an existing slot (no availabilities copied, title gets "사본"). */
export async function cloneSlot(id: string) {
  const userId = await requireUserId();
  const db = getAdminClient();
  const { data: src } = await db
    .from("time_slots")
    .select("*")
    .eq("id", id)
    .eq("host_id", userId)
    .single();
  if (!src) return { error: "예약 링크를 찾을 수 없어요." };

  const newTitle = `${src.title} (사본)`;
  const slug = slugify(newTitle) + "-" + Math.random().toString(36).slice(2, 6);
  const { data: created, error } = await db
    .from("time_slots")
    .insert({
      host_id: userId,
      slug,
      title: newTitle,
      description: src.description,
      duration_min: src.duration_min,
      price_cents: src.price_cents,
      capacity: src.capacity,
      slot_type: src.slot_type,
      location_type: src.location_type,
      location_detail: src.location_detail,
      locations: normalizeLocationList(src.locations ?? []),
      active: false, // clone starts inactive so user can review before publishing
      mode: src.mode,
      working_hours: src.working_hours ?? {},
      slot_interval_min: src.slot_interval_min,
      min_notice_hours: src.min_notice_hours,
      max_advance_days: src.max_advance_days,
      buffer_min: src.buffer_min,
      pricing_model: "fixed", // auction clones aren't meaningful
      reserve_price_cents: null,
      auction_ends_at: null,
      calendar_id: src.calendar_id,
      valid_from: src.valid_from,
      valid_until: src.valid_until,
      auto_approve: src.auto_approve,
      payment_method: src.payment_method,
      image_urls: src.image_urls ?? [],
      show_on_feed: src.show_on_feed,
    })
    .select("id")
    .single();
  if (error || !created) return { error: "복제에 실패했어요." };
  revalidatePath("/", "layout");
  return { ok: true as const, id: created.id as string };
}

/**
 * Single-click template: creates one ready-to-tweak slot from a named
 * preset. Skips if a slot with the same title already exists so users
 * don't accidentally duplicate.
 */
export async function createSlotFromPreset(
  key: "meeting" | "meal" | "coffee",
): Promise<
  { ok: true; slug: string; id: string } | { skipped: true } | { error: string }
> {
  const userId = await requireUserId();
  const db = getAdminClient();

  // Pick a default calendar (prefer user's flagged default, else any).
  const { data: cal } = await db
    .from("calendars")
    .select("id")
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  const calendarId = (cal?.id as string | undefined) ?? null;

  const preset = buildSlotPreset(key, calendarId);
  if (!preset) return { error: "알 수 없는 템플릿입니다." };

  const { data: existing } = await db
    .from("time_slots")
    .select("id")
    .eq("host_id", userId)
    .eq("title", preset.title)
    .limit(1)
    .maybeSingle();
  if (existing) return { skipped: true };

  const res = await createSlot(preset);
  if (!("success" in res) || !res.success) {
    return { error: ("error" in res && res.error) || "생성 실패" };
  }
  revalidatePath("/", "layout");
  return { ok: true, slug: res.slug, id: res.id };
}

function buildSlotPreset(
  key: "meeting" | "meal" | "coffee",
  calendarId: string | null,
): SlotInput & { title: string } | null {
  const base = {
    price_cents: 0,
    capacity: 1,
    calendar_id: calendarId,
    payment_method: "offline" as const,
    show_on_feed: true,
    active: true,
    mode: "auto" as const,
  };
  if (key === "meeting") {
    return {
      ...base,
      title: "업무 미팅",
      description: "1:1 업무 논의 · 60분. 평일 낮에 받는 공식 미팅.",
      duration_min: 60,
      slot_type: "1on1",
      location_type: "in_person",
      working_hours: {
        mon: [{ start: "10:00", end: "18:00" }],
        tue: [{ start: "10:00", end: "18:00" }],
        wed: [{ start: "10:00", end: "18:00" }],
        thu: [{ start: "10:00", end: "18:00" }],
        fri: [{ start: "10:00", end: "18:00" }],
      },
      slot_interval_min: 30,
      min_notice_hours: 24,
      max_advance_days: 90,
      buffer_min: 15,
      auto_approve: false,
    };
  }
  if (key === "meal") {
    return {
      ...base,
      title: "식사",
      description: "같이 밥 먹으며 나누는 이야기 · 90분. 점심/저녁.",
      duration_min: 90,
      slot_type: "companion",
      location_type: "in_person",
      working_hours: {
        mon: [{ start: "12:00", end: "14:00" }, { start: "18:00", end: "21:00" }],
        tue: [{ start: "12:00", end: "14:00" }, { start: "18:00", end: "21:00" }],
        wed: [{ start: "12:00", end: "14:00" }, { start: "18:00", end: "21:00" }],
        thu: [{ start: "12:00", end: "14:00" }, { start: "18:00", end: "21:00" }],
        fri: [{ start: "12:00", end: "14:00" }, { start: "18:00", end: "21:00" }],
        sat: [{ start: "12:00", end: "14:00" }],
        sun: [{ start: "12:00", end: "14:00" }],
      },
      slot_interval_min: 30,
      min_notice_hours: 12,
      max_advance_days: 30,
      buffer_min: 30,
      auto_approve: false,
    };
  }
  if (key === "coffee") {
    return {
      ...base,
      title: "커피챗",
      description: "가볍게 1시간 대화 · 주말에 편하게.",
      duration_min: 60,
      slot_type: "1on1",
      location_type: "in_person",
      working_hours: {
        sat: [{ start: "10:00", end: "18:00" }],
        sun: [{ start: "10:00", end: "18:00" }],
      },
      slot_interval_min: 60,
      min_notice_hours: 1,
      max_advance_days: 14,
      buffer_min: 10,
      auto_approve: true,
    };
  }
  return null;
}

/** Client helper: re-compute bookable options for the current guest's
 * chosen location. Lets the booking form filter times per location
 * without a full page reload. */
export async function refreshBookableOptions(
  slotId: string,
  pickedLocation: string | null,
): Promise<BookableOption[]> {
  const db = getAdminClient();
  const { data: slot } = await db
    .from("time_slots")
    .select("*")
    .eq("id", slotId)
    .maybeSingle();
  if (!slot) return [];
  // 꺼 둔·보관한 링크의 빈 시간은 주인에게만(보안-8) — 공개 페이지도 꺼진 링크엔 시간을 안 보여 준다
  if (!slot.active || slot.archived_at) {
    const me = await getUserId().catch(() => null);
    if (me !== slot.host_id) return [];
  }
  return getBookableOptions(slot as TimeSlot, pickedLocation);
}

/** 이 예약 링크에 걸린 예약 수(지난·취소 포함). 내 링크가 아니면 null. */
export async function countSlotBookings(id: string): Promise<number | null> {
  const userId = await requireUserId();
  const db = getAdminClient();
  const { data: slot } = await db.from("time_slots").select("id").eq("id", id).eq("host_id", userId).maybeSingle();
  if (!slot) return null;
  const { count, error } = await db.from("bookings").select("id", { count: "exact", head: true }).eq("slot_id", id);
  if (error || count === null) return null;
  return count;
}

/**
 * 예약 링크 삭제 — 예약 기록이 한 건도 없을 때만(CEO 10/26: 예약 데이터는 어떤 경우에도 지우지 않는다).
 * bookings.slot_id 가 ON DELETE CASCADE 라 링크를 지우면 예약까지 사라지므로, 예약이 있으면 거절하고 보관(archiveSlot)을 안내한다.
 */
export async function deleteSlot(id: string) {
  const userId = await requireUserId();
  const db = getAdminClient();
  const bookingCount = await countSlotBookings(id);
  if (bookingCount === null) return { error: "삭제 실패" };
  if (bookingCount > 0) {
    return {
      error: `예약 기록 ${bookingCount}건이 있어 지울 수 없어요. 대신 보관할 수 있어요.`,
      code: "has_bookings" as const,
      bookingCount,
    };
  }
  const { data: gone, error } = await db.from("time_slots").delete().eq("id", id).eq("host_id", userId).select("image_urls");
  if (error) return { error: "삭제 실패" };
  // 지운 링크의 사진 파일(⑨) — 내 다른 링크(복사본)가 같은 사진을 쓰면 남긴다
  const imgs = (gone ?? []).flatMap((r) => (r.image_urls as string[] | null) ?? []);
  if (imgs.length) {
    const { removeSlotImagesIfUnused } = await import("@/lib/storage-cleanup");
    await removeSlotImagesIfUnused(userId, imgs);
  }
  revalidatePath("/", "layout");
  return { success: true };
}

/** 예약 링크 보관 — 비공개로 바꾸고 목록·링크에서 뺀다. 예약 기록·관리 링크·리마인더는 그대로. */
export async function archiveSlot(id: string) {
  const userId = await requireUserId();
  const db = getAdminClient();
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("time_slots")
    .update({ active: false, archived_at: now, updated_at: now })
    .eq("id", id)
    .eq("host_id", userId)
    .is("archived_at", null)
    .select("id");
  if (error) return { error: "보관하지 못했어요." };
  if (!data?.length) return { error: "예약 링크를 찾을 수 없어요." };
  revalidatePath("/", "layout");
  return { success: true };
}

export async function addAvailability(slotId: string, startAt: string, capacity?: number) {
  const userId = await requireUserId();
  const db = getAdminClient();

  // Verify slot ownership and pull capacity default
  const { data: slot } = await db
    .from("time_slots")
    .select("capacity, host_id")
    .eq("id", slotId)
    .single();
  if (!slot || slot.host_id !== userId) return { error: "권한 없음" };

  const { error } = await db.from("slot_availabilities").insert({
    slot_id: slotId,
    start_at: startAt,
    capacity: capacity ?? slot.capacity,
  });
  if (error) return { error: "추가 실패" };
  revalidatePath("/", "layout");
  return { success: true };
}

export async function removeAvailability(availabilityId: string) {
  const userId = await requireUserId();
  const db = getAdminClient();

  const { data: avail } = await db
    .from("slot_availabilities")
    .select("slot_id, slot:time_slots(host_id)")
    .eq("id", availabilityId)
    .single();

  const hostId = (avail?.slot as unknown as { host_id?: string } | null)?.host_id;
  if (!avail || hostId !== userId) return { error: "권한 없음" };

  // 이 시간에 예약 기록이 있으면 지우지 않는다 — bookings.availability_id 가 ON DELETE CASCADE 라 예약까지 사라진다
  const { count, error: countErr } = await db
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("availability_id", availabilityId);
  if (countErr || count === null) return { error: "삭제 실패" };
  if (count > 0) return { error: `이 시간에 예약 기록 ${count}건이 있어 지울 수 없어요.`, code: "has_bookings" as const, bookingCount: count };

  const { error } = await db.from("slot_availabilities").delete().eq("id", availabilityId);
  if (error) return { error: "삭제 실패" };
  revalidatePath("/", "layout");
  return { success: true };
}

/** 계좌이체 예약의 입금 기한 — 예약 후 24시간(세션 시작이 더 이르면 그때까지) */
const PAYMENT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** 예약 요청 횟수 제한(보안-8) */
const BOOKINGS_PER_EMAIL_PER_DAY = 5;
const BOOKINGS_PER_SLOT_PER_HOUR = 20;

export async function bookSlot(args: {
  slotId: string;
  /** Manual mode */
  availabilityId?: string;
  /** Auto mode: ISO start time */
  startAt?: string;
  message?: string;
  guest_name?: string;
  guest_email?: string;
  /** Selected add-on menu ids (must belong to the slot). */
  selected_menu_ids?: string[];
  /** Guest's chosen location when the slot offers multiple. */
  selected_location?: string | null;
  /** 방문 흐름 집계 출처 — 앱 API 는 "ios" (개선-32) */
  funnelSource?: "web" | "ios";
  /** 방문 출처(공유 카드 ?via=card) — 정해 둔 값만 */
  funnelVia?: string | null;
  /** 방문 출처 범주(웹, 1.8.0) — 정해 둔 범주 이름만 */
  funnelRef?: string | null;
}) {
  const session = await getSession();
  const guestId = await getUserId();

  if (!session && !(args.guest_name && args.guest_email)) {
    return { error: "로그인하거나 이름/이메일을 입력해주세요." };
  }

  // Throttle the (session-less) guest booking path so it can't be scripted to
  // flood a host's inbox / outbound email. Keyed by identity when we have one,
  // else by the guest email, plus the caller IP (handled inside clientKey).
  const rl = rateLimit(
    clientKey("book", session?.username ?? args.guest_email ?? ""),
    8,
    5 * 60_000,
  );
  if (!rl.ok) {
    return { error: `예약 요청이 너무 많아요. ${rl.retryAfter}초 후 다시 시도해주세요.` };
  }

  const db = getAdminClient();

  const { data: slot } = await db
    .from("time_slots")
    .select(
      "id, host_id, duration_min, active, mode, pricing_model, price_cents, title, location_detail, locations, working_hours, slot_interval_min, min_notice_hours, max_advance_days, buffer_min, capacity, calendar_id, valid_from, valid_until, auto_approve",
    )
    .eq("id", args.slotId)
    .single();
  if (!slot || !slot.active) return { error: "지금은 예약할 수 없는 링크예요." };
  // 자기 예약 링크는 예약할 수 없다 — 화면(iOS 는 시간 닫기, 웹은 주인 미리보기)뿐 아니라 서버에서도(PO 11/21)
  if (guestId && guestId === slot.host_id) return { error: "내 예약 링크는 예약할 수 없어요." };
  // 남의 주소로 메일 폭탄·호스트 받은편지함 도배 막기(보안-8) — DB 로 세서 서버가 여러 대여도 지켜진다
  {
    const email = (args.guest_email ?? "").trim().toLowerCase();
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return { error: "이메일 형식이 올바르지 않아요." };
    }
    if (typeof args.message === "string" && args.message.length > 2000) {
      return { error: "메시지는 2000자까지 쓸 수 있어요." };
    }
    const dayAgo = new Date(Date.now() - 24 * 3600_000).toISOString();
    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const [perEmail, perSlot] = await Promise.all([
      email
        ? guestBookingsSince(email, dayAgo).then((count) => ({ count }))
        : Promise.resolve({ count: 0 }),
      db.from("bookings").select("id", { count: "exact", head: true }).eq("slot_id", slot.id).gte("created_at", hourAgo),
    ]);
    if ((perEmail.count ?? 0) >= BOOKINGS_PER_EMAIL_PER_DAY) {
      return { error: "이 이메일로는 오늘 더 예약할 수 없어요. 내일 다시 시도해 주세요." };
    }
    if ((perSlot.count ?? 0) >= BOOKINGS_PER_SLOT_PER_HOUR) {
      return { error: "지금 이 링크에 예약이 몰려 있어요. 잠시 뒤 다시 시도해 주세요." };
    }
  }
  if (slot.pricing_model === "auction") {
    return { error: "경매 방식 예약 링크는 입찰로 거래돼요." };
  }

  const windowFrom = slot.valid_from
    ? new Date(slot.valid_from as string).getTime()
    : null;
  const windowUntil = slot.valid_until
    ? new Date(slot.valid_until as string).getTime()
    : null;

  let startAt: Date;
  let availabilityId: string | null = null;

  if (slot.mode === "auto") {
    if (!args.startAt) return { error: "시간을 선택해주세요." };
    startAt = new Date(args.startAt);

    // Re-validate against current free/busy and working hours.
    let bookMaxDays = slot.max_advance_days as number;
    if (windowUntil !== null) {
      const d = Math.ceil((windowUntil - Date.now()) / 86_400_000);
      bookMaxDays = Math.max(bookMaxDays, Math.min(d, 365));
    }
    const locList = ((slot.locations as string[] | null) ?? []).filter(
      (s) => !!s,
    );
    const pickedLoc =
      (args.selected_location ?? "").trim() ||
      locList[0] ||
      (slot.location_detail as string | null) ||
      null;
    if (locList.length > 1 && args.selected_location) {
      if (!locList.some((l) => l.toLowerCase() === pickedLoc?.toLowerCase())) {
        return { error: "이 예약 링크에서 고를 수 있는 위치가 아니에요." };
      }
    }
    const options = await computeAutoAvailability(slot.host_id as string, {
      duration_min: slot.duration_min as number,
      slot_interval_min: slot.slot_interval_min as number,
      working_hours: (slot.working_hours ?? {}) as WorkingHours,
      min_notice_hours: slot.min_notice_hours as number,
      max_advance_days: bookMaxDays,
      buffer_min: slot.buffer_min as number,
      slot_title: (slot.title as string | null) ?? null,
      slot_location: pickedLoc,
      slot_id: slot.id as string,
      capacity: (slot.capacity as number | null) ?? 1,
    });
    const ok = options.some(
      (o) => new Date(o.start_at).getTime() === startAt.getTime(),
    );
    if (!ok) return { error: "이미 지나갔거나 잡을 수 없는 시간입니다." };
    const t = startAt.getTime();
    if (windowFrom !== null && t < windowFrom)
      return { error: "아직 예약 가능한 기간이 아니에요." };
    if (windowUntil !== null && t > windowUntil)
      return { error: "예약 가능한 기간이 끝났어요." };
  } else {
    if (!args.availabilityId) return { error: "시간을 선택해주세요." };
    const { data: avail } = await db
      .from("slot_availabilities")
      .select("id, slot_id, start_at, capacity, booked_count")
      .eq("id", args.availabilityId)
      .single();
    if (!avail) return { error: "시간을 찾을 수 없습니다." };
    if ((avail.booked_count as number) >= (avail.capacity as number)) {
      return { error: "이미 마감된 시간입니다." };
    }
    if (avail.slot_id !== slot.id) return { error: "잘못된 요청입니다." };
    startAt = new Date(avail.start_at as string);
    availabilityId = avail.id as string;
    const t = startAt.getTime();
    if (windowFrom !== null && t < windowFrom)
      return { error: "아직 예약 가능한 기간이 아니에요." };
    if (windowUntil !== null && t > windowUntil)
      return { error: "예약 가능한 기간이 끝났어요." };
  }

  // 호스트가 닫은 시간은 예약할 수 없다.
  if ((await closedStartTimes(slot.id as string)).has(startAt.getTime())) {
    return { error: "이미 지나갔거나 잡을 수 없는 시간입니다." };
  }

  const endAt = new Date(startAt.getTime() + (slot.duration_min as number) * 60_000);

  // Sanitize selected menu ids to those actually attached to this slot.
  let validMenuIds: string[] = [];
  if (args.selected_menu_ids && args.selected_menu_ids.length > 0) {
    const { data: slotMenuRows } = await db
      .from("slot_menus")
      .select("menu_id")
      .eq("slot_id", slot.id);
    const attached = new Set(
      ((slotMenuRows ?? []) as { menu_id: string }[]).map((r) => r.menu_id),
    );
    validMenuIds = args.selected_menu_ids.filter((m) => attached.has(m));
  }

  // 유료 슬롯이고 호스트가 결제 안내(계좌·송금 링크)를 적어 두었으면 계좌이체 흐름:
  // 입금 확인 전까지는 '입금 대기'(pending)로 두고, 기한이 지나면 cron 이 취소한다.
  // 결제 안내가 비어 있으면 자동 승인이어도 '승인 대기'로 받는다 — 돈을 받기 전에 확정되지 않게 (개선-38)
  const { data: hostPay } = await db
    .from("users")
    .select("payment_instructions")
    .eq("id", slot.host_id)
    .single();
  const paymentInstructions =
    ((hostPay as { payment_instructions: string | null } | null)?.payment_instructions ?? "").trim() || null;
  const { decideBookingStatus } = await import("@/lib/booking-status");
  const { awaitingPayment, paymentInstructionsMissing, autoApprove, status: initialStatus } = decideBookingStatus({
    priceCents: slot.price_cents as number | null,
    pricingModel: slot.pricing_model as string | null,
    paymentInstructions,
    autoApprove: slot.auto_approve as boolean | null,
  });
  const paymentDueAt = awaitingPayment
    ? new Date(Math.min(Date.now() + PAYMENT_WINDOW_MS, startAt.getTime()))
    : null;


  // Create the booking row first so we never lose it on a Google API failure.
  const bookingLocation =
    (args.selected_location ?? "").trim() ||
    ((slot.locations as string[] | null)?.[0] ?? null) ||
    (slot.location_detail as string | null);
  const { data: booking, error: bookErr } = await db
    .from("bookings")
    .insert({
      slot_id: slot.id,
      availability_id: availabilityId,
      host_id: slot.host_id,
      guest_id: guestId,
      guest_name: args.guest_name ?? null,
      guest_email: args.guest_email ?? null,
      message: args.message ?? null,
      scheduled_at: startAt.toISOString(),
      scheduled_end_at: endAt.toISOString(),
      selected_menu_ids: validMenuIds,
      status: initialStatus,
      selected_location: bookingLocation,
      payment_status: awaitingPayment ? "awaiting" : null,
      payment_due_at: paymentDueAt ? paymentDueAt.toISOString() : null,
    })
    .select("id")
    .single();
  if (bookErr || !booking) return { error: "예약에 실패했습니다." };

  // 방문 흐름 ④ 예약 성공 — 횟수만 (개선-32). 봇 판정은 하지 않는다(예약까지 온 건 사람).
  {
    const { recordFunnel, parseFunnelVia } = await import("@/lib/funnel");
    const { parseFunnelRef } = await import("@/lib/funnel-ref");
    recordFunnel({
      hostId: slot.host_id as string,
      slotId: slot.id as string,
      step: "booked",
      source: args.funnelSource === "ios" ? "ios" : "web",
      viewerId: guestId,
      userAgent: "booking",
      via: parseFunnelVia(args.funnelVia),
      ref: parseFunnelRef(args.funnelRef),
    });
  }

  // Notify host (always) and guest (only if auto-confirmed — otherwise
  // they'll get a confirmation email later when the host approves).
  // Each side-effect is wrapped independently so one failure (e.g. a
  // Resend outage) doesn't drop the others.
  const { data: host } = await db
    .from("users")
    .select("email, display_name, username")
    .eq("id", slot.host_id)
    .single();
  const guestEmail = args.guest_email ?? (await getEmailForUser(guestId));
  // 로그인한 게스트는 예약 행에 이름을 저장하지 않는다 — 표시 이름을 users 에서 가져온다
  // (예전엔 여기서 호스트 이름이 들어가 호스트 알림·메일에 자기 이름이 보였다)
  let guestUserLabel: string | null = null;
  if (!args.guest_name && guestId) {
    const { data: g } = await db.from("users").select("display_name, username").eq("id", guestId).maybeSingle();
    guestUserLabel = (g?.display_name as string | null) || (g?.username as string | null) || null;
  }
  const guestLabel = args.guest_name ?? guestUserLabel ?? "게스트";
  const whenLabel = startAt.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  // In-app host notification — the bell/sidebar reads this.
  try {
    const { createNotification } = await import("@/lib/notifications");
    await createNotification({
      userId: slot.host_id as string,
      type: "booking_received",
      title: awaitingPayment
        ? `입금 대기 예약: ${slot.title}`
        : autoApprove
          ? `새 예약: ${slot.title}`
          : `예약 요청: ${slot.title}`,
      body: paymentInstructionsMissing
        ? `${guestLabel} · ${whenLabel} — 결제 안내가 비어 있어 승인 대기로 받았어요. 설정에서 결제 안내를 적어 주세요.`
        : `${guestLabel} · ${whenLabel}`,
      link: `/${host?.username}/bookings`,
      actorId: guestId,
    });
  } catch (err) {
    console.error("host booking_received notification", errorSummary(err));
  }

  // Email to host.
  try {
    const { emailAllowed } = await import("@/lib/notification-prefs");
    if (host?.email && (await emailAllowed(slot.host_id as string, "booking_received"))) {
      const { sendBookingReceivedToHost } = await import("@/lib/email");
      await sendBookingReceivedToHost(host.email as string, {
        slotTitle: slot.title as string,
        when: startAt.toISOString(),
        guestLabel,
        guestEmail: guestEmail ?? null,
        message: args.message ?? null,
        autoApprove,
        paymentInstructionsMissing,
        settingsUrl: `/${host?.username}/settings#payment`,
        manageUrl: `/${host?.username}/bookings`,
      });
    }
  } catch (err) {
    console.error("host booking_received email", errorSummary(err));
  }

  // 계좌이체 흐름이면 게스트에게 바로 입금 안내 메일을 보낸다.
  if (awaitingPayment && guestEmail && paymentDueAt) {
    try {
      const { sendPaymentInstructionsToGuest } = await import("@/lib/email");
      await sendPaymentInstructionsToGuest(guestEmail, {
        slotTitle: slot.title as string,
        when: startAt.toISOString(),
        hostLabel: (host?.display_name || host?.username || "Host") as string,
        amountCents: (slot.price_cents as number) ?? 0,
        instructions: paymentInstructions as string,
        dueAt: paymentDueAt.toISOString(),
        managePath: await (await import("@/lib/guest-manage")).ensureManagePath(booking.id as string),
      });
    } catch (err) {
      console.error("guest payment instructions email", errorSummary(err));
    }
  }

  // Email to guest (only if auto-confirmed).
  if (autoApprove) {
    try {
      const { emailAllowed } = await import("@/lib/notification-prefs");
      if (guestEmail && (await emailAllowed(guestId, "booking_confirmed"))) {
        const { sendBookingConfirmedToGuest } = await import("@/lib/email");
        await sendBookingConfirmedToGuest(guestEmail, {
          slotTitle: slot.title as string,
          when: startAt.toISOString(),
          hostLabel: (host?.display_name || host?.username || "Host") as string,
          location:
            (bookingLocation as string | null) ??
            ((slot.location_detail as string | null) ?? null),
          managePath: await (await import("@/lib/guest-manage")).ensureManagePath(booking.id as string),
        });
      }
    } catch (err) {
      console.error("guest booking_confirmed email", errorSummary(err));
    }

    // Guest is a registered user — ping their bell too.
    if (guestId) {
      try {
        const { createNotification } = await import("@/lib/notifications");
        await createNotification({
          userId: guestId,
          type: "booking_confirmed",
          title: `예약 확정: ${slot.title}`,
          body: whenLabel,
          link: `/bookings`,
          actorId: slot.host_id as string,
        });
      } catch (err) {
        console.error("guest booking_confirmed notification", errorSummary(err));
      }
    }
  }

  if (availabilityId) {
    await db
      .from("slot_availabilities")
      .update({ booked_count: ((slot.capacity as number) ?? 1) })
      .eq("id", availabilityId);
  }

  // Best-effort: mirror the booking to calendars so BOTH sides can see it.
  // - Host → the slot's calendar (Google or native), falling back to the
  //   host's default native calendar so it's always visible in-app.
  // - Guest (registered users only) → their default native calendar.
  // Pending bookings are marked `tentative` (rendered dashed) until the host
  // confirms; `booking_id` links the event so we can flip/remove it later.
  try {
    const tentative = initialStatus === "pending";

    // Host's event shows who's coming; the guest's event shows who they're
    // meeting. Resolve a human label for the guest (registered or anonymous).
    const guestDisplay = args.guest_name ?? guestUserLabel;
    const guestLabel = guestDisplay ?? "게스트";
    const hostLabel = (host?.display_name || host?.username || "호스트") as string;
    const baseDescription =
      (args.message ? `${args.message}\n\n` : "") +
      `Booked via orbit42 · slot: ${slot.title}`;
    const hostEventTitle = `[Orbit42] ${slot.title} — ${guestLabel}`;
    const guestEventTitle = `[Orbit42] ${slot.title} — ${hostLabel}`;
    const startIso = startAt.toISOString();
    const endIso = endAt.toISOString();

    // ── Host side ──────────────────────────────────────────────────────
    // Prefer the host's real Google calendar when connected so bookings land
    // where they actually schedule. The slot's Google calendar wins if set;
    // otherwise the primary. A native calendar is used only as a fallback
    // when Google isn't linked.
    const slotCalendarId = (slot.calendar_id as string | null) ?? null;
    let targetGoogleCalId: string | null = null;
    let nativeCalendarId: string | null = null;
    if (slotCalendarId) {
      const { data: cal } = await db
        .from("calendars")
        .select("source, google_calendar_id")
        .eq("id", slotCalendarId)
        .single();
      if (cal?.source === "google" && cal.google_calendar_id) {
        targetGoogleCalId = cal.google_calendar_id as string;
      } else if (cal?.source === "native") {
        nativeCalendarId = slotCalendarId;
      }
    }

    const { canReceiveEmail } = await import("@/lib/email-deliverable");
    // 호스트 구글 일정의 참석자 — 메일을 받을 수 없는 주소(데모 계정)는 넣지 않는다(초대 메일 반송)
    const rawGuestEmail = args.guest_email ?? (await getEmailForUser(guestId));
    const guestEmail = canReceiveEmail(rawGuestEmail) ? rawGuestEmail : null;
    const hostCalendar = await getAuthenticatedCalendar(slot.host_id as string);
    // No explicit Google target but the host has Google linked → use primary,
    // and skip the native mirror so the booking isn't duplicated in-app.
    if (!targetGoogleCalId && hostCalendar) {
      targetGoogleCalId = "primary";
      nativeCalendarId = null;
    }

    let hostMirrored = false;

    if (targetGoogleCalId && hostCalendar) {
      const ev = await hostCalendar.events.insert({
        calendarId: targetGoogleCalId,
        sendUpdates: guestEmail ? "all" : "none",
        requestBody: {
          summary: hostEventTitle,
          description: baseDescription,
          status: tentative ? "tentative" : "confirmed",
          start: { dateTime: startIso, timeZone: "Asia/Seoul" },
          end: { dateTime: endIso, timeZone: "Asia/Seoul" },
          location: (slot.location_detail as string | null) ?? undefined,
          attendees: guestEmail ? [{ email: guestEmail, displayName: guestLabel }] : undefined,
        },
      });
      if (ev.data.id) {
        await db
          .from("bookings")
          .update({ google_event_id: ev.data.id })
          .eq("id", booking.id);
      }
      hostMirrored = true;
    } else if (nativeCalendarId) {
      await db.from("events").insert({
        user_id: slot.host_id,
        calendar_id: nativeCalendarId,
        booking_id: booking.id,
        title: hostEventTitle,
        description: baseDescription,
        start_at: startIso,
        end_at: endIso,
        all_day: false,
        tentative,
      });
      hostMirrored = true;
    }

    // Guaranteed in-app fallback for the host when nothing landed above.
    if (!hostMirrored) {
      const fallbackCalId = await defaultNativeCalendarId(slot.host_id as string);
      if (fallbackCalId) {
        await db.from("events").insert({
          user_id: slot.host_id,
          calendar_id: fallbackCalId,
          booking_id: booking.id,
          title: hostEventTitle,
          description: baseDescription,
          start_at: startIso,
          end_at: endIso,
          all_day: false,
          tentative,
        });
      }
    }

    // ── Guest side (registered users) ──────────────────────────────────
    // Mirror into the guest's own orbit42 calendar so a booking they made
    // shows up for them too — tentative/dashed until the host confirms.
    if (guestId) {
      const guestCalId = await defaultNativeCalendarId(guestId);
      if (guestCalId) {
        await db.from("events").insert({
          user_id: guestId,
          calendar_id: guestCalId,
          booking_id: booking.id,
          title: guestEventTitle,
          description: baseDescription,
          start_at: startIso,
          end_at: endIso,
          all_day: false,
          tentative,
        });
      }
    }
  } catch (err) {
    console.error("Calendar mirror for booking failed:", errorSummary(err));
  }

  revalidatePath("/", "layout");
  return {
    success: true,
    status: initialStatus as "confirmed" | "pending",
    payment: awaitingPayment
      ? {
          instructions: paymentInstructions as string,
          amountCents: (slot.price_cents as number) ?? 0,
          dueAt: (paymentDueAt as Date).toISOString(),
        }
      : null,
  };
}

/**
 * Best-effort removal of the Google Calendar event mirrored for a
 * booking. Called when a booking is canceled from either side so the
 * host's calendar doesn't keep a ghost meeting.
 */

async function getEmailForUser(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const db = getAdminClient();
  const { data } = await db
    .from("users")
    .select("email")
    .eq("id", userId)
    .maybeSingle();
  return (data?.email as string | null) ?? null;
}

/**
 * Resolve a user's default native calendar id, creating one if somehow
 * missing. Used to guarantee a booking lands in both the host's and the
 * guest's orbit42 calendar even when Google isn't connected.
 */
async function defaultNativeCalendarId(userId: string): Promise<string | null> {
  const db = getAdminClient();
  const { data: existing } = await db
    .from("calendars")
    .select("id")
    .eq("user_id", userId)
    .eq("source", "native")
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (existing?.id) return existing.id as string;

  const { data: created } = await db
    .from("calendars")
    .insert({
      user_id: userId,
      name: "내 캘린더",
      purpose: "personal",
      color: "#dc2626",
      visibility: "private",
      source: "native",
      is_default: true,
    })
    .select("id")
    .maybeSingle();
  return (created?.id as string | null) ?? null;
}

export type BookingRow = {
  id: string;
  scheduled_at: string;
  scheduled_end_at: string;
  status: string;
  message: string | null;
  guest_name: string | null;
  guest_email: string | null;
  selected_menu_ids: string[];
  reschedule_by: string | null;
  reschedule_start_at: string | null;
  reschedule_end_at: string | null;
  reschedule_note: string | null;
  /** 대기 중인 제안을 내가 보낸 것인지 — 목록을 부른 사람 기준으로 서버가 채운다. */
  reschedule_by_me?: boolean;
  /** 계좌이체 예약: awaiting(입금 대기) / paid(입금 확인) / null(해당 없음) */
  payment_status: "awaiting" | "paid" | null;
  payment_due_at: string | null;
  guest: { username: string; display_name: string | null } | null;
  slot: { title: string; slug: string; location_detail: string | null; price_cents: number };
  selected_menus?: {
    id: string;
    name: string;
    price_cents: number;
  }[];
};

export type GuestBookingRow = {
  id: string;
  scheduled_at: string;
  scheduled_end_at: string;
  status: string;
  message: string | null;
  selected_menu_ids: string[];
  reschedule_by: string | null;
  reschedule_start_at: string | null;
  reschedule_end_at: string | null;
  reschedule_note: string | null;
  /** 대기 중인 제안을 내가 보낸 것인지 — 목록을 부른 사람 기준으로 서버가 채운다. */
  reschedule_by_me?: boolean;
  payment_status: "awaiting" | "paid" | null;
  payment_due_at: string | null;
  host: { username: string; display_name: string | null; payment_instructions: string | null } | null;
  slot: {
    id: string;
    title: string;
    slug: string;
    location_detail: string | null;
    price_cents: number;
  };
  selected_menus?: {
    id: string;
    name: string;
    price_cents: number;
  }[];
};

/** 예약 행들의 selected_menu_ids 를 한 번의 조회로 메뉴 정보로 채운다. */
async function hydrateSelectedMenus(
  rows: { selected_menu_ids?: string[]; selected_menus?: unknown }[],
) {
  const allMenuIds = new Set<string>();
  for (const r of rows) {
    for (const id of r.selected_menu_ids ?? []) allMenuIds.add(id);
  }
  if (allMenuIds.size === 0) return;
  const db = getAdminClient();
  const { data: menuRows } = await db
    .from("menus")
    .select("id, name, price_cents")
    .in("id", Array.from(allMenuIds));
  const byId = new Map(
    ((menuRows ?? []) as { id: string; name: string; price_cents: number }[]).map(
      (m) => [m.id, m],
    ),
  );
  for (const r of rows) {
    r.selected_menus = (r.selected_menu_ids ?? [])
      .map((id) => byId.get(id))
      .filter(Boolean);
  }
}

/** 내가 한 예약. 기본은 보관하지 않은 것, `archived: true` 면 보관함(개선-25). 삭제(숨김)한 것은 둘 다 빠진다. */
export async function listMyGuestBookings(
  opts: { archived?: boolean } = {},
): Promise<GuestBookingRow[]> {
  const userId = await requireUserId();
  const db = getAdminClient();
  const { data } = await db
    .from("bookings")
    .select(
      "id, scheduled_at, scheduled_end_at, status, message, selected_menu_ids, reschedule_by, reschedule_start_at, reschedule_end_at, reschedule_note, payment_status, payment_due_at, host:users!bookings_host_id_fkey(username, display_name, payment_instructions), slot:time_slots!bookings_slot_id_fkey(id, title, slug, location_detail, price_cents)",
    )
    .eq("guest_id", userId)
    .eq("hidden_by_guest", false)
    .eq("archived_by_guest", opts.archived ?? false)
    .order("scheduled_at", { ascending: true });
  const rows = ((data ?? []) as unknown) as GuestBookingRow[];
  await hydrateSelectedMenus(rows);
  for (const r of rows) r.reschedule_by_me = r.reschedule_by === userId;
  return rows;
}

/** 받은 예약. 기본은 보관하지 않은 것, `archived: true` 면 보관함(개선-25). 삭제(숨김)한 것은 둘 다 빠진다. */
export async function listMyHostBookings(
  opts: { archived?: boolean } = {},
): Promise<BookingRow[]> {
  const userId = await requireUserId();
  const db = getAdminClient();
  const { data } = await db
    .from("bookings")
    .select(
      "id, scheduled_at, scheduled_end_at, status, message, guest_name, guest_email, selected_menu_ids, reschedule_by, reschedule_start_at, reschedule_end_at, reschedule_note, payment_status, payment_due_at, guest:users!bookings_guest_id_fkey(username, display_name), slot:time_slots!bookings_slot_id_fkey(title, slug, location_detail, price_cents)",
    )
    .eq("host_id", userId)
    .eq("hidden_by_host", false)
    .eq("archived_by_host", opts.archived ?? false)
    .order("scheduled_at", { ascending: true });
  const rows = ((data ?? []) as unknown) as BookingRow[];
  await hydrateSelectedMenus(rows);
  for (const r of rows) r.reschedule_by_me = r.reschedule_by === userId;
  return rows;
}

/**
 * 웹 예약 화면의 보관/되돌리기/삭제(개선-28) — 앱 API와 같은 규칙(booking-list-state).
 * 내 목록에서만 바뀌고 상대방 목록은 그대로다.
 */
export async function changeMyBookingListState(
  id: string,
  change: BookingListChange,
): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const result = await changeBookingListState(userId, id, change);
  if ("error" in result) return { error: result.error };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** 끝 시각이 지난 예약은 취소하지 않는다 (개선-31) — 뒤늦은 취소 메일과 구글 일정 삭제로 실제 만난 기록이 사라진다. */
const PAST_CANCEL_ERROR =
  "이미 지난 예약은 취소할 수 없어요. 목록에서 보관하거나 삭제해 주세요.";

function hasEnded(booking: { scheduled_at?: unknown; scheduled_end_at?: unknown }) {
  const end = (booking.scheduled_end_at ?? booking.scheduled_at) as string | null | undefined;
  return !!end && new Date(end).getTime() <= Date.now();
}

export async function updateBookingStatus(
  id: string,
  status: "confirmed" | "canceled" | "completed",
) {
  const userId = await requireUserId();
  const db = getAdminClient();

  const { data: booking } = await db
    .from("bookings")
    .select(
      "guest_id, guest_email, guest_name, scheduled_at, scheduled_end_at, host_id, google_event_id, slot:time_slots!bookings_slot_id_fkey(title, location_detail, calendar_id)",
    )
    .eq("id", id)
    .eq("host_id", userId)
    .maybeSingle();
  // 내 예약(호스트)이 아니면 여기서 끝 — 아래 입금 확인·일정 삭제는 id 만 보고 돌기 때문(보안-7)
  if (!booking) return { error: "예약을 찾을 수 없어요." };
  if (!["confirmed", "canceled", "completed"].includes(status)) return { error: "상태가 올바르지 않아요." };
  if (status === "canceled" && booking && hasEnded(booking)) {
    return { error: PAST_CANCEL_ERROR };
  }
  // 끝난 대기 예약을 수락(입금 확인 확정 포함)하면 지난 시간이 확정되고 확정 메일·구글 일정이 생긴다 — 1.5.3 앱엔 아직 버튼이 있다
  if (status === "confirmed" && booking && hasEnded(booking)) {
    return { error: "이미 지난 예약이라 수락할 수 없어요. 목록에서 보관하거나 삭제해 주세요." };
  }

  const { data: before } = await db.from("bookings").select("status").eq("id", id).maybeSingle();
  const { error } = await db
    .from("bookings")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("host_id", userId);
  if (error) return { error: "변경 실패" };
  await logBookingEvent({ bookingId: id, actorKind: "host", action: "status", fromStatus: (before?.status as string | undefined) ?? null, toStatus: status });

  // 계좌이체 예약을 확정하면 입금 확인으로 본다.
  if (status === "confirmed") {
    await db
      .from("bookings")
      .update({ payment_status: "paid" })
      .eq("id", id)
      .eq("payment_status", "awaiting");
  }

  // Keep the mirrored calendar events (host + guest) in sync with the decision:
  // - canceled → remove the Google event and delete the native mirrors.
  // - confirmed → flip the native mirrors from tentative (dashed) to solid.
  if (status === "canceled") {
    await removeBookingCalendarEvent(id);
    await deleteBookingEvents(id); // 딸린 기록도(⑧)
  } else if (status === "confirmed") {
    await db
      .from("events")
      .update({ tentative: false, updated_at: new Date().toISOString() })
      .eq("booking_id", id);
    // Flip the host's Google event from tentative → confirmed too.
    const gid = booking?.google_event_id as string | null | undefined;
    if (gid) {
      try {
        const slotInfo2 = booking!.slot as unknown as {
          calendar_id: string | null;
        } | null;
        let calendarId = "primary";
        if (slotInfo2?.calendar_id) {
          const { data: cal } = await db
            .from("calendars")
            .select("source, google_calendar_id")
            .eq("id", slotInfo2.calendar_id)
            .single();
          if (cal?.source === "google" && cal.google_calendar_id) {
            calendarId = cal.google_calendar_id as string;
          }
        }
        const calendar = await getAuthenticatedCalendar(booking!.host_id as string);
        if (calendar) {
          await calendar.events.patch({
            calendarId,
            eventId: gid,
            requestBody: { status: "confirmed" },
          });
        }
      } catch (err) {
        console.error("confirm google status patch", googleErrorSummary(err));
      }
    }
  }

  // Notify the guest via Resend whenever a decision is made.
  if (booking && status !== "completed") {
    const slotInfo = booking.slot as unknown as {
      title: string;
      location_detail: string | null;
    } | null;
    const slotTitle = slotInfo?.title ?? "예약";
    const guestEmail =
      (booking.guest_email as string | null) ??
      (await getEmailForUser(booking.guest_id as string | null));
    const { emailAllowed } = await import("@/lib/notification-prefs");
    const guestWantsEmail = await emailAllowed(
      booking.guest_id as string | null,
      status === "confirmed" ? "booking_confirmed" : "booking_canceled",
    );
    if (guestEmail && guestWantsEmail) {
      try {
        const { data: host } = await db
          .from("users")
          .select("display_name, username")
          .eq("id", userId)
          .single();
        if (status === "confirmed") {
          const { sendBookingConfirmedToGuest } = await import("@/lib/email");
          await sendBookingConfirmedToGuest(guestEmail, {
            slotTitle,
            when: booking.scheduled_at as string,
            hostLabel: (host?.display_name || host?.username || "Host") as string,
            location: slotInfo?.location_detail ?? null,
            managePath: await (await import("@/lib/guest-manage")).ensureManagePath(id),
          });
        } else if (status === "canceled") {
          const { sendBookingCanceledToGuest } = await import("@/lib/email");
          await sendBookingCanceledToGuest(guestEmail, {
            slotTitle,
            when: booking.scheduled_at as string,
            hostLabel: (host?.display_name || host?.username || "Host") as string,
          });
        }
      } catch (err) {
        console.error("booking status email", errorSummary(err));
      }
    }
    // Guest in-app notification (if a registered user).
    if (booking.guest_id) {
      try {
        const { createNotification } = await import("@/lib/notifications");
        await createNotification({
          userId: booking.guest_id as string,
          type: status === "confirmed" ? "booking_confirmed" : "booking_canceled",
          title:
            status === "confirmed"
              ? `예약 확정: ${slotTitle}`
              : `예약 취소: ${slotTitle}`,
          body: new Date(booking.scheduled_at as string).toLocaleString(
            "ko-KR",
            {
              timeZone: "Asia/Seoul",
              month: "long",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            },
          ),
          link: `/bookings`,
          actorId: booking.host_id as string,
        });
      } catch (err) {
        console.error("booking status notification", errorSummary(err));
      }
    }
  }

  revalidatePath("/", "layout");
  return { success: true };
}

/**
 * Guest moves their booking to a new time without losing the thread.
 * Auto slots take a startAt ISO string; manual slots an availabilityId.
 * Approval semantics follow the slot: auto-approve keeps it confirmed,
 * otherwise it goes back to pending for the host.
 */
/**
 * 예약을 새 시각으로 실제로 옮긴다 — 가용 슬롯 점유, 미러된 구글 이벤트,
 * 양쪽 네이티브 캘린더 이벤트를 함께 이동시킨다.
 *
 * 누가 옮길 자격이 있는지는 호출하는 쪽이 이미 검증했다고 본다
 * (게스트 직접 변경 / 호스트 제안의 게스트 수락 양쪽이 공유한다).
 * 대기 중이던 변경 제안은 어느 경로로 옮기든 무효가 되므로 함께 비운다.
 */
async function moveBookingTo(args: {
  booking: {
    id: string;
    host_id: string;
    availability_id: string | null;
    google_event_id: string | null;
  };
  slot: { capacity?: number; calendar_id?: string | null };
  newStart: Date;
  newEnd: Date;
  newAvailabilityId: string | null;
  newStatus: string;
}): Promise<{ error?: string }> {
  const { booking, slot, newStart, newEnd, newAvailabilityId, newStatus } = args;
  const db = getAdminClient();
  // 리마인더는 새 시각 기준으로 다시 — 이미 그 안쪽이면 방금 간 변경 알림이 리마인더를 대신한다.
  const leadMs = newStart.getTime() - Date.now();
  const nowIso = new Date().toISOString();

  const { error } = await db
    .from("bookings")
    .update({
      scheduled_at: newStart.toISOString(),
      scheduled_end_at: newEnd.toISOString(),
      availability_id: newAvailabilityId,
      status: newStatus,
      reminder_sent_at: leadMs < 24 * 60 * 60_000 ? nowIso : null,
      reminder_1h_sent_at: leadMs < 2 * 60 * 60_000 ? nowIso : null,
      reschedule_by: null,
      reschedule_start_at: null,
      reschedule_end_at: null,
      reschedule_note: null,
      reschedule_created_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", booking.id);
  if (error) {
    console.error("moveBookingTo update", errorSummary(error));
    return { error: "변경에 실패했어요." };
  }

  // Move availability occupancy (manual mode mirrors bookSlot's
  // fill-to-capacity convention: one booking per availability row).
  if (booking.availability_id) {
    await db
      .from("slot_availabilities")
      .update({ booked_count: 0 })
      .eq("id", booking.availability_id);
  }
  if (newAvailabilityId) {
    await db
      .from("slot_availabilities")
      .update({ booked_count: slot.capacity ?? 1 })
      .eq("id", newAvailabilityId);
  }

  // Move the mirrored Google event instead of leaving the old time.
  if (booking.google_event_id) {
    try {
      let calendarId = "primary";
      if (slot.calendar_id) {
        const { data: cal } = await db
          .from("calendars")
          .select("source, google_calendar_id")
          .eq("id", slot.calendar_id)
          .single();
        if (cal?.source === "google" && cal.google_calendar_id) {
          calendarId = cal.google_calendar_id as string;
        }
        // native/unknown → event lives on the host's primary calendar
      }
      if (calendarId) {
        const calendar = await getAuthenticatedCalendar(booking.host_id);
        if (calendar) {
          await calendar.events.patch({
            calendarId,
            eventId: booking.google_event_id,
            sendUpdates: "all",
            requestBody: {
              start: { dateTime: newStart.toISOString(), timeZone: "Asia/Seoul" },
              end: { dateTime: newEnd.toISOString(), timeZone: "Asia/Seoul" },
            },
          });
        }
      }
    } catch (err) {
      console.error("moveBookingTo calendar patch", googleErrorSummary(err));
    }
  }

  // Move the native mirrors (host + guest) to the new time and reset their
  // tentative state to match the new approval status.
  await db
    .from("events")
    .update({
      start_at: newStart.toISOString(),
      end_at: newEnd.toISOString(),
      tentative: newStatus === "pending",
      updated_at: new Date().toISOString(),
    })
    .eq("booking_id", booking.id);

  return {};
}

/**
 * 게스트 쪽 행동의 주체(보안-8) — 로그인한 게스트 계정, 또는 예약 관리 링크(토큰 해시).
 * 함수 안에서 이 값으로 예약을 다시 찾으므로 부르는 쪽 확인에 기대지 않는다.
 */
export type GuestActor = { userId: string } | { manageTokenHash: string };

function guestActorFilter<Q extends { eq: (col: string, v: string) => Q }>(query: Q, actor: GuestActor): Q | null {
  if ("userId" in actor && typeof actor.userId === "string" && actor.userId) return query.eq("guest_id", actor.userId);
  if ("manageTokenHash" in actor && typeof actor.manageTokenHash === "string" && /^[0-9a-f]{64}$/.test(actor.manageTokenHash)) {
    return query.eq("guest_manage_token_hash", actor.manageTokenHash);
  }
  return null;
}

function guestActorLog(actor: GuestActor): { actorKind: "guest" | "guest_link" } {
  return "userId" in actor ? { actorKind: "guest" } : { actorKind: "guest_link" };
}

export async function rescheduleMyBooking(
  bookingId: string,
  pick: { startAt?: string; availabilityId?: string },
) {
  const userId = await requireUserId();
  return rescheduleBookingAsGuest(bookingId, { userId }, pick);
}

/**
 * 게스트 쪽 즉시 시간 변경 — 로그인한 게스트(rescheduleMyBooking)와 예약 관리 링크(개선-40, 계정 없는 게스트 포함)가 함께 쓴다.
 * 같은 예약 행에서 시간만 옮긴다(moveBookingTo): 새 시간이 잡혀야 바뀌고, 실패하면 기존 예약 그대로.
 * 호스트에게는 '예약 시간 변경' 알림·메일 한 번. actor.userId 가 null 이면 호출한 쪽(관리 링크)이 권한을 확인했다.
 */
export async function rescheduleBookingAsGuest(
  bookingId: string,
  actor: GuestActor,
  pick: { startAt?: string; availabilityId?: string },
): Promise<{ success: true; status: string } | { error: string }> {
  const db = getAdminClient();

  const base = db
    .from("bookings")
    .select(
      "id, guest_id, guest_name, guest_email, host_id, slot_id, availability_id, scheduled_at, status, google_event_id",
    )
    .eq("id", bookingId);
  const query = guestActorFilter(base, actor);
  if (!query) return { error: "예약을 찾을 수 없어요." };
  const { data: booking } = await query.maybeSingle();
  if (!booking) return { error: "예약을 찾을 수 없어요." };
  if (booking.status === "canceled" || booking.status === "completed") {
    return { error: "이미 종료된 예약이에요." };
  }

  const { data: slot } = await db
    .from("time_slots")
    .select("*")
    .eq("id", booking.slot_id)
    .single();
  if (!slot) return { error: "예약 링크를 찾을 수 없어요." };

  let newStart: Date;
  let newAvailabilityId: string | null = null;
  if (slot.mode === "auto") {
    if (!pick.startAt) return { error: "시간을 선택해주세요." };
    newStart = new Date(pick.startAt);
    const options = await getBookableOptions(slot as TimeSlot, null);
    const ok = options.some(
      (o) => new Date(o.start_at).getTime() === newStart.getTime(),
    );
    if (!ok) return { error: "이미 지나갔거나 잡을 수 없는 시간입니다." };
  } else {
    if (!pick.availabilityId) return { error: "시간을 선택해주세요." };
    const { data: avail } = await db
      .from("slot_availabilities")
      .select("id, slot_id, start_at, capacity, booked_count")
      .eq("id", pick.availabilityId)
      .single();
    if (!avail || avail.slot_id !== booking.slot_id) {
      return { error: "시간을 찾을 수 없습니다." };
    }
    if ((avail.booked_count as number) >= (avail.capacity as number)) {
      return { error: "이미 마감된 시간입니다." };
    }
    newStart = new Date(avail.start_at as string);
    newAvailabilityId = avail.id as string;
  }

  const newEnd = new Date(
    newStart.getTime() + (slot.duration_min as number) * 60_000,
  );
  const autoApprove = (slot.auto_approve as boolean | null) ?? true;
  // 아직 확정 전(승인 대기·입금 대기)인 예약은 게스트가 시간을 옮겨도 확정되지 않는다 (개선-38)
  const newStatus = booking.status === "pending" ? "pending" : autoApprove ? "confirmed" : "pending";

  const moved = await moveBookingTo({
    booking: booking as never,
    slot,
    newStart,
    newEnd,
    newAvailabilityId,
    newStatus,
  });
  if (moved.error) return { error: moved.error };

  // Tell the host.
  try {
    const [{ data: host }, { data: guest }] = await Promise.all([
      db
        .from("users")
        .select("email, username, display_name")
        .eq("id", booking.host_id)
        .single(),
      booking.guest_id
        ? db
            .from("users")
            .select("email, username, display_name")
            .eq("id", booking.guest_id)
            .single()
        : Promise.resolve({ data: null }),
    ]);
    const guestLabel = (guest?.display_name ||
      guest?.username ||
      booking.guest_name ||
      "게스트") as string;
    const whenLabel = newStart.toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    const { createNotification } = await import("@/lib/notifications");
    await createNotification({
      userId: booking.host_id as string,
      type: newStatus === "pending" ? "booking_request" : "booking_received",
      title: `예약 시간 변경: ${slot.title}`,
      body: `${guestLabel} · ${whenLabel}`,
      link: `/${host?.username}/bookings`,
      actorId: (booking.guest_id as string | null) ?? null,
    });
    const { emailAllowed } = await import("@/lib/notification-prefs");
    if (
      host?.email &&
      (await emailAllowed(booking.host_id as string, "booking_received"))
    ) {
      const { sendBookingReceivedToHost } = await import("@/lib/email");
      await sendBookingReceivedToHost(host.email as string, {
        slotTitle: slot.title as string,
        when: newStart.toISOString(),
        guestLabel,
        guestEmail: ((guest?.email ?? booking.guest_email) as string | null) ?? null,
        message: "게스트가 예약 시간을 변경했어요.",
        autoApprove,
        manageUrl: `/${host?.username}/bookings`,
      });
    }
  } catch (err) {
    console.error("rescheduleMyBooking notify", errorSummary(err));
  }

  revalidatePath("/", "layout");
  await logBookingEvent({ bookingId, ...guestActorLog(actor), action: "reschedule", fromStatus: booking.status as string, toStatus: newStatus });
  return { success: true as const, status: newStatus };
}

/** 변경 제안 배너에 쓰는 사람 표시명. */
function personLabel(
  user: { display_name?: string | null; username?: string | null } | null,
  fallback: string,
) {
  return (user?.display_name || user?.username || fallback) as string;
}

/**
 * 호스트가 예약 시간 변경을 제안한다.
 *
 * 게스트 쪽 변경(`rescheduleMyBooking`)과 달리 상대 수락이 필요하다 —
 * 호스트는 게스트가 그 시간에 올 수 있는지 알 수 없기 때문이다. 그래서
 * 여기서는 예약을 옮기지 않고 제안만 얹어두고, 게스트가 수락할 때
 * `respondToReschedule` 이 실제로 옮긴다.
 *
 * 예외: 비회원 게스트(guest_id 없음)는 앱에서 수락할 방법이 없으므로
 * 바로 옮기고 메일로 알린다 — 수락을 기다리다 영영 안 오는 걸 막는다.
 */
export async function proposeRescheduleAsHost(
  bookingId: string,
  startAt: string,
  note?: string | null,
): Promise<
  { success: true; applied: boolean } | { error: string }
> {
  const userId = await requireUserId();
  const db = getAdminClient();

  const { data: booking } = await db
    .from("bookings")
    .select(
      "id, guest_id, guest_email, guest_name, host_id, slot_id, availability_id, scheduled_at, status, google_event_id",
    )
    .eq("id", bookingId)
    .eq("host_id", userId)
    .maybeSingle();
  if (!booking) return { error: "예약을 찾을 수 없어요." };
  if (booking.status === "canceled" || booking.status === "completed") {
    return { error: "이미 종료된 예약이에요." };
  }

  const newStart = new Date(startAt);
  if (Number.isNaN(newStart.getTime())) {
    return { error: "시간이 올바르지 않아요." };
  }
  if (newStart.getTime() <= Date.now()) {
    return { error: "지난 시간으로는 옮길 수 없어요." };
  }

  const { data: slot } = await db
    .from("time_slots")
    .select("*")
    .eq("id", booking.slot_id)
    .single();
  if (!slot) return { error: "예약 링크를 찾을 수 없어요." };

  const newEnd = new Date(
    newStart.getTime() + (slot.duration_min as number) * 60_000,
  );
  const trimmedNote = note?.trim() ? note.trim().slice(0, 500) : null;

  const [{ data: host }, { data: guest }] = await Promise.all([
    db
      .from("users")
      .select("email, username, display_name")
      .eq("id", userId)
      .single(),
    booking.guest_id
      ? db
          .from("users")
          .select("email, username, display_name")
          .eq("id", booking.guest_id)
          .single()
      : Promise.resolve({ data: null }),
  ]);
  const hostLabel = personLabel(host, "호스트");

  // 비회원 게스트 — 수락받을 창구가 없으니 바로 옮긴다.
  if (!booking.guest_id) {
    const moved = await moveBookingTo({
      booking: booking as never,
      slot: slot as never,
      newStart,
      newEnd,
      newAvailabilityId: null,
      newStatus: booking.status as string,
    });
    if (moved.error) return { error: moved.error };
    if (booking.guest_email) {
      try {
        const { sendBookingRescheduleProposal } = await import("@/lib/email");
        await sendBookingRescheduleProposal(booking.guest_email as string, {
          slotTitle: slot.title as string,
          previousWhen: booking.scheduled_at as string,
          when: newStart.toISOString(),
          proposerLabel: hostLabel,
          note: trimmedNote,
          decided: true,
        });
      } catch (err) {
        console.error("proposeRescheduleAsHost mail", errorSummary(err));
      }
    }
    revalidatePath("/", "layout");
    return { success: true as const, applied: true };
  }

  const { error } = await db
    .from("bookings")
    .update({
      reschedule_by: userId,
      reschedule_start_at: newStart.toISOString(),
      reschedule_end_at: newEnd.toISOString(),
      reschedule_note: trimmedNote,
      reschedule_created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", bookingId)
    .eq("host_id", userId);
  if (error) {
    console.error("proposeRescheduleAsHost", errorSummary(error));
    return { error: "제안에 실패했어요." };
  }

  try {
    const whenLabel = newStart.toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "long",
      day: "numeric",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    const { createNotification } = await import("@/lib/notifications");
    await createNotification({
      userId: booking.guest_id as string,
      type: "booking_reschedule_proposed",
      title: `${hostLabel}님이 '${slot.title}' 시간 변경을 제안했어요`,
      body: `${whenLabel} · 수락하면 예약이 옮겨져요`,
      link: `/bookings`,
      actorId: userId,
    });
    const { emailAllowed } = await import("@/lib/notification-prefs");
    if (
      guest?.email &&
      (await emailAllowed(booking.guest_id as string, "booking_confirmed"))
    ) {
      const { sendBookingRescheduleProposal } = await import("@/lib/email");
      await sendBookingRescheduleProposal(guest.email as string, {
        slotTitle: slot.title as string,
        previousWhen: booking.scheduled_at as string,
        when: newStart.toISOString(),
        proposerLabel: hostLabel,
        note: trimmedNote,
        decided: false,
      });
    }
  } catch (err) {
    console.error("proposeRescheduleAsHost notify", errorSummary(err));
  }

  revalidatePath("/", "layout");
  return { success: true as const, applied: false };
}

/** 게스트 제안 제한 — 예약당 하루 5회, 호스트 메일은 10분에 1통 */
const GUEST_PROPOSALS_PER_DAY = 5;
const GUEST_PROPOSAL_MAIL_GAP_MS = 10 * 60_000;

/**
 * 회원 게스트가 호스트에게 다른 시간을 제안한다 (개선-29).
 *
 * `rescheduleMyBooking` 은 호스트가 열어 둔 시간 안에서 바로 옮기지만, 그 밖의
 * 시각은 호스트가 되는지 알 수 없으니 제안만 얹어 두고 호스트의 수락을 기다린다.
 * 수락·거절·철회·만료는 호스트 제안과 같은 함수(respondToReschedule 등)를 쓴다.
 *
 * 제안은 예약당 1건 — 이미 상대(호스트)의 제안이 있어도 새 제안으로 덮어쓴다.
 * 이전 제안자에게 따로 알리지 않고, 화면의 배너만 바뀐다.
 */
export async function proposeRescheduleAsGuest(
  bookingId: string,
  startAt: string,
  note?: string | null,
): Promise<{ success: true } | { error: string }> {
  const userId = await requireUserId();
  const db = getAdminClient();

  const { data: booking } = await db
    .from("bookings")
    .select(
      "id, guest_id, host_id, slot_id, scheduled_at, status, guest_proposal_day, guest_proposal_count, guest_proposal_mailed_at",
    )
    .eq("id", bookingId)
    .eq("guest_id", userId)
    .maybeSingle();
  if (!booking) return { error: "예약을 찾을 수 없어요." };

  // 하루(한국 시간) 5회까지 — 덮어쓰기를 반복해 호스트를 귀찮게 하지 않게.
  const todayKst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const countToday =
    booking.guest_proposal_day === todayKst
      ? ((booking.guest_proposal_count as number | null) ?? 0)
      : 0;
  if (countToday >= GUEST_PROPOSALS_PER_DAY) {
    return { error: "오늘은 더 제안할 수 없어요. 내일 다시 제안해 주세요." };
  }
  if (booking.status === "canceled" || booking.status === "completed") {
    return { error: "이미 종료된 예약이에요." };
  }
  if (new Date(booking.scheduled_at as string).getTime() <= Date.now()) {
    return { error: "이미 지난 예약이에요." };
  }

  const newStart = new Date(startAt);
  if (Number.isNaN(newStart.getTime())) {
    return { error: "시간이 올바르지 않아요." };
  }
  if (newStart.getTime() <= Date.now()) {
    return { error: "지난 시간으로는 제안할 수 없어요." };
  }

  const { data: slot } = await db
    .from("time_slots")
    .select("title, duration_min")
    .eq("id", booking.slot_id)
    .single();
  if (!slot) return { error: "예약 링크를 찾을 수 없어요." };

  const newEnd = new Date(
    newStart.getTime() + (slot.duration_min as number) * 60_000,
  );
  const trimmedNote = note?.trim() ? note.trim().slice(0, 500) : null;

  const { error } = await db
    .from("bookings")
    .update({
      reschedule_by: userId,
      reschedule_start_at: newStart.toISOString(),
      reschedule_end_at: newEnd.toISOString(),
      reschedule_note: trimmedNote,
      reschedule_created_at: new Date().toISOString(),
      guest_proposal_day: todayKst,
      guest_proposal_count: countToday + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bookingId)
    .eq("guest_id", userId);
  if (error) {
    console.error("proposeRescheduleAsGuest", errorSummary(error));
    return { error: "제안을 보내지 못했어요." };
  }

  try {
    const [{ data: host }, { data: guest }] = await Promise.all([
      db
        .from("users")
        .select("email, username, display_name")
        .eq("id", booking.host_id)
        .single(),
      db
        .from("users")
        .select("username, display_name")
        .eq("id", userId)
        .single(),
    ]);
    const guestLabel = personLabel(guest, "게스트");
    const whenLabel = newStart.toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "long",
      day: "numeric",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    const { createNotification } = await import("@/lib/notifications");
    await createNotification({
      userId: booking.host_id as string,
      type: "booking_reschedule_proposed",
      title: `${guestLabel}님이 '${slot.title}' 시간 변경을 제안했어요`,
      body: `${whenLabel} · 수락하면 예약이 옮겨져요`,
      link: `/bookings`,
      actorId: userId,
    });
    // 메일은 같은 예약에서 10분에 1통까지 — 앱 내 알림은 매번 간다.
    const lastMailed = booking.guest_proposal_mailed_at
      ? new Date(booking.guest_proposal_mailed_at as string).getTime()
      : 0;
    const mailDue = Date.now() - lastMailed >= GUEST_PROPOSAL_MAIL_GAP_MS;
    const { emailAllowed } = await import("@/lib/notification-prefs");
    if (
      mailDue &&
      host?.email &&
      (await emailAllowed(booking.host_id as string, "booking_received"))
    ) {
      const { sendBookingRescheduleProposal } = await import("@/lib/email");
      await sendBookingRescheduleProposal(host.email as string, {
        slotTitle: slot.title as string,
        previousWhen: booking.scheduled_at as string,
        when: newStart.toISOString(),
        proposerLabel: guestLabel,
        note: trimmedNote,
        decided: false,
      });
      await db
        .from("bookings")
        .update({ guest_proposal_mailed_at: new Date().toISOString() })
        .eq("id", bookingId);
    }
  } catch (err) {
    console.error("proposeRescheduleAsGuest notify", errorSummary(err));
  }

  revalidatePath("/", "layout");
  return { success: true as const };
}

/**
 * 받은 변경 제안에 응답한다 (제안자의 상대만 호출 가능).
 * 수락하면 그때 실제로 옮기고, 양쪽이 합의한 시간이므로 확정으로 둔다.
 */
export async function respondToReschedule(
  bookingId: string,
  action: "accept" | "decline",
): Promise<{ success: true } | { error: string }> {
  const userId = await requireUserId();
  const db = getAdminClient();

  const { data: booking } = await db
    .from("bookings")
    .select(
      "id, guest_id, host_id, slot_id, availability_id, scheduled_at, status, payment_status, google_event_id, reschedule_by, reschedule_start_at, reschedule_end_at, reschedule_created_at",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return { error: "예약을 찾을 수 없어요." };
  if (!booking.reschedule_created_at) {
    return { error: "대기 중인 변경 제안이 없어요." };
  }
  // 제안한 사람 말고, 상대만 응답할 수 있다.
  const isParty = booking.guest_id === userId || booking.host_id === userId;
  if (!isParty || booking.reschedule_by === userId) {
    return { error: "응답할 수 있는 제안이 아니에요." };
  }

  const { data: slot } = await db
    .from("time_slots")
    .select("*")
    .eq("id", booking.slot_id)
    .single();
  if (!slot) return { error: "예약 링크를 찾을 수 없어요." };

  const proposerId = booking.reschedule_by as string;
  const [{ data: proposer }, { data: responder }] = await Promise.all([
    db
      .from("users")
      .select("email, username, display_name")
      .eq("id", proposerId)
      .single(),
    db
      .from("users")
      .select("email, username, display_name")
      .eq("id", userId)
      .single(),
  ]);
  const responderLabel = personLabel(responder, "상대");

  if (action === "decline") {
    const { error } = await db
      .from("bookings")
      .update({
        reschedule_by: null,
        reschedule_start_at: null,
        reschedule_end_at: null,
        reschedule_note: null,
        reschedule_created_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", bookingId);
    if (error) return { error: "처리에 실패했어요." };

    try {
      const { createNotification } = await import("@/lib/notifications");
      await createNotification({
        userId: proposerId,
        type: "booking_reschedule_declined",
        title: `${responderLabel}님이 '${slot.title}' 시간 변경을 거절했어요`,
        body: "예약은 원래 시간 그대로예요",
        link: `/bookings`,
        actorId: userId,
      });
    } catch (err) {
      console.error("respondToReschedule decline notify", errorSummary(err));
    }
    revalidatePath("/", "layout");
    return { success: true as const };
  }

  const newStart = new Date(booking.reschedule_start_at as string);
  const newEnd = new Date(booking.reschedule_end_at as string);
  if (newStart.getTime() <= Date.now()) {
    return { error: "이미 지나간 시간이에요. 새로 제안해달라고 해주세요." };
  }

  const moved = await moveBookingTo({
    booking: booking as never,
    slot: slot as never,
    newStart,
    newEnd,
    // 호스트가 임의 시각을 제안한 것이라 특정 가용 슬롯 행에 묶이지 않는다
    // (기존 점유는 moveBookingTo 가 비워준다).
    newAvailabilityId: null,
    // 양쪽이 이 시간에 합의했으니 재승인 절차는 필요 없다.
    // 단, 입금 대기 예약은 시간만 옮기고 입금 대기 그대로 둔다 — 수락이 입금 확인은 아니다.
    newStatus: booking.payment_status === "awaiting" ? (booking.status as string) : "confirmed",
  });
  if (moved.error) return { error: moved.error };

  try {
    const whenLabel = newStart.toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "long",
      day: "numeric",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    const { createNotification } = await import("@/lib/notifications");
    await createNotification({
      userId: proposerId,
      type: "booking_reschedule_accepted",
      title: `${responderLabel}님이 '${slot.title}' 시간 변경을 수락했어요`,
      body: whenLabel,
      link: `/bookings`,
      actorId: userId,
    });
    const { emailAllowed } = await import("@/lib/notification-prefs");
    if (
      proposer?.email &&
      (await emailAllowed(proposerId, "booking_confirmed"))
    ) {
      const { sendBookingRescheduleProposal } = await import("@/lib/email");
      const { ensureManagePath } = await import("@/lib/guest-manage");
      await sendBookingRescheduleProposal(proposer.email as string, {
        slotTitle: slot.title as string,
        previousWhen: booking.scheduled_at as string,
        when: newStart.toISOString(),
        proposerLabel: responderLabel,
        note: null,
        decided: true,
        // 제안한 쪽이 게스트일 때만 관리 링크 (개선-40)
        managePath: booking.guest_id === proposerId ? await ensureManagePath(bookingId) : undefined,
      });
    }
  } catch (err) {
    console.error("respondToReschedule accept notify", errorSummary(err));
  }

  revalidatePath("/", "layout");
  return { success: true as const };
}

/**
 * 내가 보낸 변경 제안을 거둬들인다 (제안한 사람만).
 *
 * 다른 시간으로 다시 제안해 덮어쓰는 것과 달리, 상대가 이미 "제안이 왔어요"
 * 알림을 받은 상태라 조용히 사라지면 헷갈린다. 그래서 상대에게도 알린다.
 */
export async function withdrawReschedule(
  bookingId: string,
): Promise<{ success: true } | { error: string }> {
  const userId = await requireUserId();
  const db = getAdminClient();

  const { data: booking } = await db
    .from("bookings")
    .select(
      "id, guest_id, host_id, slot_id, reschedule_by, reschedule_created_at",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return { error: "예약을 찾을 수 없어요." };
  if (!booking.reschedule_created_at) {
    return { error: "거둬들일 제안이 없어요." };
  }
  if (booking.reschedule_by !== userId) {
    return { error: "내가 보낸 제안만 취소할 수 있어요." };
  }

  const { error } = await db
    .from("bookings")
    .update({
      reschedule_by: null,
      reschedule_start_at: null,
      reschedule_end_at: null,
      reschedule_note: null,
      reschedule_created_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bookingId)
    .eq("reschedule_by", userId);
  if (error) {
    console.error("withdrawReschedule", errorSummary(error));
    return { error: "처리에 실패했어요." };
  }

  // 상대(제안을 받았던 쪽)에게 알린다.
  const otherId =
    booking.guest_id === userId
      ? (booking.host_id as string)
      : (booking.guest_id as string | null);
  if (otherId) {
    try {
      const [{ data: slot }, { data: me }] = await Promise.all([
        db.from("time_slots").select("title").eq("id", booking.slot_id).single(),
        db
          .from("users")
          .select("username, display_name")
          .eq("id", userId)
          .single(),
      ]);
      const { createNotification } = await import("@/lib/notifications");
      await createNotification({
        userId: otherId,
        type: "booking_reschedule_withdrawn",
        title: `${personLabel(me, "상대")}님이 '${slot?.title ?? "예약"}' 시간 변경 제안을 취소했어요`,
        body: "예약은 원래 시간 그대로예요",
        link: `/bookings`,
        actorId: userId,
      });
    } catch (err) {
      console.error("withdrawReschedule notify", errorSummary(err));
    }
  }

  revalidatePath("/", "layout");
  return { success: true as const };
}

/** Guest cancels their own booking. Emails the host. */
export async function cancelMyBooking(bookingId: string) {
  const userId = await requireUserId();
  return cancelBookingAsGuest(bookingId, { userId });
}

/**
 * 게스트 쪽 취소 — 로그인한 게스트(cancelMyBooking)와 예약 관리 링크(개선-40, 계정 없는 게스트 포함)가 함께 쓴다.
 * actor.userId 가 있으면 그 사람이 이 예약의 게스트여야 하고, null 이면 호출한 쪽(관리 링크)이 이미 권한을 확인했다.
 * 호스트에게 가는 알림·메일은 어느 쪽이든 같다.
 */
export async function cancelBookingAsGuest(
  bookingId: string,
  actor: GuestActor,
): Promise<{ success: true } | { error: string }> {
  const db = getAdminClient();
  const base = db
    .from("bookings")
    .select(
      "id, guest_id, guest_name, guest_email, host_id, scheduled_at, scheduled_end_at, status, slot:time_slots!bookings_slot_id_fkey(title, location_detail)",
    )
    .eq("id", bookingId);
  const query = guestActorFilter(base, actor);
  if (!query) return { error: "예약을 찾을 수 없어요." };
  const { data: booking } = await query.maybeSingle();
  if (!booking) return { error: "예약을 찾을 수 없어요." };
  if (booking.status === "canceled" || booking.status === "completed") {
    return { error: "이미 종료된 예약이에요." };
  }
  if (hasEnded(booking)) return { error: PAST_CANCEL_ERROR };
  const { error } = await db
    .from("bookings")
    .update({ status: "canceled", updated_at: new Date().toISOString() })
    .eq("id", bookingId);
  if (error) return { error: "취소에 실패했어요." };
  await logBookingEvent({ bookingId, ...guestActorLog(actor), action: "status", fromStatus: booking.status as string, toStatus: "canceled" });

  await removeBookingCalendarEvent(bookingId);
  await deleteBookingEvents(bookingId); // 딸린 기록도(⑧)

  // Notify host.
  try {
    const slotInfo = booking.slot as unknown as {
      title: string;
      location_detail: string | null;
    } | null;
    const { data: host } = await db
      .from("users")
      .select("email, display_name, username")
      .eq("id", booking.host_id)
      .single();
    const { data: guest } = booking.guest_id
      ? await db
          .from("users")
          .select("email, display_name, username")
          .eq("id", booking.guest_id)
          .single()
      : { data: null };
    const guestLabel = (guest?.display_name || guest?.username || booking.guest_name || "게스트") as string;
    try {
      const { createNotification } = await import("@/lib/notifications");
      await createNotification({
        userId: booking.host_id as string,
        type: "booking_canceled",
        title: `예약 취소: ${slotInfo?.title ?? "예약"}`,
        body: `${guestLabel}님이 예약을 취소했어요.`,
        link: `/${host?.username}/bookings`,
        actorId: (booking.guest_id as string | null) ?? null,
      });
    } catch (err) {
      console.error("cancelMyBooking notification", errorSummary(err));
    }
    const { emailAllowed } = await import("@/lib/notification-prefs");
    if (host?.email && (await emailAllowed(booking.host_id as string, "booking_canceled"))) {
      const { sendBookingReceivedToHost } = await import("@/lib/email");
      await sendBookingReceivedToHost(host.email as string, {
        slotTitle: slotInfo?.title ?? "예약",
        when: booking.scheduled_at as string,
        guestLabel,
        guestEmail: ((guest?.email ?? booking.guest_email) as string | null) ?? null,
        message: "게스트가 예약을 취소했어요.",
        autoApprove: true,
        manageUrl: `/${host.username}/bookings`,
      });
    }
  } catch (err) {
    console.error("cancelMyBooking email", errorSummary(err));
  }

  revalidatePath("/", "layout");
  return { success: true };
}
