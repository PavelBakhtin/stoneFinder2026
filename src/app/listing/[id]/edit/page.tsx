import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { updateListing } from "@/app/actions";
import { ListingForm } from "@/components/listings/ListingForm";
import { createClient } from "@/lib/supabase/server";

type Props = {
  searchParams: Promise<{ save?: string }>;
  params: Promise<{
    id: string;
  }>;
};

export default async function EditListingPage({ params, searchParams }: Props) {
  const [{ id }, { save }] = await Promise.all([params, searchParams]);
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=/listing/${id}/edit`);
  }

  const { data: listing, error } = await supabase
    .from("listings")
    .select(
      `
        *,
        listing_images (
          image_url,
          position
        )
      `,
    )
    .eq("id", id)
    .eq("user_id", user.id)
    .single();

  if (error || !listing) {
    notFound();
  }

  const initialImages =
    listing.listing_images && listing.listing_images.length > 0
      ? listing.listing_images
          .slice()
          .sort(
            (a: { position: number }, b: { position: number }) =>
              a.position - b.position,
          )
          .map((image: { image_url: string }) => image.image_url)
      : listing.image_url
        ? [listing.image_url]
        : [];

  return (
    <main className="mx-auto max-w-2xl p-6">
      <Link
        href={`/listing/${id}`}
        className="mb-6 inline-block text-sm text-gray-600 transition hover:text-black"
      >
        ← Назад
      </Link>

      <h1 className="mb-6 text-3xl font-bold">Редагувати оголошення</h1>

      {save === "conflict" && (
        <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm">
          Оголошення вже змінили в іншій вкладці або на іншому пристрої.
          Перевір актуальні дані нижче й повтори свої зміни.
        </p>
      )}
      {save === "failed" && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm">
          Не вдалося зберегти зміни. Перевір оголошення та спробуй ще раз.
        </p>
      )}

      <ListingForm
        key={listing.edit_version}
        action={updateListing.bind(null, id, listing.edit_version)}
        listing={listing}
        showImageInput
        initialImages={initialImages}
        buttonText="Зберегти"
      />
    </main>
  );
}
