export const ANIMAL_DOCUMENTS_BUCKET = "animal-documents";
export const ANIMAL_PHOTOS_BUCKET = "animal-photos";
export const HORSE_DOCUMENTS_BUCKET = "horse-documents";
export const DOCUMENT_BUCKETS = [ANIMAL_DOCUMENTS_BUCKET, HORSE_DOCUMENTS_BUCKET];
export const DOCUMENT_SIGNED_URL_SECONDS = 120;
export const DOCUMENT_MAX_BYTES = 15728640;
export const PHOTO_MAX_BYTES = 20971520;

const EXT_MIME = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  heif: "image/heif",
  webp: "image/webp",
  gif: "image/gif",
};

const DOCUMENT_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/heic",
  "image/heif",
  "image/webp",
  "image/gif",
]);

const PHOTO_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/heic",
  "image/heif",
  "image/webp",
  "image/gif",
]);

export function fileExtension(name) {
  const base = String(name || "").split("?")[0];
  const parts = base.split(".");
  if (parts.length < 2) return "";
  return parts.pop().toLowerCase();
}

export function mimeTypeForUpload(file, fallback = "application/octet-stream") {
  const raw = String(file?.type || "").toLowerCase().trim();
  if (raw && raw !== "application/octet-stream") return raw;
  return EXT_MIME[fileExtension(file?.name)] || fallback;
}

export function assertUploadAllowed(file, kind) {
  const mime = mimeTypeForUpload(file, "");
  const allowed = kind === "photo" ? PHOTO_MIMES : DOCUMENT_MIMES;
  const maxBytes = kind === "photo" ? PHOTO_MAX_BYTES : DOCUMENT_MAX_BYTES;
  if (!allowed.has(mime)) {
    throw new Error(kind === "photo"
      ? "Photos must be a JPEG, PNG, HEIC, WebP, or GIF image."
      : "Documents must be a PDF or a JPEG, PNG, HEIC, WebP, or GIF image.");
  }
  if (Number(file?.size) > maxBytes) {
    throw new Error(kind === "photo"
      ? "Photos must be 20 MB or smaller."
      : "Documents must be 15 MB or smaller.");
  }
  return mime;
}

export function storageObjectPath(stored, buckets = DOCUMENT_BUCKETS) {
  if (!stored || typeof stored !== "string") return null;
  const trimmed = stored.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return trimmed.replace(/^\/+/, "");

  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  const bucketList = Array.isArray(buckets) ? buckets : [buckets];
  for (const bucket of bucketList) {
    const markers = [
      `/storage/v1/object/public/${bucket}/`,
      `/storage/v1/object/sign/${bucket}/`,
      `/storage/v1/object/authenticated/${bucket}/`,
      `/storage/v1/render/image/public/${bucket}/`,
      `/storage/v1/object/${bucket}/`,
    ];
    for (const marker of markers) {
      const idx = url.pathname.indexOf(marker);
      if (idx === -1) continue;
      const path = decodeURIComponent(url.pathname.slice(idx + marker.length));
      return path || null;
    }
  }
  return null;
}

export function documentStoredRef(doc) {
  if (!doc || typeof doc !== "object") return null;
  return doc.storagePath || doc.fileUrl || doc.publicUrl || doc.url || null;
}

export function documentBucketForRef(stored) {
  if (typeof stored === "string" && stored.includes(`/${HORSE_DOCUMENTS_BUCKET}/`)) {
    return HORSE_DOCUMENTS_BUCKET;
  }
  return ANIMAL_DOCUMENTS_BUCKET;
}

export function isPdfDocument(doc, url = "") {
  const mime = String(doc?.mimeType || "").toLowerCase();
  if (mime === "application/pdf") return true;
  const name = `${doc?.fileName || ""} ${doc?.storagePath || ""} ${url || ""}`.toLowerCase();
  return name.includes(".pdf");
}

export async function resolveDocumentUrl(supabase, doc) {
  if (!doc) return null;
  if (doc.fileData) return doc.fileData;

  const stored = documentStoredRef(doc);
  if (!stored) return null;

  const bucket = documentBucketForRef(stored);
  const path = storageObjectPath(stored, [bucket, ...DOCUMENT_BUCKETS]);
  if (!path) {
    return /^https?:\/\//i.test(stored) ? stored : null;
  }

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(path, DOCUMENT_SIGNED_URL_SECONDS);
  if (!error && data?.signedUrl) return data.signedUrl;

  // Before the buckets are made private, a public URL still opens the file.
  const publicUrl = supabase.storage.from(bucket).getPublicUrl(path).data?.publicUrl;
  if (publicUrl) return publicUrl;
  if (/^https?:\/\//i.test(stored)) return stored;
  return null;
}

export async function removeStoredDocument(supabase, doc) {
  const stored = documentStoredRef(doc);
  const bucket = documentBucketForRef(stored);
  const path = storageObjectPath(stored, [bucket, ...DOCUMENT_BUCKETS]);
  if (!path) return;
  await supabase.storage.from(bucket).remove([path]);
}

export async function uploadAnimalPhoto(supabase, animalId, file) {
  const mime = assertUploadAllowed(file, "photo");
  const ext = fileExtension(file?.name) || "jpg";
  const primaryPath = `${animalId}/photo.${ext}`;
  const primary = await supabase.storage
    .from(ANIMAL_PHOTOS_BUCKET)
    .upload(primaryPath, file, { contentType: mime, upsert: true });
  let path = primaryPath;
  if (primary.error) {
    // Ownerless legacy photos cannot be overwritten after owner-only UPDATE policies.
    path = `${animalId}/photo-${Date.now()}.${ext}`;
    const retry = await supabase.storage
      .from(ANIMAL_PHOTOS_BUCKET)
      .upload(path, file, { contentType: mime, upsert: false });
    if (retry.error) throw new Error(retry.error.message || primary.error.message);
  }
  const { data } = supabase.storage.from(ANIMAL_PHOTOS_BUCKET).getPublicUrl(path);
  return { path, publicUrl: data.publicUrl };
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}
