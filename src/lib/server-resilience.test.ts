import { describe, expect, it } from "vitest";
import server from "@/server";
import { parseStartArgs, resolveListenPort } from "../../scripts/start-prod.mjs";

describe("Cloud Run & Nitro server resilience", () => {
  it("parses --port and --host CLI flags across flag forms", () => {
    expect(parseStartArgs(["--port", "8080", "--host", "0.0.0.0"])).toEqual({
      port: "8080",
      host: "0.0.0.0",
    });
    expect(parseStartArgs(["--", "--port=4100", "--host=127.0.0.1"])).toEqual({
      port: "4100",
      host: "127.0.0.1",
    });
    expect(parseStartArgs(["-p", "3000", "-H", "0.0.0.0"])).toEqual({
      port: "3000",
      host: "0.0.0.0",
    });
  });

  it("resolves direct Cloud Run PORT=8080 when PORT is free even if base-image DEFAULT_APP_PORT is set", () => {
    expect(
      resolveListenPort(
        {
          PORT: "8080",
          NGINX_PORT: "8080",
          DEFAULT_APP_PORT: "3000",
        },
        { portInUse: false },
      ),
    ).toBe("8080");

    expect(
      resolveListenPort(
        {
          PORT: "8080",
          NGINX_PORT: "8080",
          DEFAULT_APP_PORT: "3000",
        },
        { portInUse: true },
      ),
    ).toBe("3000");

    expect(
      resolveListenPort(
        {
          PORT: "8080",
          NGINX_PORT: "8080",
          DEFAULT_APP_PORT: "3000",
        },
        { cliPort: "9090", portInUse: false },
      ),
    ).toBe("9090");
  });

  it("resolves DEFAULT_APP_PORT over Cloud Run nginx PORT=8080 collision in synchronous mode", () => {
    expect(
      resolveListenPort({
        PORT: "8080",
        NGINX_PORT: "8080",
        DEFAULT_APP_PORT: "3000",
      }),
    ).toBe("3000");

    expect(
      resolveListenPort({
        PORT: "8080",
        NGINX_PORT: "8080",
      }),
    ).toBe("3000");

    expect(
      resolveListenPort({
        PORT: "8080",
      }),
    ).toBe("8080");

    expect(
      resolveListenPort({
        NITRO_PORT: "4000",
        DEFAULT_APP_PORT: "3000",
        PORT: "8080",
      }),
    ).toBe("4000");
  });

  it("answers /health, /healthz, and /api/health with fast 200 JSON without touching DB", async () => {
    for (const path of ["/health", "/healthz", "/api/health"]) {
      const res = await server.fetch(new Request(`http://localhost:3000${path}`), {}, {});
      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toEqual({ ok: true, status: "healthy" });
    }
  });
});
