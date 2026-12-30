import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  nitro: {
    cloudflare: {
      deployConfig: true,
      nodeCompat: true,
    },
  },
  hmrGate: false,
  vite: {
    server: {
      host: "0.0.0.0",
      port: 3000,
      allowedHosts: true,
    },
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@google/genai",
        "@radix-ui/react-checkbox",
        "@radix-ui/react-dialog",
        "@radix-ui/react-dropdown-menu",
        "@radix-ui/react-label",
        "@radix-ui/react-popover",
        "@radix-ui/react-select",
        "@radix-ui/react-slot",
        "@radix-ui/react-switch",
        "@radix-ui/react-tabs",
        "@supabase/supabase-js",
        "@tanstack/react-query",
        "@tanstack/react-router > @tanstack/react-store",
        "@zxing/browser",
        "@zxing/library",
        "class-variance-authority",
        "clsx",
        "firebase/app",
        "firebase/auth",
        "lucide-react",
        "recharts",
        "sonner",
        "tailwind-merge",
        "xlsx",
        "zod",
      ],
    },
  },
});
