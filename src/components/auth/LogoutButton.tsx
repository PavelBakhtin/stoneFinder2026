"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { signOut } from "@/lib/supabase/signOut";

export function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const [errorMessage, setErrorMessage] = useState("");

  async function handleLogout() {
    if (pending) return;

    setPending(true);
    setErrorMessage("");
    try {
      await signOut();
      router.replace("/");
      router.refresh();
    } catch (error) {
      console.error("Не вдалося вийти з облікового запису", error);
      setErrorMessage("Не вдалося вийти. Спробуй ще раз.");
      setPending(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleLogout}
        disabled={pending}
        aria-disabled={pending}
        className="w-full rounded-lg border border-gray-300 px-5 py-3 text-sm font-medium transition hover:bg-gray-50 disabled:cursor-wait disabled:opacity-60 sm:w-auto"
      >
        <span className="flex items-center justify-center gap-2">
          {pending && <LoadingSpinner className="h-4 w-4" />}
          <span>{pending ? "Виходимо…" : "Вийти з облікового запису"}</span>
        </span>
      </button>
      {errorMessage && <p role="alert">{errorMessage}</p>}
    </div>
  );
}
