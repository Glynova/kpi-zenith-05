import { describe, expect, it } from "vitest";
import { consumeLastCapturedError, describeError, isRequestAbortError } from "./error-capture";

describe("isRequestAbortError", () => {
  it("recognizes Node/HTTP client-abort errors and abort cause chains", () => {
    const rootAbort = new Error("aborted");
    const wrapped = new Error("aborted", { cause: rootAbort });

    expect(isRequestAbortError(rootAbort)).toBe(true);
    expect(isRequestAbortError(wrapped)).toBe(true);

    const domAbort = new DOMException("The request was aborted.", "AbortError");
    expect(isRequestAbortError(domAbort)).toBe(true);

    const streamClose = Object.assign(new Error("Premature close"), {
      code: "ERR_STREAM_PREMATURE_CLOSE",
    });
    expect(isRequestAbortError(new Error("Request failed", { cause: streamClose }))).toBe(true);
  });

  it("does not swallow genuine application or timeout errors", () => {
    expect(isRequestAbortError(new Error("Database connection failed"))).toBe(false);
    expect(isRequestAbortError(new TypeError("Cannot read properties of undefined"))).toBe(false);
    expect(isRequestAbortError(new DOMException("The operation timed out", "TimeoutError"))).toBe(
      false,
    );
  });

  it("formats real error cause chains cleanly", () => {
    const root = new Error("Inner failure");
    const outer = new Error("Outer failure", { cause: root });
    const text = describeError(outer);
    expect(text).toContain("Outer failure");
    expect(text).toContain("caused by: Error: Inner failure");
  });

  it("does not record aborted errors in consumeLastCapturedError", () => {
    const h3Abort = Object.assign(new Error("aborted", { cause: new Error("aborted") }), {
      unhandled: true,
    });
    console.error(h3Abort);
    console.error("[server] Request failed:", h3Abort);
    expect(consumeLastCapturedError()).toBeUndefined();
  });

  it("recognizes h3-style unhandled abort errors", () => {
    const h3Abort = Object.assign(new Error("aborted", { cause: new Error("aborted") }), {
      status: 500,
      unhandled: true,
    });
    expect(isRequestAbortError(h3Abort)).toBe(true);
  });
});
