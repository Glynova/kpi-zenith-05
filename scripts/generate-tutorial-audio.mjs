import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { TUTORIAL_BEATS } from "../e2e/tutorial-script.ts";

const AUDIO_DIR = path.resolve("test-results/tutorial-audio");
const MANIFEST_PATH = path.join(AUDIO_DIR, "manifest.json");
const VOICE = "en-US-AriaNeural";
const RATE = "-4%";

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
  const tmpDir = path.join(AUDIO_DIR, `_tmp_${beat.id}`);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioFilePath } = await tts.toFile(tmpDir, beat.narration, { rate: RATE });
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

async function main() {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const beats = {};
  let totalMs = 0;

  for (const beat of TUTORIAL_BEATS) {
    const filePath = path.join(AUDIO_DIR, `${beat.id}.mp3`);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 1000) {
      let lastErr;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          process.stdout.write(`Generating ${beat.id} (attempt ${attempt})... `);
          await synthesizeBeat(beat, filePath);
          break;
        } catch (err) {
          lastErr = err;
          console.log(`failed: ${err?.message ?? err}`);
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 800 * attempt));
          }
        }
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 1000) {
        throw lastErr ?? new Error(`Failed to synthesize ${beat.id}`);
      }
    }
    const durationMs = measureDurationMs(filePath);
    totalMs += durationMs;
    beats[beat.id] = {
      id: beat.id,
      chapterId: beat.chapterId,
      caption: beat.caption,
      narration: beat.narration,
      file: filePath,
      durationMs,
    };
    console.log(`${(durationMs / 1000).toFixed(2)}s`);
  }

  fs.writeFileSync(
    MANIFEST_PATH,
    JSON.stringify({ voice: VOICE, rate: RATE, totalMs, beats }, null, 2),
  );
  console.log(
    `\nDONE: Generated ${TUTORIAL_BEATS.length} clips — total spoken audio ${(totalMs / 1000).toFixed(1)}s (${(totalMs / 60000).toFixed(2)} min)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
