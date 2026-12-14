import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, getSessionUser } from "@/lib/db";
import { StudioApp } from "@/components/studio/StudioApp";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const user = getSessionUser(token);

  return <StudioApp initialUser={user} />;
}
