import { errorSummary } from "@/lib/log-safe";
import { getAdminClient } from "@/lib/supabase";
import { parseOccurrenceId } from "@/lib/recurrence";

/**
 * Orbit42 일정을 지운 뒤 그 일정에 딸린 기록을 같이 지운다(⑧, PO 11/24):
 * 완료(event_completions, 키 'local:<id>'), 중요도·별점·알림(event_annotations), 시간 기록 글(event_posts — 사진 파일도).
 * 키는 클라이언트 원형 id(uuid · 회차 id '<uuid>_<날짜>'). Google 일정 키(gcal_…)는 건드리지 않는다.
 * 수익(event_earnings)은 deleteEarningsForEvents 몫, 자산 분류는 이번 범위 밖.
 * 반드시 일정 삭제가 성공한 뒤에 부른다. 실패해도 던지지 않고 로그만(삭제 응답은 성공 그대로).
 */
export type RecordsTarget =
  | { keys: string[] }
  /** 시리즈 키와 회차 키. from 이 있으면 그 원래 시작 이후 회차만, includeSeriesKey=false 면 시리즈 키(앞 회차 없는 기본 키)는 남긴다 */
  | { seriesId: string; from?: Date; includeSeriesKey?: boolean };

const RAW_TABLES = ["event_annotations", "event_posts"] as const;

function matches(seriesId: string, from: Date | undefined, includeSeriesKey: boolean) {
  return (k: string) => {
    if (k === seriesId) return includeSeriesKey;
    const occ = parseOccurrenceId(k);
    if (!occ || occ.seriesId !== seriesId) return false;
    return !from || occ.originalStart.getTime() >= from.getTime();
  };
}

export async function deleteEventRecords(userId: string, target: RecordsTarget): Promise<void> {
  const db = getAdminClient();
  try {
    let pick: (k: string) => boolean;
    let likeRaw: string | null = null;
    if ("keys" in target) {
      const set = new Set(target.keys.filter((k) => k && !k.startsWith("gcal_")));
      if (set.size === 0) return;
      pick = (k) => set.has(k);
    } else {
      const { seriesId, from, includeSeriesKey = true } = target;
      if (!/^[0-9a-f-]{36}$/i.test(seriesId)) return; // Orbit42 일정 id 만
      pick = matches(seriesId, from, includeSeriesKey);
      likeRaw = `${seriesId}%`;
    }
    const keysIn = async (table: string, prefix: string): Promise<string[]> => {
      let q = db.from(table).select("event_key").eq("user_id", userId);
      if (likeRaw) q = q.like("event_key", prefix + likeRaw);
      else q = q.in("event_key", Array.from((target as { keys: string[] }).keys).filter((k) => !k.startsWith("gcal_")).map((k) => prefix + k));
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []).map((r) => String(r.event_key)).filter((k) => pick(k.slice(prefix.length)));
    };

    // 완료
    const comp = await keysIn("event_completions", "local:");
    if (comp.length) {
      const { error } = await db.from("event_completions").delete().eq("user_id", userId).in("event_key", comp);
      if (error) console.error("deleteEventRecords completions", errorSummary(error));
    }
    // 중요도·별점·알림
    const ann = await keysIn(RAW_TABLES[0], "");
    if (ann.length) {
      const { error } = await db.from("event_annotations").delete().eq("user_id", userId).in("event_key", ann);
      if (error) console.error("deleteEventRecords annotations", errorSummary(error));
    }
    // 시간 기록 글 — 글 삭제와 같은 함수(본인 접두의 저장소 사진부터 지움)
    const posts = await keysIn(RAW_TABLES[1], "");
    if (posts.length) {
      const { deleteEventPost } = await import("@/lib/event-posts");
      for (const k of posts) {
        const r = await deleteEventPost(userId, k);
        if ("error" in r) console.error("deleteEventRecords event_post", r.error);
      }
    }
  } catch (err) {
    console.error("deleteEventRecords", errorSummary(err));
  }
}

/**
 * 예약 취소·결제 만료로 예약에 딸린 일정(호스트·게스트 사본)을 지울 때 — 지울 일정의 주인·id 를 먼저 읽고,
 * 삭제가 성공한 뒤에만 각자의 기록을 지운다.
 */
export async function deleteBookingEvents(bookingId: string): Promise<void> {
  const db = getAdminClient();
  const { data: rows } = await db.from("events").select("id, user_id").eq("booking_id", bookingId);
  const { error } = await db.from("events").delete().eq("booking_id", bookingId);
  if (error) {
    console.error("deleteBookingEvents", errorSummary(error));
    return;
  }
  for (const r of rows ?? []) await deleteEventRecords(r.user_id as string, { seriesId: r.id as string });
}
