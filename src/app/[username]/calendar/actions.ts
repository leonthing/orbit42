"use server";

import { deleteEventRecords } from "@/lib/event-records-cleanup";
import { googleErrorSummary, isDateOnly } from "@/lib/google-error";
import { inclusiveAllDayEndToGoogle } from "@/lib/calendar-events";

import { pickKeys } from "@/lib/pick-keys";
import { getAdminClient } from "@/lib/supabase";
import { deleteEarningsForEvents } from "@/lib/event-earnings-cleanup";
import { requireUserId } from "@/lib/db";
import {
  getAuthenticatedCalendar,
  listExtraGoogleAccounts,
  getCalendarForExtraAccount,
} from "@/lib/google";
import {
  listEventsForUser,
  createEventForUser,
} from "@/lib/calendar-events";
import {
  syncParticipantSnapshots,
  type EventSnapshot,
} from "@/lib/event-participants";

export type Event = {
  id: string;
  title: string;
  description: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  business_id: string | null;
  calendar_id: string | null;
  source: "local" | "google";
  tentative: boolean;
  /** 자유 텍스트 위치 — 서버가 늘 함께 내려준다. */
  location?: string | null;
  travel_min?: number | null;
  created_at: string;
  updated_at: string;
};

export type EventInput = {
  title: string;
  description?: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  business_id?: string | null;
  calendar_id?: string | null;
  location?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  travel_min?: number | null;
};

export type GoogleCalendarInfo = {
  id: string;
  summary: string;
  backgroundColor: string;
  primary: boolean;
};

export async function getGoogleCalendars(): Promise<GoogleCalendarInfo[]> {
  const userId = await requireUserId();
  const seen = new Set<string>();
  const all: GoogleCalendarInfo[] = [];

  const primary = await getAuthenticatedCalendar(userId);
  if (primary) {
    try {
      const res = await primary.calendarList.list();
      for (const item of res.data.items ?? []) {
        if (!item.id || seen.has(item.id)) continue;
        if (item.accessRole !== "owner") continue;
        seen.add(item.id);
        all.push({
          id: item.id,
          summary: item.summary || "",
          backgroundColor: item.backgroundColor || "#4285f4",
          primary: !!item.primary,
        });
      }
    } catch {
      // ignore
    }
  }

  const extras = await listExtraGoogleAccounts(userId);
  for (const acc of extras) {
    const calendar = await getCalendarForExtraAccount(acc);
    if (!calendar) continue;
    try {
      const res = await calendar.calendarList.list();
      for (const item of res.data.items ?? []) {
        if (!item.id || seen.has(item.id)) continue;
        if (item.accessRole !== "owner") continue;
        seen.add(item.id);
        const emailTag = acc.email ? ` (${acc.email})` : " (추가 계정)";
        all.push({
          id: item.id,
          summary: `${item.summary || ""}${emailTag}`,
          backgroundColor: item.backgroundColor || "#4285f4",
          primary: false,
        });
      }
    } catch {
      // ignore
    }
  }

  return all;
}

/**
 * @param calendarIds Optional list of `calendars.id` (native UUIDs, unified).
 *   When provided, filters BOTH local events (by calendar_id) AND Google
 *   events (by resolving each native calendar's `google_calendar_id`).
 */
export async function getEvents(
  year: number,
  month: number,
  calendarIds?: string[],
): Promise<Event[]> {
  const userId = await requireUserId();
  return listEventsForUser(userId, year, month, calendarIds, { spanAllDay: true, kstMonth: true });
}

export async function isGoogleCalendarConnected(): Promise<boolean> {
  const userId = await requireUserId();
  const { primaryGoogleConnected } = await import("@/lib/google-tokens");
  return primaryGoogleConnected(userId);
}

export async function disconnectGoogleCalendar(): Promise<void> {
  const userId = await requireUserId();
  // Google 계정의 서드파티 액세스에서도 orbit42 를 지운다.
  const { readPrimaryGoogleTokens, clearPrimaryGoogleTokens } = await import("@/lib/google-tokens");
  const tok = await readPrimaryGoogleTokens(userId);
  const { revokeGoogleToken } = await import("@/lib/google");
  await revokeGoogleToken(tok?.google_refresh_token ?? tok?.google_access_token);
  await clearPrimaryGoogleTokens(userId);
}

export async function getEvent(id: string): Promise<Event | null> {
  const userId = await requireUserId();
  const db = getAdminClient();
  const { data, error } = await db
    .from("events")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .single();
  if (error) return null;
  return { ...data, source: "local" } as Event;
}

export async function createEvent(input: EventInput): Promise<Event> {
  const userId = await requireUserId();
  return createEventForUser(userId, input);
}

/** 일정 patch 중 참석자 스냅샷에도 반영해야 하는 필드만 추린다. */
function snapshotPatch(input: Partial<EventInput>): Partial<EventSnapshot> {
  const out: Partial<EventSnapshot> = {};
  if (input.title !== undefined) out.title = input.title;
  if (input.start_at !== undefined) out.start_at = input.start_at;
  if (input.end_at !== undefined) out.end_at = input.end_at;
  if (input.all_day !== undefined) out.all_day = input.all_day;
  if (input.location !== undefined) out.location = input.location ?? null;
  if (input.description !== undefined) out.description = input.description ?? null;
  return out;
}

// 서버 액션은 아무 JSON 이나 받는다 — 타입이 아니라 이 목록으로 칸을 거른다(보안-7).
const EVENT_PATCH_KEYS = [
  "title", "description", "start_at", "end_at", "all_day", "business_id",
  "calendar_id", "location", "location_lat", "location_lng", "travel_min",
] as const;

function pickEventPatch(input: unknown): Partial<EventInput> {
  return pickKeys<EventInput, (typeof EVENT_PATCH_KEYS)[number]>(input, EVENT_PATCH_KEYS);
}

/** 새 캘린더는 내 것이거나 편집 권한을 받은 것이어야 한다 */
async function assertCalendarWritable(userId: string, calendarId: string) {
  const { data: cal } = await getAdminClient()
    .from("calendars")
    .select("user_id")
    .eq("id", calendarId)
    .maybeSingle();
  if (!cal) throw new Error("선택한 캘린더에 권한이 없어요.");
  if (cal.user_id === userId) return;
  const { canEditCalendar } = await import("@/lib/calendar-members");
  if (!(await canEditCalendar(userId, calendarId))) throw new Error("선택한 캘린더에 권한이 없어요.");
}

export async function updateEvent(id: string, rawInput: Partial<EventInput>): Promise<Event> {
  const userId = await requireUserId();
  const input = pickEventPatch(rawInput);
  if (input.calendar_id) await assertCalendarWritable(userId, input.calendar_id);
  const db = getAdminClient();
  const { data, error } = await db
    .from("events")
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  // 초대한 참석자가 있으면 그쪽 캘린더의 스냅샷도 따라 바꾼다.
  await syncParticipantSnapshots(userId, id, snapshotPatch(input));
  return { ...data, source: "local" } as Event;
}

/**
 * 지우기 되묻기용(⑧ 보완 2): 이 Orbit42 일정(반복이면 어느 회차든)에 내가 남긴 시간 기록 글(사진 기록)이 있는지.
 * 웹 삭제는 반복 일정이면 모든 회차를 지우므로 시리즈 전체로 본다. 내 기록만 읽는다.
 */
export async function hasTimelogPosts(id: string): Promise<boolean> {
  const userId = await requireUserId();
  const m = String(id).replace(/^native:/, "").match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (!m) return false;
  const { data } = await getAdminClient()
    .from("event_posts")
    .select("event_key")
    .eq("user_id", userId)
    .like("event_key", `${m[1]}%`)
    .limit(1);
  return (data ?? []).length > 0;
}

export async function deleteEvent(id: string): Promise<void> {
  const userId = await requireUserId();
  const db = getAdminClient();
  const { data: removed, error } = await db
    .from("events")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) throw new Error(error.message);
  // 지운 일정(반복이면 모든 회차)의 수익 기록도 같이 — 리포트에 남지 않게
  await deleteEarningsForEvents(userId, { seriesId: id });
  // 완료·중요도·별점·알림·시간 기록 글도(⑧) — 일정 행이 실제로 지워졌을 때만.
  // 남의 일정 id 로 부르면 0행 삭제라 정리하지 않는다(그 id 에 남긴 부른 사람의 기록을 지우지 않게, PO 11/24)
  if ((removed ?? []).length > 0) await deleteEventRecords(userId, { seriesId: id });
}

/**
 * Update a Google-owned event. We don't mirror Google events in our DB;
 * we just push the changes through the Calendar API.
 */
export async function updateGoogleEvent(
  gcalId: string,
  eventId: string,
  input: Partial<EventInput>,
  /** true 면 구글이 참석자에게 변경 메일을 보낸다 (앱 하루 보기 드래그 — 확인받은 뒤에만) */
  notifyAttendees = false,
): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const calendar = await getAuthenticatedCalendar(userId);
  if (!calendar) return { error: "Google 캘린더 연결이 필요해요." };
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.summary = input.title;
  if (input.description !== undefined) body.description = input.description ?? "";
  if (input.location !== undefined) body.location = input.location ?? "";
  // 좌표·이동시간은 구글에 쓰지 않고 Orbit42(event_annotations)에만 — applyGoogleEdit 가 저장하고 구글의 예전 orbit42* 를 지운다
  if (input.start_at !== undefined && input.end_at !== undefined) {
    // 종일↔시간을 바꿀 때(all_day 를 보냈을 때)는 반대쪽 칸을 null 로 비운다 — 구글 patch 는 start/end 안의
    // 칸을 합쳐서 남기므로, 안 비우면 date 와 dateTime 이 같이 남아 "Invalid start time" 으로 거절된다(개선-34 실측).
    const switching = input.all_day !== undefined;
    // all_day 를 안 보냈어도 시작·끝이 날짜만이면 종일로 쓴다 — iOS 수정 화면은 종일 여부가 그대로면
    // allDay 를 빼고 날짜만 보내서, dateTime:"2026-11-23" 으로 구글이 400 을 냈다(11/21).
    const allDay = input.all_day ?? (isDateOnly(input.start_at) && isDateOnly(input.end_at));
    if (allDay) {
      body.start = { date: input.start_at.split("T")[0], ...(switching && { dateTime: null, timeZone: null }) };
      // Orbit42 종일 끝은 그날 포함, 구글은 다음 날 — 하루 더해서 쓴다
      body.end = { date: inclusiveAllDayEndToGoogle(input.end_at.split("T")[0]), ...(switching && { dateTime: null, timeZone: null }) };
    } else {
      body.start = { dateTime: input.start_at, timeZone: "Asia/Seoul", ...(switching && { date: null }) };
      body.end = { dateTime: input.end_at, timeZone: "Asia/Seoul", ...(switching && { date: null }) };
    }
  }
  try {
    const { applyGoogleEdit, metaPatchFrom } = await import("@/lib/google-event-meta");
    await applyGoogleEdit({
      userId,
      client: calendar,
      gcalId,
      googleEventId: eventId,
      body,
      meta: metaPatchFrom(input),
      ...(notifyAttendees && { sendUpdates: "all" as const }),
    });
    // 참석자 행은 클라이언트 원형 id(`gcal_*`)로 붙어 있다.
    await syncParticipantSnapshots(
      userId,
      `gcal_${eventId}`,
      snapshotPatch(input),
    );
    return { ok: true };
  } catch (err) {
    console.error("updateGoogleEvent", googleErrorSummary(err));
    return { error: "Google 일정 수정에 실패했어요. 권한이 있는지 확인해주세요." };
  }
}

export async function deleteGoogleEvent(
  gcalId: string,
  eventId: string,
): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const calendar = await getAuthenticatedCalendar(userId);
  if (!calendar) return { error: "Google 캘린더 연결이 필요해요." };
  try {
    await calendar.events.delete({ calendarId: gcalId, eventId });
    await deleteEarningsForEvents(userId, { keys: [`gcal_${eventId}`] });
    return { ok: true };
  } catch (err) {
    console.error("deleteGoogleEvent", googleErrorSummary(err));
    return { error: "Google 일정 삭제에 실패했어요. 권한이 있는지 확인해주세요." };
  }
}

// ─── 참석자 · 받은 초대 ──────────────────────────────────────
//
// iOS 는 /api/v1/... 을 쓰지만 그쪽은 베어러 토큰 전용이라 쿠키 세션인 웹에서는
// 못 부른다. 웹은 같은 lib 함수를 서버 액션으로 감싸 쓴다.

export type ParticipantView = {
  id: string;
  status: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  email: string | null;
};

export type InviteView = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string | null;
  description: string | null;
  status: "invited" | "accepted";
  inviterUsername: string | null;
  inviterName: string | null;
  inviterAvatar: string | null;
};

export type PersonSuggestion = {
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
};

type EventSnapshotInput = {
  title: string;
  startAt: string;
  endAt: string | null;
  allDay: boolean;
  /** 장소·메모는 저장하지 않고 초대 메일에만 실린다. */
  location?: string | null;
  description?: string | null;
};

function snapshotOf(s: EventSnapshotInput) {
  return {
    title: s.title.slice(0, 200),
    start_at: s.startAt,
    end_at: s.endAt,
    all_day: s.allDay,
    location: s.location ? s.location.slice(0, 200) : null,
    description: s.description ? s.description.slice(0, 1000) : null,
  };
}

export async function listEventParticipants(
  eventKey: string,
): Promise<ParticipantView[]> {
  const userId = await requireUserId();
  const { listParticipants } = await import("@/lib/event-participants");
  return listParticipants(userId, eventKey);
}

const INVITES_PER_EVENT = 30;
const INVITES_PER_DAY = 50;

/** 초대해도 되면 null, 아니면 이유 */
async function checkInviteAllowed(userId: string, eventKey: string): Promise<string | null> {
  if (typeof eventKey !== "string" || !eventKey || eventKey.length > 300) return "일정을 찾을 수 없어요.";
  const db = getAdminClient();
  // Orbit42 일정(반복 회차 포함)은 내 것인지 본다. 구글 일정(gcal_)은 내 구글 계정의 일정 키라 표만 내 것으로 남는다.
  if (!eventKey.startsWith("gcal_")) {
    const { seriesIdOf } = await import("@/lib/recurrence");
    const { data: ev } = await db
      .from("events")
      .select("id")
      .eq("id", seriesIdOf(eventKey))
      .eq("user_id", userId)
      .maybeSingle();
    if (!ev) return "내 일정에만 초대할 수 있어요.";
  }
  const dayAgo = new Date(Date.now() - 24 * 3600_000).toISOString();
  const [{ count: perEvent }, { count: perDay }] = await Promise.all([
    db.from("event_participants").select("id", { count: "exact", head: true }).eq("owner_id", userId).eq("event_key", eventKey),
    db.from("event_participants").select("id", { count: "exact", head: true }).eq("owner_id", userId).gte("created_at", dayAgo),
  ]);
  if ((perEvent ?? 0) >= INVITES_PER_EVENT) return `한 일정에는 ${INVITES_PER_EVENT}명까지 초대할 수 있어요.`;
  if ((perDay ?? 0) >= INVITES_PER_DAY) return "오늘은 초대를 더 보낼 수 없어요. 내일 다시 시도해 주세요.";
  return null;
}

export async function addEventParticipant(
  eventKey: string,
  snapshot: EventSnapshotInput,
  target: { username?: string; email?: string },
): Promise<{ participants: ParticipantView[] } | { error: string }> {
  const userId = await requireUserId();
  // 보안-7: 내 일정에만, 초대(특히 메일)는 일정당·하루당 횟수 제한 — Orbit42 이름으로 스팸이 나가지 않게
  const gate = await checkInviteAllowed(userId, eventKey);
  if (gate) return { error: gate };
  const {
    addParticipantByUsername,
    addParticipantByEmail,
    listParticipants,
  } = await import("@/lib/event-participants");
  const snap = snapshotOf(snapshot);
  const result = target.username
    ? await addParticipantByUsername(userId, eventKey, snap, target.username)
    : target.email
      ? await addParticipantByEmail(userId, eventKey, snap, target.email)
      : { error: "초대할 사람을 선택해주세요." };
  if ("error" in result) return { error: result.error };
  return { participants: await listParticipants(userId, eventKey) };
}

export async function removeEventParticipant(
  eventKey: string,
  participantRowId: string,
): Promise<{ participants: ParticipantView[] } | { error: string }> {
  const userId = await requireUserId();
  const { removeParticipant, listParticipants } = await import(
    "@/lib/event-participants"
  );
  const result = await removeParticipant(userId, eventKey, participantRowId);
  if ("error" in result) return { error: result.error };
  return { participants: await listParticipants(userId, eventKey) };
}

/** 참석자 검색 — 통합 검색의 사람 결과에서 나 자신만 뺀다. */
export async function searchPeopleToInvite(
  q: string,
): Promise<PersonSuggestion[]> {
  const query = q.trim();
  if (query.length < 1) return [];
  const { getSession } = await import("@/lib/auth");
  const [session, { searchAll }] = await Promise.all([
    getSession(),
    import("@/lib/search"),
  ]);
  const { users } = await searchAll(query, session?.username);
  return users
    .filter((u) => u.username !== session?.username)
    .slice(0, 6)
    .map((u) => ({
      username: u.username,
      displayName: u.display_name,
      avatarUrl: u.avatar_url,
    }));
}

/** 내가 초대받은 일정 (거절 제외) — 캘린더에 겹쳐 그린다. */
export async function getMyInvites(
  rangeStartIso: string,
  rangeEndIso: string,
): Promise<InviteView[]> {
  const userId = await requireUserId();
  const { listMyInvites } = await import("@/lib/event-participants");
  return listMyInvites(
    userId,
    new Date(rangeStartIso),
    new Date(rangeEndIso),
  );
}

export async function respondToEventInvite(
  participationId: string,
  status: "accepted" | "declined",
): Promise<{ ok: true } | { error: string }> {
  const userId = await requireUserId();
  const { respondToInvite } = await import("@/lib/event-participants");
  return respondToInvite(userId, participationId, status);
}

export async function fetchWeekDays(
  username: string,
  weekStartIso: string,
  calendarIds?: string[],
) {
  const { getProfileWeek } = await import("@/lib/profile-week");
  const weekStart = new Date(weekStartIso);
  const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60_000);
  return getProfileWeek(username, weekStart, weekEnd, calendarIds);
}
