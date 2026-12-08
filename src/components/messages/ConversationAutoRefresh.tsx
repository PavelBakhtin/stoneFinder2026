"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { createClient } from "@/lib/supabase/client";

export function ConversationAutoRefresh({ conversationId, unreadId }: {
  conversationId: string;
  unreadId?: string;
}) {
  const router = useRouter();

  useEffect(() => {
    let marking = false;
    let read = false;
    let active = true;

    async function refresh(poll: boolean) {
      if (document.visibilityState !== "visible" || marking) return;
      if (unreadId && !read) {
        marking = true;
        try {
          const { error } = await createClient().rpc("mark_conversation_read", {
            p_conversation_id: conversationId,
          });
          read = !error;
        } finally {
          marking = false;
        }
      }
      if (active && (poll || read)) router.refresh();
    }

    const onVisible = () => void refresh(true);
    void refresh(false);
    document.addEventListener("visibilitychange", onVisible);
    const interval = window.setInterval(onVisible, 12_000);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [conversationId, unreadId, router]);

  return null;
}
