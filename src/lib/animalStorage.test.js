import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ANIMAL_DOCUMENTS_BUCKET,
  HORSE_DOCUMENTS_BUCKET,
  assertUploadAllowed,
  documentBucketForRef,
  documentStoredRef,
  isPdfDocument,
  mimeTypeForUpload,
  resolveDocumentUrl,
  storageObjectPath,
} from "./animalStorage.js";

describe("storageObjectPath", () => {
  it("keeps a stored object path", () => {
    assert.equal(
      storageObjectPath("1772899453551/ea96294a-1a56-42d9-becc-ddc11f132887.jpeg"),
      "1772899453551/ea96294a-1a56-42d9-becc-ddc11f132887.jpeg",
    );
  });

  it("derives the object path from a public document URL", () => {
    assert.equal(
      storageObjectPath("https://ugjtrdnqrlanrenhsddf.supabase.co/storage/v1/object/public/animal-documents/1772899453551/file.pdf"),
      "1772899453551/file.pdf",
    );
  });

  it("derives the object path from a signed or horse-document URL", () => {
    assert.equal(
      storageObjectPath("https://example.supabase.co/storage/v1/object/sign/horse-documents/horse-1/coggins.pdf?token=abc"),
      "horse-1/coggins.pdf",
    );
    assert.equal(documentBucketForRef("https://example.supabase.co/storage/v1/object/public/horse-documents/horse-1/coggins.pdf"), HORSE_DOCUMENTS_BUCKET);
    assert.equal(documentBucketForRef("1772899453551/file.pdf"), ANIMAL_DOCUMENTS_BUCKET);
  });
});

describe("documentStoredRef", () => {
  it("prefers storagePath and still accepts a stored public URL field", () => {
    assert.equal(documentStoredRef({ storagePath: "a/b.pdf", fileUrl: "https://example/x" }), "a/b.pdf");
    assert.equal(
      documentStoredRef({ fileUrl: "https://ugjtrdnqrlanrenhsddf.supabase.co/storage/v1/object/public/animal-documents/a/b.pdf" }),
      "https://ugjtrdnqrlanrenhsddf.supabase.co/storage/v1/object/public/animal-documents/a/b.pdf",
    );
  });
});

describe("upload helpers", () => {
  it("fills a missing browser MIME type from the file extension", () => {
    assert.equal(mimeTypeForUpload({ name: "Coggins.PDF", type: "" }), "application/pdf");
    assert.equal(mimeTypeForUpload({ name: "photo.HEIC", type: "application/octet-stream" }), "image/heic");
  });

  it("rejects a document that is too large or the wrong type", () => {
    assert.throws(() => assertUploadAllowed({ name: "notes.txt", type: "text/plain", size: 100 }, "document"));
    assert.throws(() => assertUploadAllowed({ name: "scan.pdf", type: "application/pdf", size: 20_000_000 }, "document"));
    assert.equal(assertUploadAllowed({ name: "scan.pdf", type: "application/pdf", size: 3_814_104 }, "document"), "application/pdf");
  });

  it("treats a pdf path as a PDF even when mimeType is missing", () => {
    assert.equal(isPdfDocument({ storagePath: "a/b.pdf" }), true);
    assert.equal(isPdfDocument({ mimeType: "image/jpeg", storagePath: "a/b.jpg" }), false);
  });
});

describe("resolveDocumentUrl", () => {
  it("returns guest file data without calling storage", async () => {
    const url = await resolveDocumentUrl(null, { fileData: "data:application/pdf;base64,abc" });
    assert.equal(url, "data:application/pdf;base64,abc");
  });

  it("uses a signed URL when storage can create one", async () => {
    const supabase = {
      storage: {
        from(bucket) {
          assert.equal(bucket, ANIMAL_DOCUMENTS_BUCKET);
          return {
            createSignedUrl: async (path, seconds) => {
              assert.equal(path, "animal-1/doc.pdf");
              assert.equal(seconds, 120);
              return { data: { signedUrl: "https://signed.example/doc.pdf" }, error: null };
            },
            getPublicUrl: () => ({ data: { publicUrl: "https://public.example/doc.pdf" } }),
          };
        },
      },
    };
    const url = await resolveDocumentUrl(supabase, {
      storagePath: "https://ugjtrdnqrlanrenhsddf.supabase.co/storage/v1/object/public/animal-documents/animal-1/doc.pdf",
    });
    assert.equal(url, "https://signed.example/doc.pdf");
  });

  it("falls back to the public URL when signing is unavailable", async () => {
    const supabase = {
      storage: {
        from() {
          return {
            createSignedUrl: async () => ({ data: null, error: { message: "not signed in" } }),
            getPublicUrl: (path) => ({ data: { publicUrl: `https://public.example/${path}` } }),
          };
        },
      },
    };
    const url = await resolveDocumentUrl(supabase, { storagePath: "animal-1/doc.pdf" });
    assert.equal(url, "https://public.example/animal-1/doc.pdf");
  });
});
