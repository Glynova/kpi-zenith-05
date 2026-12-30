import { defineConfig, type LovableViteTanstackOptions } from "@lovable.dev/vite-tanstack-config";

const r2BucketName = process.env.CLOUDFLARE_R2_BUCKET_NAME?.trim() || "daraven-media";

const cloudflareNitroConfig = {
  deployConfig: true,
  nodeCompat: true,
  wrangler: {
    r2_buckets: [
      {
        binding: "DEMO_VIDEOS_BUCKET",
        bucket_name: r2BucketName,
      },
    ],
  },
} as NonNullable<
  Exclude<LovableViteTanstackOptions["nitro"], true | false | undefined>
>["cloudflare"];

export default defineConfig({
  nitro: {
    cloudflare: cloudflareNitroConfig,
  },
  hmrGate: false,
  vite: {
    server: {
      host: "0.0.0.0",
      port: 3000,
      allowedHosts: true,
    },
  },
});
