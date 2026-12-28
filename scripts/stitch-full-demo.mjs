import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { muxTutorialMedia } from "./mux-tutorial-media.mjs";

const MODE = (process.argv[2] ?? "desktop").toLowerCase();
if (!["desktop", "tablet", "mobile"].includes(MODE)) {
  console.error("Usage: node scripts/stitch-full-demo.mjs <desktop|tablet|mobile>");
  process.exit(1);
}

const TARGET_SIZES = {
  desktop: { width: 1280, height: 720 },
  tablet: { width: 960, height: 720 },
  mobile: { width: 720, height: 1280 },
};

const PARTS_DIR = path.resolve("test-results/full-demo-parts");
const OUTPUT_DIR = path.resolve("public/demo-videos");

function probeDurationMs(filePath) {
  const out = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ],
    { encoding: "utf8" },
  ).trim();
  const sec = Number.parseFloat(out);
  if (!Number.isFinite(sec) || sec <= 0) {
    throw new Error(`Invalid video duration for ${filePath}: "${out}"`);
  }
  return Math.round(sec * 1000);
}

const partMetas = [1, 2, 3].map((p) => {
  const metaPath = path.join(PARTS_DIR, `${MODE}-part${p}.json`);
  if (!fs.existsSync(metaPath)) {
    throw new Error(`Missing part metadata: ${metaPath}`);
  }
  return JSON.parse(fs.readFileSync(metaPath, "utf8"));
});

const combinedWebm = path.join(PARTS_DIR, `${MODE}-combined.webm`);
const concatListPath = path.join(PARTS_DIR, `${MODE}-concat.txt`);

const concatLines = partMetas.map((m) => `file '${m.webmPath.replace(/'/g, "'\\''")}'`);
fs.writeFileSync(concatListPath, concatLines.join("\n"));

// Stitch the 3 VP9 WebM segments seamlessly without re-encoding
execFileSync(
  "ffmpeg",
  ["-y", "-f", "concat", "-safe", "0", "-i", concatListPath, "-c", "copy", combinedWebm],
  { stdio: "inherit" },
);

let offsetMs = 0;
const cues = [];
const chapters = [];
let posterSec = 180;

for (const meta of partMetas) {
  const partDurationMs = probeDurationMs(meta.webmPath);
  if (typeof meta.dashboardPosterOffsetSec === "number") {
    posterSec = Math.round(offsetMs / 1000) + meta.dashboardPosterOffsetSec;
  }
  for (const cue of meta.cues) {
    cues.push({
      ...cue,
      startMs: offsetMs + cue.startMs,
    });
  }
  for (const ch of meta.chapters) {
    chapters.push({
      ...ch,
      timeSec: Math.round((offsetMs + ch.timeSec * 1000) / 1000),
    });
  }
  offsetMs += partDurationMs;
}

const result = muxTutorialMedia({
  mode: MODE,
  rawWebmPath: combinedWebm,
  cues,
  chapters,
  outputDir: OUTPUT_DIR,
  targetSize: TARGET_SIZES[MODE],
});

const posterPath = path.join(OUTPUT_DIR, `poster-${MODE}.jpg`);
execFileSync(
  "ffmpeg",
  [
    "-y",
    "-ss",
    String(Math.max(1, posterSec)),
    "-i",
    result.outMp4,
    "-frames:v",
    "1",
    "-q:v",
    "2",
    posterPath,
  ],
  { stdio: "inherit" },
);

console.log(
  `\n[${MODE.toUpperCase()} STITCHED] duration=${result.durationSec.toFixed(1)}s (${(result.durationSec / 60).toFixed(2)} min) cues=${cues.length} chapters=${chapters.length}`,
);
console.log(`  MP4:      ${result.outMp4}`);
console.log(`  WebM:     ${result.outWebm}`);
console.log(`  VTT:      ${result.outVtt}`);
console.log(`  Chapters: ${result.outChapters}`);
console.log(`  Poster:   ${posterPath}`);
