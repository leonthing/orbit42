import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { getSession, getProfile } from "@/lib/auth";
import { unreadMessageCount } from "@/lib/messages";
import { unreadNotificationCount } from "@/lib/notifications";

export default async function NotificationsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent("/notifications")}`);
  const [viewer, unread, unreadN] = await Promise.all([
    getProfile(session.username),
    unreadMessageCount(),
    unreadNotificationCount(),
  ]);
  return (
    <AppShell
      viewerUsername={session.username}
      viewerDisplayName={viewer?.display_name || session.username}
      viewerAvatarUrl={(viewer?.avatar_url as string | null) ?? null}
      unreadMessages={unread}
      unreadNotifications={unreadN}
    >
      {children}
    </AppShell>
  );
}
