/**
 * 사진을 지우거나 바꿀 때 저장소의 옛 파일을 지운다(⑨ PO 11/24) — DB 의 주소를 먼저 바꾼 뒤 부른다.
 * 그 사람 폴더(prefix) 안의 파일만, 그리고 예약 링크 사진은 다른 링크가 같은 주소를 쓰고 있으면 남긴다(링크 복사는 주소를 같이 씀).
 * 실패해도 던지지 않는다 — 기록만 남긴다(사용자 동작은 이미 끝났으므로).
 */
import { errorSummary } from "@/lib/log-safe";
import { getAdminClient } from "@/lib/supabase";

/** 공개 주소 → 버킷 안 경로. 그 버킷 주소가 아니면 null */
export function storageKeyOf(bucket: string, url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = `/object/public/${bucket}/`;
  const i = url.indexOf(marker);
  if (i < 0) return null;
  return decodeURIComponent(url.slice(i + marker.length)).split("?")[0] || null;
}

/** prefix(예: `${userId}/`) 안의 파일 하나를 지운다 */
export async function removeOwnFile(bucket: string, url: string | null | undefined, prefix: string): Promise<void> {
  const key = storageKeyOf(bucket, url);
  if (!key || !key.startsWith(prefix) || key.includes("..")) return;
  const { error } = await getAdminClient().storage.from(bucket).remove([key]);
  if (error) console.error("storage cleanup", bucket, errorSummary(error));
}

/** 예약 링크 사진 — 내 다른 링크가 아직 쓰지 않는 것만 지운다(slot-media/<userId>/) */
export async function removeSlotImagesIfUnused(userId: string, urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  const db = getAdminClient();
  const { data, error } = await db.from("time_slots").select("image_urls").eq("host_id", userId);
  if (error) { console.error("storage cleanup slots", errorSummary(error)); return; }
  const inUse = new Set((data ?? []).flatMap((r) => (r.image_urls as string[] | null) ?? []));
  for (const u of urls) if (!inUse.has(u)) await removeOwnFile("slot-media", u, `${userId}/`);
}
