"use client";

import { useEffect } from "react";

type Props = {
  isAuthenticated: boolean;
};

export function PushSubscriptionSync({ isAuthenticated }: Props) {
  useEffect(() => {
    if (!isAuthenticated) return;

    const controller = new AbortController();
    let cancelled = false;

    function handleLogoutStart() {
      cancelled = true;
      controller.abort();
    }

    window.addEventListener("stonefinder:logout-start", handleLogoutStart);

    async function syncExistingSubscription() {
      const supported =
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window;

      if (!supported || Notification.permission !== "granted") {
        return;
      }

      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();

        if (!subscription || cancelled) return;

        const response = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(subscription.toJSON()),
          signal: controller.signal,
        });

        if (!response.ok && !cancelled) {
          console.error(
            "Не вдалося синхронізувати push-підписку з поточним акаунтом",
          );
        }
      } catch (error) {
        if (
          !cancelled &&
          !(error instanceof DOMException && error.name === "AbortError")
        ) {
          console.error("Не вдалося синхронізувати push-підписку", error);
        }
      }
    }

    void syncExistingSubscription();

    return () => {
      cancelled = true;
      controller.abort();
      window.removeEventListener("stonefinder:logout-start", handleLogoutStart);
    };
  }, [isAuthenticated]);

  return null;
}
