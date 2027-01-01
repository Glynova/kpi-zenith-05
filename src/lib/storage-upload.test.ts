import { describe, expect, it, vi } from "vitest";

import {
  isBucketNotFoundError,
  PRODUCT_IMAGES_BUCKET,
  uploadProductImageWithRetry,
  validateBusinessStoragePath,
} from "./storage-upload";

const BIZ_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_BIZ_ID = "22222222-2222-4222-8222-222222222222";

function makeClient(uploadImpl: ReturnType<typeof vi.fn>) {
  const from = vi.fn(() => ({ upload: uploadImpl }));
  return {
    client: { storage: { from } },
    from,
    upload: uploadImpl,
  };
}

describe("storage-upload helpers", () => {
  it("detects missing bucket errors accurately without false positives", () => {
    expect(isBucketNotFoundError({ message: "Bucket not found", statusCode: "404" })).toBe(true);
    expect(isBucketNotFoundError(new Error("NoSuchBucket: product-images"))).toBe(true);
    expect(isBucketNotFoundError({ error: "bucket does not exist", status: 404 })).toBe(true);
    expect(isBucketNotFoundError({ message: "new row violates row-level security policy" })).toBe(
      false,
    );
    expect(isBucketNotFoundError({ message: "Network request failed", status: 503 })).toBe(false);
    expect(isBucketNotFoundError({ message: "Object not found", status: 404 })).toBe(false);
    expect(isBucketNotFoundError(null)).toBe(false);
  });

  it("validates business-prefixed object paths and blocks traversal or cross-tenant writes", () => {
    expect(validateBusinessStoragePath(BIZ_ID, `${BIZ_ID}/products/photo.png`)).toBe(
      `${BIZ_ID}/products/photo.png`,
    );
    expect(
      validateBusinessStoragePath(BIZ_ID, `${BIZ_ID}/../${OTHER_BIZ_ID}/photo.png`),
    ).toBeNull();
    expect(validateBusinessStoragePath(BIZ_ID, `${OTHER_BIZ_ID}/products/photo.png`)).toBeNull();
    expect(validateBusinessStoragePath(BIZ_ID, `${BIZ_ID}\\products\\photo.png`)).toBeNull();
    expect(validateBusinessStoragePath("", `${BIZ_ID}/photo.png`)).toBeNull();
  });

  it("uploads directly without calling ensureBuckets when the bucket already exists", async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const ensureBuckets = vi.fn().mockResolvedValue({ ok: true });
    const { client, from } = makeClient(upload);
    const file = new Blob(["abc"], { type: "image/png" });

    const res = await uploadProductImageWithRetry({
      client,
      businessId: BIZ_ID,
      path: `${BIZ_ID}/item.png`,
      file,
      contentType: "image/png",
      ensureBuckets,
    });

    expect(res).toEqual({ error: null, retriedAfterEnsure: false });
    expect(from).toHaveBeenCalledWith(PRODUCT_IMAGES_BUCKET);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(ensureBuckets).not.toHaveBeenCalled();
  });

  it("auto-ensures buckets and retries once when Supabase reports Bucket not found", async () => {
    const upload = vi
      .fn()
      .mockResolvedValueOnce({ error: { message: "Bucket not found", statusCode: "404" } })
      .mockResolvedValueOnce({ error: null });
    const ensureBuckets = vi.fn().mockResolvedValue({ ok: true });
    const { client } = makeClient(upload);
    const file = new Blob(["img"], { type: "image/webp" });

    const res = await uploadProductImageWithRetry({
      client,
      businessId: BIZ_ID,
      path: `${BIZ_ID}/logo.webp`,
      file,
      contentType: "image/webp",
      upsert: true,
      ensureBuckets,
    });

    expect(res).toEqual({ error: null, retriedAfterEnsure: true });
    expect(ensureBuckets).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload).toHaveBeenLastCalledWith(`${BIZ_ID}/logo.webp`, file, {
      cacheControl: "3600",
      upsert: true,
      contentType: "image/webp",
    });
  });

  it("does not call ensureBuckets on non-bucket errors", async () => {
    const rlsError = { message: "new row violates row-level security policy" };
    const upload = vi.fn().mockResolvedValue({ error: rlsError });
    const ensureBuckets = vi.fn().mockResolvedValue({ ok: true });
    const { client } = makeClient(upload);

    const res = await uploadProductImageWithRetry({
      client,
      businessId: BIZ_ID,
      path: `${BIZ_ID}/logo.png`,
      file: new Blob(["x"], { type: "image/png" }),
      ensureBuckets,
    });

    expect(res).toEqual({ error: rlsError, retriedAfterEnsure: false });
    expect(ensureBuckets).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("propagates ensureBuckets errors without attempting a blind retry", async () => {
    const upload = vi
      .fn()
      .mockResolvedValueOnce({ error: { message: "Bucket not found", statusCode: "404" } });
    const ensureError = new Error("Forbidden");
    const ensureBuckets = vi.fn().mockRejectedValue(ensureError);
    const { client } = makeClient(upload);

    const res = await uploadProductImageWithRetry({
      client,
      businessId: BIZ_ID,
      path: `${BIZ_ID}/avatar.jpg`,
      file: new Blob(["x"], { type: "image/jpeg" }),
      ensureBuckets,
    });

    expect(res).toEqual({ error: ensureError, retriedAfterEnsure: false });
    expect(ensureBuckets).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid or cross-business storage paths before uploading", async () => {
    const upload = vi.fn();
    const ensureBuckets = vi.fn();
    const { client } = makeClient(upload);

    const res = await uploadProductImageWithRetry({
      client,
      businessId: BIZ_ID,
      path: `${OTHER_BIZ_ID}/steal.png`,
      file: new Blob(["x"], { type: "image/png" }),
      ensureBuckets,
    });

    expect(res.retriedAfterEnsure).toBe(false);
    expect(res.error).toBeInstanceOf(Error);
    expect(upload).not.toHaveBeenCalled();
    expect(ensureBuckets).not.toHaveBeenCalled();
  });
});
