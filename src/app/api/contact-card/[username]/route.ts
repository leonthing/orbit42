import { getSession } from "@/lib/auth";
import { buildVCard } from "@/lib/contact-info";
import { visibleContactFor } from "@/lib/contact-info-server";

export const dynamic = "force-dynamic";

/** '연락처에 저장' — 공개한 칸만 든 vCard. 보는 사람에 따라 달라서(차단) 캐시하지 않는다. */
export async function GET(_req: Request, { params }: { params: { username: string } }) {
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
  const session = await getSession();
  const found = await visibleContactFor(params.username, session?.username ?? null);
  if (!found) return new Response("Not found", { status: 404, headers });
  const file = encodeURIComponent(`${found.name}.vcf`);
  return new Response(buildVCard(found.name, found.contact), {
    headers: {
      ...headers,
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": `attachment; filename="contact.vcf"; filename*=UTF-8''${file}`,
    },
  });
}
