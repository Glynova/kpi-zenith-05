import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MODE = (process.argv[2] ?? "desktop").toLowerCase();
const PART_COUNT = Number.parseInt(process.argv[3] ?? "3", 10);

if (!["desktop", "tablet", "mobile"].includes(MODE)) {
  console.error(
    "Usage: node scripts/stitch-payroll-tutorial.mjs <desktop|tablet|mobile> [partCount]",
  );
  process.exit(1);
}

const TARGET_SIZES = {
  desktop: { width: 1280, height: 720 },
  tablet: { width: 960, height: 720 },
  mobile: { width: 720, height: 1280 },
};

const PARTS_DIR = path.resolve("test-results/payroll-tutorial-parts");
const OUTPUT_DIR = path.resolve("public/demo-videos");

function formatVttTime(ms) {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const mins = Math.floor((safe % 3_600_000) / 60_000);
  const secs = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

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
    throw new Error(`Invalid duration for ${filePath}: "${out}"`);
  }
  return Math.round(sec * 1000);
}

function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const partMetas = Array.from({ length: PART_COUNT }, (_, i) => i + 1).map((p) => {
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

  execFileSync(
    "ffmpeg",
    ["-y", "-f", "concat", "-safe", "0", "-i", concatListPath, "-c", "copy", combinedWebm],
    { stdio: "inherit" },
  );

  let offsetMs = 0;
  const cues = [];
  const chapters = [];
  let posterSec = 10;

  for (const meta of partMetas) {
    const partDurationMs = probeDurationMs(meta.webmPath);
    if (typeof meta.posterOffsetSec === "number") {
      posterSec = Math.round(offsetMs / 1000) + meta.posterOffsetSec;
    }
    for (const cue of meta.cues) {
      cues.push({ ...cue, startMs: offsetMs + cue.startMs });
    }
    for (const ch of meta.chapters) {
      chapters.push({
        ...ch,
        timeSec: Math.round((offsetMs + ch.timeSec * 1000) / 1000),
      });
    }
    offsetMs += partDurationMs;
  }

  const totalDurationSec = probeDurationMs(combinedWebm) / 1000;
  const outMp4 = path.join(OUTPUT_DIR, `payroll-tutorial-${MODE}.mp4`);
  const outVtt = path.join(OUTPUT_DIR, `payroll-captions-${MODE}.vtt`);
  const outChapters = path.join(OUTPUT_DIR, `payroll-chapters-${MODE}.json`);
  const posterPath = path.join(OUTPUT_DIR, `payroll-poster-${MODE}.jpg`);
  const mixedAudio = path.join(PARTS_DIR, `_tmp_audio_${MODE}.wav`);
  const filterScript = path.join(PARTS_DIR, `_tmp_filter_${MODE}.txt`);

  // 1. Write WebVTT closed captions
  const vttLines = ["WEBVTT", ""];
  for (const cue of cues) {
    const start = formatVttTime(cue.startMs);
    const end = formatVttTime(cue.startMs + cue.durationMs + 250);
    vttLines.push(`${start} --> ${end}`, cue.caption, "");
  }
  fs.writeFileSync(outVtt, vttLines.join("\n"));

  // 2. Write chapters JSON
  fs.writeFileSync(outChapters, JSON.stringify(chapters, null, 2));

  // 3. Mix audio track normalized to -16 LUFS
  const inputArgs = [
    "-y",
    "-f",
    "lavfi",
    "-t",
    (totalDurationSec + 0.5).toFixed(3),
    "-i",
    "anullsrc=channel_layout=mono:sample_rate=48000",
  ];
  const filterLines = ["[0:a]aresample=48000[base]"];
  const mixInputs = ["[base]"];

  cues.forEach((cue, idx) => {
    const inputIdx = idx + 1;
    inputArgs.push("-i", cue.audioFile);
    const delayMs = Math.max(0, Math.round(cue.startMs));
    filterLines.push(`[${inputIdx}:a]aresample=48000,adelay=${delayMs}|${delayMs}[a${inputIdx}]`);
    mixInputs.push(`[a${inputIdx}]`);
  });

  filterLines.push(
    `${mixInputs.join("")}amix=inputs=${mixInputs.length}:normalize=0:dropout_transition=0,loudnorm=I=-16:TP=-1.5:LRA=11[outa]`,
  );
  fs.writeFileSync(filterScript, filterLines.join(";\n"));

  execFileSync(
    "ffmpeg",
    [
      ...inputArgs,
      "-filter_complex_script",
      filterScript,
      "-map",
      "[outa]",
      "-t",
      totalDurationSec.toFixed(3),
      "-c:a",
      "pcm_s16le",
      mixedAudio,
    ],
    { stdio: "inherit" },
  );

  const targetSize = TARGET_SIZES[MODE];
  const scaleFilter = `scale=${targetSize.width}:${targetSize.height}:force_original_aspect_ratio=decrease,pad=${targetSize.width}:${targetSize.height}:(ow-iw)/2:(oh-ih)/2:color=#020617`;

  // 4. Encode compact universal H.264 MP4 (+faststart, no oversized WebM duplicate)
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      combinedWebm,
      "-i",
      mixedAudio,
      "-vf",
      scaleFilter,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c:v",
      "libx264",
      "-preset",
      "superfast",
      "-crf",
      "25",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "96k",
      "-ar",
      "48000",
      "-shortest",
      "-movflags",
      "+faststart",
      outMp4,
    ],
    { stdio: "inherit" },
  );

  // 5. Extract crisp JPG poster
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-ss",
      String(Math.max(1, Math.min(posterSec, Math.floor(totalDurationSec - 2)))),
      "-i",
      outMp4,
      "-frames:v",
      "1",
      "-q:v",
      "2",
      posterPath,
    ],
    { stdio: "inherit" },
  );

  fs.rmSync(mixedAudio, { force: true });
  fs.rmSync(filterScript, { force: true });
  fs.rmSync(combinedWebm, { force: true });

  const sizeMb = (fs.statSync(outMp4).size / (1024 * 1024)).toFixed(2);
  console.log(
    `\n[PAYROLL ${MODE.toUpperCase()} STITCHED] duration=${totalDurationSec.toFixed(1)}s (${(totalDurationSec / 60).toFixed(2)} min) size=${sizeMb}MB cues=${cues.length} chapters=${chapters.length}`,
  );
  console.log(`  MP4:      ${outMp4}`);
  console.log(`  VTT:      ${outVtt}`);
  console.log(`  Chapters: ${outChapters}`);
  console.log(`  Poster:   ${posterPath}`);
}

main();
