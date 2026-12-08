"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

function getOptionalString(formData: FormData, field: string) {
  const value = formData.get(field)?.toString().trim();

  return value ? value : null;
}

function getOptionalNumber(formData: FormData, field: string) {
  const value = formData.get(field)?.toString().trim();

  if (!value) {
    return null;
  }

  const parsedValue = Number(value);

  return Number.isFinite(parsedValue) ? parsedValue : null;
}

function getOwnedStoragePath(value: string, userId: string) {
  try {
    const url = new URL(value);
    const project = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
    const bucket = "/storage/v1/object/public/listing-images/";
    if (url.origin !== project.origin || !url.pathname.startsWith(bucket)) return null;

    const path = decodeURIComponent(url.pathname.slice(bucket.length));
    const parts = path.split("/");
    if (parts.length !== 3 || parts[0] !== "listings" || parts[1] !== userId ||
        !parts[2] || parts[2] === "." || parts[2] === ".." || parts[2].includes("\\")) return null;
    return path;
  } catch {
    return null;
  }
}

export async function deleteListing(id: string) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { error } = await supabase
    .from("listings")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/");
  revalidatePath("/my-listings");
  revalidatePath("/matches");

  redirect("/");
}

export async function updateListing(id: string, version: number, formData: FormData) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=/listing/${id}/edit`);
  }

  const listingType = String(formData.get("listing_type"));
  const isOffer = listingType === "OFFER";

  const imageUrls = isOffer
    ? [
        ...new Set(
          formData
            .getAll("image_urls")
            .map(String)
            .filter(Boolean),
        ),
      ]
    : [];

  if (imageUrls.length > 3) {
    throw new Error("Максимум 3 фотографії");
  }

  const { data, error } = await supabase.rpc("update_listing_with_images", {
    p_listing_id: id,
    p_expected_version: version,
    p_image_urls: imageUrls,
    p_fields: {
      listing_type: listingType,
      material_type: String(formData.get("material_type")),
      manufacturer: getOptionalString(formData, "manufacturer"),
      decor: String(formData.get("decor")).trim(),
      length: Number(formData.get("length")),
      width: Number(formData.get("width")),
      thickness: getOptionalNumber(formData, "thickness"),
      price: isOffer ? getOptionalNumber(formData, "price") : null,
      price_currency: isOffer
        ? String(formData.get("price_currency") || "UAH")
        : null,
      city: String(formData.get("city")),
      phone: String(formData.get("phone")).trim(),
      description: getOptionalString(formData, "description"),
    },
  });

  if (error) {
    if (error.code === "P0002") redirect("/my-listings");
    const reason = error.code === "SF001" ? "conflict" : "failed";
    if (reason === "failed") console.error("Не вдалося оновити оголошення", error.code);
    redirect(`/listing/${id}/edit?save=${reason}`);
  }

  // Storage is external to the database transaction. Clean up only after commit.
  const removedPaths = ((data ?? []) as string[])
    .map((url) => getOwnedStoragePath(url, user.id))
    .filter((path): path is string => path !== null);

  if (removedPaths.length > 0) {
    try {
      const { error: cleanupError } = await supabase.storage.from("listing-images").remove(removedPaths);
      if (cleanupError) console.warn("Не вдалося прибрати старі файли фото", id);
    } catch {
      console.warn("Storage недоступний для очищення старих фото", id);
    }
  }

  revalidatePath("/");
  revalidatePath("/my-listings");
  revalidatePath("/matches");
  revalidatePath(`/listing/${id}`);
  revalidatePath(`/user/${user.id}`);

  redirect(`/listing/${id}`);
}
