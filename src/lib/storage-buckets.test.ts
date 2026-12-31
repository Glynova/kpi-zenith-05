import { describe, expect, it, vi } from "vitest";

import {
  formatStorageSetupMessage,
  formatStorageUploadError,
  isBucketAlreadyExistsError,
  isBucketNotFoundError,
  STORAGE_BUCKET_SPECS,
} from "@/lib/storage-buckets";
import { executeUploadWithBucketRecovery } from "@/lib/storage-images";

function makeTestFile() {
  return new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });
}

describe("storage-buckets helpers", () => {
  it("defines private product-images (with PDF) and backups specs", () => {
    const product = STORAGE_BUCKET_SPECS.find((b) => b.id === "product-images");
    const backups = STORAGE_BUCKET_SPECS.find((b) => b.id === "backups");
    expect(product?.public).toBe(false);
    expect(product?.allowedMimeTypes).toContain("image/png");
    expect(product?.allowedMimeTypes).toContain("image/jpeg");
    expect(product?.allowedMimeTypes).toContain("image/webp");
    expect(product?.allowedMimeTypes).toContain("application/pdf");
    expect(backups?.public).toBe(false);
    expect(backups?.allowedMimeTypes).toContain("application/json");
  });

  it("detects Bucket not found and 404 bucket errors accurately", () => {
    expect(isBucketNotFoundError(new Error("Bucket not found"))).toBe(true);
    expect(isBucketNotFoundError({ statusCode: "404", message: "The bucket does not exist" })).toBe(
      true,
    );
    expect(isBucketNotFoundError({ status: 404, message: "Object not found" })).toBe(false);
    expect(isBucketNotFoundError(new Error("Row-level security violation"))).toBe(false);
  });

  it("detects concurrent already-exists bucket errors", () => {
    expect(isBucketAlreadyExistsError({ status: 409, message: "Conflict" })).toBe(true);
    expect(isBucketAlreadyExistsError(new Error("The resource already exists"))).toBe(true);
    expect(isBucketAlreadyExistsError(new Error("Permission denied"))).toBe(false);
  });

  it("maps storage errors to actionable plain-language messages", () => {
    expect(formatStorageUploadError(new Error("Bucket not found"))).toBe(
      formatStorageSetupMessage(),
    );
    expect(
      formatStorageUploadError(new Error("new row violates row-level security policy")),
    ).toContain("Storage upload permission is missing");
  });
});

describe("executeUploadWithBucketRecovery", () => {
  it("returns immediately when the direct upload succeeds", async () => {
    const upload = vi.fn().mockResolvedValue({ error: null });
    const ensureBuckets = vi.fn();

    await executeUploadWithBucketRecovery(
      { businessId: "biz-1", path: "biz-1/a.png", file: makeTestFile(), contentType: "image/png" },
      { uploadClient: { upload }, ensureBuckets },
    );

    expect(upload).toHaveBeenCalledTimes(1);
    expect(ensureBuckets).not.toHaveBeenCalled();
  });

  it("provisions buckets and retries exactly once on Bucket not found", async () => {
    const upload = vi
      .fn()
      .mockResolvedValueOnce({ error: { message: "Bucket not found", statusCode: "404" } })
      .mockResolvedValueOnce({ error: null });
    const ensureBuckets = vi
      .fn()
      .mockResolvedValue({ ok: true, created: ["product-images"], existing: ["backups"] });

    await executeUploadWithBucketRecovery(
      { businessId: "biz-2", path: "biz-2/b.png", file: makeTestFile(), contentType: "image/png" },
      { uploadClient: { upload }, ensureBuckets },
    );

    expect(ensureBuckets).toHaveBeenCalledTimes(1);
    expect(ensureBuckets).toHaveBeenCalledWith("biz-2");
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it("does not loop when the retry still fails with Bucket not found", async () => {
    const upload = vi.fn().mockResolvedValue({ error: new Error("Bucket not found") });
    const ensureBuckets = vi
      .fn()
      .mockResolvedValue({ ok: true, created: ["product-images"], existing: [] });

    await expect(
      executeUploadWithBucketRecovery(
        { businessId: "biz-3", path: "biz-3/c.png", file: makeTestFile() },
        { uploadClient: { upload }, ensureBuckets },
      ),
    ).rejects.toThrow(formatStorageSetupMessage());

    expect(ensureBuckets).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it("surfaces the fallback error message when server provisioning is unavailable", async () => {
    const upload = vi.fn().mockResolvedValue({ error: new Error("Bucket not found") });
    const ensureBuckets = vi.fn().mockResolvedValue({
      ok: false,
      code: "service_role_missing",
      message: formatStorageSetupMessage("server storage admin key is not configured"),
    });

    await expect(
      executeUploadWithBucketRecovery(
        { businessId: "biz-4", path: "biz-4/d.png", file: makeTestFile() },
        { uploadClient: { upload }, ensureBuckets },
      ),
    ).rejects.toThrow("server storage admin key is not configured");

    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("does not invoke provisioning for non-bucket upload errors", async () => {
    const upload = vi.fn().mockResolvedValue({ error: new Error("Payload too large") });
    const ensureBuckets = vi.fn();

    await expect(
      executeUploadWithBucketRecovery(
        { businessId: "biz-5", path: "biz-5/e.png", file: makeTestFile() },
        { uploadClient: { upload }, ensureBuckets },
      ),
    ).rejects.toThrow("Payload too large");

    expect(ensureBuckets).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledTimes(1);
  });
});
