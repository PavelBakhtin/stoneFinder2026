"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

export function MessageInboxSync({ userId, unreadCount }: {
  userId: string;
  unreadCount: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    let active = true;
    let busy = false;
    const supabase = createClient();
    async function sync() {
      if (!active || busy || document.visibilityState !== "visible") return;
      if (pathname.startsWith("/messages/")) return;
      busy = true;
      try {
        const { count, error } = await supabase.from("messages")
          .select("id", { count: "exact", head: true })
          .eq("recipient_user_id", userId).is("read_at", null);
        if (active && !error && (count !== unreadCount || pathname === "/messages")) {
          router.refresh();
        }
      } finally {
        busy = false;
      }
    }
    const tick = () => void sync().catch(console.error);
    const interval = window.setInterval(tick, 5000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    tick();
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [userId, unreadCount, pathname, router]);
  return null;
}
