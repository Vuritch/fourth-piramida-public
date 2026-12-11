import { getCurrentSession } from "@/lib/auth-server";
import { NotFoundView, type NotFoundUser } from "@/components/not-found-view";

export default async function NotFound() {
  let user: NotFoundUser = null;

  try {
    const session = await getCurrentSession();
    if (session?.user) {
      user = {
        name: session.user.name,
        email: session.user.email,
        role: session.user.role,
      };
    }
  } catch {
    user = null;
  }

  return <NotFoundView user={user} />;
}
