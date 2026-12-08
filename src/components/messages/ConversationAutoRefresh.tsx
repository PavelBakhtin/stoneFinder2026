"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

export function ConversationAutoRefresh({
  conversationId,
  unreadId,
  lastMessageId,
}: {
  conversationId: string;
  unreadId?: string;
  lastMessageId?: string;
}) {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    let busy = false;
    let read = false;
    let lastFullRefresh = Date.now();
    const supabase = createClient();

    async function sync() {
      if (!active || busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        let markedRead = false;
        if (unreadId && !read) {
          const { error } = await supabase.rpc("mark_conversation_read", {
            p_conversation_id: conversationId,
          });
          read = !error;
          markedRead = read;
        }

        if (!active) return;

        const { data, error } = await supabase
          .from("messages")
          .select("id")
          .eq("conversation_id", conversationId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!active) return;

        const changed = !error && (data?.id ?? undefined) !== lastMessageId;
        const reconcile = Date.now() - lastFullRefresh >= 60_000;

        if (markedRead || changed || reconcile) {
          lastFullRefresh = Date.now();
          router.refresh();
        }
      } finally {
        busy = false;
      }
    }

    const tick = () => void sync().catch(console.error);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    const interval = window.setInterval(tick, 5_000);
    tick();

    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [conversationId, unreadId, lastMessageId, router]);

  return null;
}
