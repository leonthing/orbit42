import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getProfile, getSession } from "@/lib/auth";
import { getUserId } from "@/lib/db";
import { contactOpenFor } from "@/lib/contact-access";
import { getMyContactForm } from "@/lib/contact-info-server";
import { displayCustomLinks } from "@/lib/custom-links";
import { getAdminClient } from "@/lib/supabase";
import { AvatarUploader } from "../settings/AvatarUploader";
import { LinkThemePicker } from "../settings/LinkThemePicker";
import { ProfileEditForm } from "./ProfileEditForm";

export const metadata: Metadata = { title: "프로필 편집" };
export const dynamic = "force-dynamic";

/** 프로필 편집(12/17 정리) — 남에게 보이는 내 것: 사진, 이름·소개, 관심사, 소셜 링크·연락 정보, 경력·학력, 공개 페이지 꾸미기 */
export default async function ProfileEditPage({ params }: { params: { username: string } }) {
  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/${params.username}/edit`)}`);
  if (session.username !== params.username) redirect(`/${encodeURIComponent(session.username)}/edit`);
  const profile = await getProfile(params.username);
  if (!profile) notFound();
  const userId = await getUserId();
  const contact = userId && contactOpenFor(userId) ? await getMyContactForm(userId) : null;
  const { data: row } = userId
    ? await getAdminClient().from("users").select("custom_links, link_theme").eq("id", userId).single()
    : { data: null };
  const r = row as { custom_links?: unknown; link_theme?: string | null } | null;

  return (
    <div className="mx-auto w-full min-w-0 max-w-2xl" data-testid="profileEditPage">
      <div className="mb-5 flex items-center justify-between max-md:justify-end">
        <h1 className="text-2xl font-bold text-charcoal-100 max-md:sr-only">프로필 편집</h1>
        <Link href={`/${params.username}?view=guest`} className="min-h-11 py-2 text-sm font-medium text-navy-500 dark:text-navy-300">
          내 공개 페이지 보기 →
        </Link>
      </div>
      <section id="profile" className="mb-8 scroll-mt-16">
        <AvatarUploader initialUrl={(profile.avatar_url as string | null) ?? null} name={profile.display_name || profile.username} />
      </section>
      <ProfileEditForm
        displayName={profile.display_name || ""}
        bio={profile.bio || ""}
        socialLinks={profile.social_links || {}}
        education={profile.education || []}
        experience={profile.experience || []}
        interests={profile.interests || []}
        contact={contact}
        customLinks={displayCustomLinks(r?.custom_links)}
        themeSlot={<LinkThemePicker username={profile.username} current={r?.link_theme ?? null} />}
      />
    </div>
  );
}
