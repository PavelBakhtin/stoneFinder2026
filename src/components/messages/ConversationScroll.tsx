"use client";

import { useEffect, useRef } from "react";

export function ConversationScroll({
  conversationId,
  lastMessageId,
  lastMessageIsMine,
}: {
  conversationId: string;
  lastMessageId?: string;
  lastMessageIsMine: boolean;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const previous = useRef<{
    conversationId: string;
    messageId?: string;
  } | null>(null);

  useEffect(() => {
    const trackScroll = () => {
      const end = endRef.current;
      if (!end) return;
      nearBottom.current =
        end.getBoundingClientRect().bottom <= window.innerHeight + 120;
    };

    window.addEventListener("scroll", trackScroll, { passive: true });
    return () => window.removeEventListener("scroll", trackScroll);
  }, []);

  useEffect(() => {
    const initial = previous.current?.conversationId !== conversationId;
    const changed = previous.current?.messageId !== lastMessageId;
    previous.current = { conversationId, messageId: lastMessageId };

    if (
      lastMessageId &&
      (initial || (changed && (nearBottom.current || lastMessageIsMine)))
    ) {
      endRef.current?.scrollIntoView({ block: "end", behavior: "instant" });
      nearBottom.current = true;
    }
  }, [conversationId, lastMessageId, lastMessageIsMine]);

  return <div ref={endRef} aria-hidden="true" />;
}
