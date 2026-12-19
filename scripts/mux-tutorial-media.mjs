import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function formatVttTime(ms) {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const mins = Math.floor((safe % 3_600_000) / 60_000);
  const secs = Math.floor((safe % 60_000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

function probeDurationSec(filePath) {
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
  return Number.isFinite(sec) && sec > 0 ? sec : 0;
}

export function muxTutorialMedia({
  mode,
  rawWebmPath,
  cues,
  chapters,
  outputDir,
  targetSize,
}) {
  fs.mkdirSync(outputDir, { recursive: true });
  const totalDurationSec = probeDurationSec(rawWebmPath);
  const outMp4 = path.join(outputDir, `daraven-tutorial-${mode}.mp4`);
  const outWebm = path.join(outputDir, `daraven-tutorial-${mode}.webm`);
  const outVtt = path.join(outputDir, `captions-${mode}.vtt`);
  const outChapters = path.join(outputDir, `chapters-${mode}.json`);
  const mixedAudio = path.join(outputDir, `_tmp_audio_${mode}.wav`);
  const filterScript = path.join(outputDir, `_tmp_filter_${mode}.txt`);

  // 1. Write WebVTT closed captions synced to exact recorded beat timestamps.
  const vttLines = ["WEBVTT", ""];
  for (const cue of cues) {
    const start = formatVttTime(cue.startMs);
    const end = formatVttTime(cue.startMs + cue.durationMs + 250);
    vttLines.push(`${start} --> ${end}`, cue.caption, "");
  }
  fs.writeFileSync(outVtt, vttLines.join("\n"));

  // 2. Write chapters JSON synced to exact recorded timestamps.
  fs.writeFileSync(outChapters, JSON.stringify(chapters, null, 2));

  // 3. Build FFmpeg audio mix filter graph via script file (avoids CLI arg limits).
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
    filterLines.push(
      `[${inputIdx}:a]aresample=48000,adelay=${delayMs}|${delayMs}[a${inputIdx}]`,
    );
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

  const scaleFilter = targetSize
    ? `scale=${targetSize.width}:${targetSize.height}:force_original_aspect_ratio=decrease,pad=${targetSize.width}:${targetSize.height}:(ow-iw)/2:(oh-ih)/2:color=#020617`
    : undefined;

  // 4. Mux video + studio voiceover into H.264 MP4 (+faststart).
  const mp4Args = ["-y", "-i", rawWebmPath, "-i", mixedAudio];
  if (scaleFilter) mp4Args.push("-vf", scaleFilter);
  mp4Args.push(
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "23",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "48000",
    "-shortest",
    "-movflags",
    "+faststart",
    outMp4,
  );
  execFileSync("ffmpeg", mp4Args, { stdio: "inherit" });

  // 5. Mux video + studio voiceover into VP9/Opus WebM.
  const webmArgs = ["-y", "-i", rawWebmPath, "-i", mixedAudio];
  if (scaleFilter) webmArgs.push("-vf", scaleFilter);
  webmArgs.push(
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-c:v",
    "libvpx-vp9",
    "-crf",
    "32",
    "-b:v",
    "0",
    "-row-mt",
    "1",
    "-threads",
    "8",
    "-deadline",
    "realtime",
    "-cpu-used",
    "6",
    "-c:a",
    "libopus",
    "-b:a",
    "96k",
    "-shortest",
    outWebm,
  );
  execFileSync("ffmpeg", webmArgs, { stdio: "inherit" });

  // Cleanup temp files
  fs.rmSync(mixedAudio, { force: true });
  fs.rmSync(filterScript, { force: true });

  return { outMp4, outWebm, outVtt, outChapters, durationSec: totalDurationSec };
}
