"use client";

import Image from "next/image";
import { ChangeEvent, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { uploadListingImages } from "@/lib/uploadListingImages";

type Props = {
  imageUrls: string[];
  isUploading: boolean;
  onUploadingChange: (value: boolean) => void;
  maxImages?: number;
  onChange: (urls: string[]) => void;
};

export function PhotoUploader({
  imageUrls,
  isUploading,
  onUploadingChange,
  maxImages = 3,
  onChange,
}: Props) {
  const { pending } = useFormStatus();
  const [error, setError] = useState("");

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);

    event.target.value = "";

    if (pending || isUploading || files.length === 0) {
      return;
    }

    if (files.length > maxImages) {
      setError(`Максимум ${maxImages} фото`);
      return;
    }

    setError("");
    onUploadingChange(true);

    try {
      const currentCount = imageUrls.length;

      if (currentCount + files.length > maxImages) {
        throw new Error(`Максимум ${maxImages} фотографії`);
      }

      const uploadedUrls = await uploadListingImages(files);

      const updatedUrls = [...imageUrls, ...uploadedUrls];

      onChange(updatedUrls);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження");
    } finally {
      onUploadingChange(false);
    }
  }

  function removeImage(index: number) {
    const updated = imageUrls.filter((_, i) => i !== index);

    onChange(updated);
  }
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-4">
      <label className="block">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          disabled={isUploading || pending}
          onChange={handleFiles}
        />

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={isUploading || pending}
          className="w-full rounded-xl border-2 border-dashed border-gray-300 p-6 text-center transition hover:border-black hover:bg-gray-50 disabled:opacity-50"
        >
          <span className="flex items-center justify-center gap-2">
            {isUploading && <LoadingSpinner className="h-5 w-5" />}
            <span>
              {isUploading
                ? "Завантаження..."
                : imageUrls.length === 0
                  ? "🖼 Додати фотографії"
                  : "🖼 Додати ще фотографії"}
            </span>
          </span>
        </button>

        <p className="text-sm text-gray-500">
          {imageUrls.length} / {maxImages} фотографій
        </p>
      </label>


      {error && <p className="text-sm text-red-600">{error}</p>}

      {imageUrls.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {imageUrls.map((url, index) => (
            <div
              key={url}
              className="relative aspect-square overflow-hidden rounded-lg border"
            >
              <Image
                src={url}
                alt={`Фото ${index + 1}`}
                fill
                sizes="200px"
                className="object-cover"
              />

              <button
                type="button"
                disabled={isUploading || pending}
                onClick={() => removeImage(index)}
                className="absolute right-2 top-2 rounded-full bg-white/90 px-2 py-1 text-xs shadow"
              >
                ✕
              </button>

              {index === 0 && (
                <div className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-1 text-xs text-white">
                  Головне
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
