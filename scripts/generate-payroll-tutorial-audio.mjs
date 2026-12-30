import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { PAYROLL_TUTORIAL_BEATS } from "../e2e/payroll-tutorial-script.ts";

const AUDIO_DIR = path.resolve("test-results/payroll-tutorial-audio");
const MANIFEST_PATH = path.join(AUDIO_DIR, "manifest.json");
// Expressive, warm, energetic, and professional narrator voice
const VOICE = "en-US-AvaNeural";
const RATE = "+3%";
const PITCH = "+1Hz";
const CONCURRENCY = 3;

function measureDurationMs(filePath) {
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
    throw new Error(`Invalid audio duration for ${filePath}: "${out}"`);
  }
  return Math.round(sec * 1000);
}

async function synthesizeBeat(beat, targetFile) {
  const tmpDir = path.join(AUDIO_DIR, `_tmp_${beat.id}_${Date.now()}`);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioFilePath } = await tts.toFile(tmpDir, beat.narration, {
      rate: RATE,
      pitch: PITCH,
    });
    fs.copyFileSync(audioFilePath, targetFile);
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function ensureBeatAudio(beat) {
  const filePath = path.join(AUDIO_DIR, `${beat.id}.mp3`);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 1000) {
    let lastErr;
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        await synthesizeBeat(beat, filePath);
        break;
      } catch (err) {
        lastErr = err;
        console.warn(`  retry ${attempt} for ${beat.id}: ${err?.message ?? err}`);
        if (attempt < 4) {
          await new Promise((r) => setTimeout(r, 900 * attempt));
        }
      }
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 1000) {
      throw lastErr ?? new Error(`Failed to synthesize ${beat.id}`);
    }
  }
  const durationMs = measureDurationMs(filePath);
  console.log(`  ✓ ${beat.id}: ${(durationMs / 1000).toFixed(2)}s`);
  return {
    id: beat.id,
    chapterId: beat.chapterId,
    caption: beat.caption,
    narration: beat.narration,
    file: filePath,
    durationMs,
  };
}

async function main() {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const results = new Array(PAYROLL_TUTORIAL_BEATS.length);
  let cursor = 0;

  async function worker() {
    while (cursor < PAYROLL_TUTORIAL_BEATS.length) {
      const idx = cursor++;
      results[idx] = await ensureBeatAudio(PAYROLL_TUTORIAL_BEATS[idx]);
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, PAYROLL_TUTORIAL_BEATS.length) }, () =>
    worker(),
  );
  await Promise.all(workers);

  const beats = {};
  let totalMs = 0;
  for (const item of results) {
    beats[item.id] = item;
    totalMs += item.durationMs;
  }

  fs.writeFileSync(
    MANIFEST_PATH,
    JSON.stringify({ voice: VOICE, rate: RATE, pitch: PITCH, totalMs, beats }, null, 2),
  );
  console.log(
    `\nDONE: Generated ${results.length} clips with ${VOICE} — total spoken audio ${(totalMs / 1000).toFixed(1)}s (${(totalMs / 60000).toFixed(2)} min)`,
  );
}

main().catch((err) => {
  console.error("Audio generation failed:", err);
  process.exit(1);
});
