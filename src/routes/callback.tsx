import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/callback")({
  beforeLoad: ({ location }) => {
    const searchStr = location.searchStr ?? "";
    const hashStr = location.hash
      ? location.hash.startsWith("#")
        ? location.hash
        : `#${location.hash}`
      : "";
    throw redirect({
      href: `/auth/callback${searchStr}${hashStr}`,
      replace: true,
    });
  },
});
