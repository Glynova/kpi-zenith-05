import { useId } from "react";

import { cn } from "@/lib/utils";

const GOOGLE_G_PATH =
  "M21.62 10.15H12V14.05H17.27A5.65 5.65 0 1 1 16.13 8.15L19.17 5.32A9.8 9.8 0 1 0 21.62 10.15Z";

/** Official 2025 gradient Google "G" SVG mark on a transparent background. */
export function GoogleLogoSvg({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  const clipId = `google-g-clip-${uid}`;
  const greenGradId = `google-g-green-${uid}`;
  const yellowGradId = `google-g-yellow-${uid}`;
  const redGradId = `google-g-red-${uid}`;
  const blueBarGradId = `google-g-blue-bar-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      role="img"
      aria-hidden="true"
      className={cn("size-5 shrink-0 bg-transparent", className)}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={GOOGLE_G_PATH} />
        </clipPath>

        <radialGradient id={greenGradId} cx="10.5" cy="21" r="12.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1BA24D" />
          <stop offset="50%" stopColor="#34A853" stopOpacity="0.95" />
          <stop offset="92%" stopColor="#34A853" stopOpacity="0" />
        </radialGradient>

        <radialGradient id={yellowGradId} cx="3" cy="12" r="11.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFCA00" />
          <stop offset="46%" stopColor="#FBBC05" stopOpacity="0.96" />
          <stop offset="90%" stopColor="#FBBC05" stopOpacity="0" />
        </radialGradient>

        <radialGradient id={redGradId} cx="14.2" cy="2.8" r="10.8" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF4B3E" />
          <stop offset="48%" stopColor="#EA4335" stopOpacity="0.96" />
          <stop offset="90%" stopColor="#EA4335" stopOpacity="0" />
        </radialGradient>

        <linearGradient
          id={blueBarGradId}
          x1="12"
          y1="10"
          x2="12"
          y2="16.8"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2B7EF8" />
          <stop offset="62%" stopColor="#3281FF" />
          <stop offset="100%" stopColor="#2B7EF8" stopOpacity="0" />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        <rect width="24" height="24" fill="#2B7EF8" />
        <rect width="24" height="24" fill={`url(#${greenGradId})`} />
        <rect width="24" height="24" fill={`url(#${yellowGradId})`} />
        <rect width="24" height="24" fill={`url(#${redGradId})`} />
        <rect x="11.5" y="9.8" width="11" height="7" fill={`url(#${blueBarGradId})`} />
      </g>
    </svg>
  );
}
