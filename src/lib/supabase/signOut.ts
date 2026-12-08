import { createClient } from "./client";

export async function signOut() {
  window.dispatchEvent(new Event("stonefinder:logout-start"));

  let subscription: PushSubscription | null = null;

  if (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  ) {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      subscription = (await registration?.pushManager.getSubscription()) ?? null;
    } catch (error) {
      console.error(
        "Не вдалося прочитати push-підписку перед виходом",
        error,
      );
    }
  }

  if (subscription) {
    try {
      const response = await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });

      const result = (await response.json()) as {
        error?: string;
        removed?: boolean;
      };

      if (!response.ok || !result.removed) {
        // If the endpoint could not be safely detached from this account,
        // invalidate it in the browser so another account cannot keep
        // receiving notifications on this device.
        await subscription.unsubscribe().catch(() => undefined);
      }
    } catch {
      await subscription.unsubscribe().catch(() => undefined);
    }
  }

  const supabase = createClient();
  const { error } = await supabase.auth.signOut();

  if (error) {
    throw error;
  }
}
