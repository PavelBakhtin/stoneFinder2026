"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

type InboxSnapshot = {
  latestId: string | null;
  updatedAt: string | null;
};

export function MessageInboxSync({
  userId,
  unreadCount,
  inboxSnapshot,
}: {
  userId: string;
  unreadCount: number;
  inboxSnapshot?: InboxSnapshot;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isInboxSync = inboxSnapshot !== undefined;
  const latestId = inboxSnapshot?.latestId;
  const updatedAt = inboxSnapshot?.updatedAt;

  useEffect(() => {
    // The inbox owns its polling. Elsewhere only check the header badge.
    if ((pathname === "/messages") !== isInboxSync) return;

    let active = true;
    let busy = false;
    let lastFullRefresh = Date.now();
    const supabase = createClient();

    async function sync() {
      if (!active || busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const unreadQuery = supabase.from("messages")
          .select("id", { count: "exact", head: true })
          .eq("recipient_user_id", userId).is("read_at", null);

        const [unread, latest] = await Promise.all([
          unreadQuery,
          isInboxSync
            ? supabase.from("conversations")
                .select("id, updated_at")
                .order("updated_at", { ascending: false })
                .order("id", { ascending: false })
                .limit(1).maybeSingle()
            : Promise.resolve(null),
        ]);

        if (!active) return;

        const unreadChanged = !unread.error && (unread.count ?? 0) !== unreadCount;
        const activityChanged = latest && !latest.error &&
          ((latest.data?.id ?? null) !== latestId ||
           (latest.data?.updated_at ?? null) !== updatedAt);
        // Reconcile less common changes (e.g. listing deletion or profile edits).
        const reconcile = isInboxSync && Date.now() - lastFullRefresh >= 60_000;

        if (unreadChanged || activityChanged || reconcile) {
          lastFullRefresh = Date.now();
          router.refresh();
        }
      } finally {
        busy = false;
      }
    }

    const tick = () => void sync().catch(console.error);
    const interval = window.setInterval(tick, 5_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    tick();

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [userId, unreadCount, pathname, router, isInboxSync, latestId, updatedAt]);

  return null;
}
