import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface SceneClipInput {
  imagePath: string;
  durationSeconds: number;
}

export interface AssembleShortOptions {
  workDir: string;
  veoHookPath?: string;
  scenes: SceneClipInput[];
  audioPath: string;
  srtPath: string;
  outputPath: string;
}

async function runFfmpeg(args: string[]): Promise<void> {
  try {
    await execFileAsync('ffmpeg', ['-y', ...args], {
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch (error) {
    const err = error as Error & { stderr?: string };
    throw new Error(`FFmpeg failed: ${err.message}\n${err.stderr ?? ''}`);
  }
}

/**
 * Escapes a file path for FFmpeg's subtitles filter syntax.
 */
function escapeSubtitlePath(filePath: string): string {
  return filePath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

/**
 * Converts a still image into a 1080x1920 30fps video clip with a Ken Burns zoom effect.
 */
async function createKenBurnsClip(
  imagePath: string,
  durationSeconds: number,
  outClipPath: string,
  zoomIn: boolean,
): Promise<string> {
  const fps = 30;
  const totalFrames = Math.max(1, Math.round(durationSeconds * fps));
  const zoomExpr = zoomIn
    ? "min(zoom+0.0012,1.15)"
    : "if(lte(zoom,1.0),1.15,max(1.0,zoom-0.0012))";

  const vf = [
    'scale=1080:1920:force_original_aspect_ratio=increase',
    'crop=1080:1920',
    `zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=1080x1920:fps=${fps}`,
    'format=yuv420p',
  ].join(',');

  await runFfmpeg([
    '-loop',
    '1',
    '-i',
    imagePath,
    '-vf',
    vf,
    '-t',
    String(durationSeconds),
    '-r',
    String(fps),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-an',
    outClipPath,
  ]);

  return outClipPath;
}

/**
 * Normalizes the Veo hook clip to 1080x1920 30fps H.264 (video-only) so it concatenates cleanly.
 */
async function normalizeVeoHook(
  veoHookPath: string,
  outClipPath: string,
): Promise<string> {
  const vf = [
    'scale=1080:1920:force_original_aspect_ratio=increase',
    'crop=1080:1920',
    'fps=30',
    'format=yuv420p',
  ].join(',');

  await runFfmpeg([
    '-i',
    veoHookPath,
    '-vf',
    vf,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-an',
    outClipPath,
  ]);

  return outClipPath;
}

/**
 * Assembles the final 9:16 vertical short video:
 * 1. Normalizes Veo hook clip (if provided)
 * 2. Renders Ken Burns clips for all still scenes
 * 3. Concatenates all clips
 * 4. Mixes Thai voiceover audio + burns Thai SRT subtitles with Noto Sans Thai bold + black outline
 */
export async function assembleShort(options: AssembleShortOptions): Promise<string> {
  const { workDir, veoHookPath, scenes, audioPath, srtPath, outputPath } = options;

  const clipPaths: string[] = [];

  if (veoHookPath) {
    const normalizedHook = path.join(workDir, 'clip_00_hook.mp4');
    await normalizeVeoHook(veoHookPath, normalizedHook);
    clipPaths.push(normalizedHook);
  }

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const clipOut = path.join(workDir, `clip_${String(i + 1).padStart(2, '0')}.mp4`);
    const zoomIn = i % 2 === 0;
    await createKenBurnsClip(scene.imagePath, scene.durationSeconds, clipOut, zoomIn);
    clipPaths.push(clipOut);
  }

  const concatListPath = path.join(workDir, 'concat.txt');
  const concatContent = clipPaths
    .map((clipPath) => `file '${clipPath.replace(/'/g, "'\\''")}'`)
    .join('\n');
  await writeFile(concatListPath, `${concatContent}\n`, 'utf8');

  const mergedVideoPath = path.join(workDir, 'merged_video.mp4');
  await runFfmpeg([
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    concatListPath,
    '-c',
    'copy',
    mergedVideoPath,
  ]);

  const escapedSrt = escapeSubtitlePath(srtPath);
  const subtitleStyle = [
    'FontName=Noto Sans Thai',
    'FontSize=18',
    'Bold=1',
    'PrimaryColour=&H00FFFFFF',
    'OutlineColour=&H00000000',
    'BackColour=&H64000000',
    'BorderStyle=1',
    'Outline=2',
    'Shadow=1',
    'Alignment=2',
    'MarginV=65',
  ].join(',');

  await runFfmpeg([
    '-i',
    mergedVideoPath,
    '-i',
    audioPath,
    '-vf',
    `subtitles='${escapedSrt}':force_style='${subtitleStyle}'`,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '22',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-shortest',
    '-movflags',
    '+faststart',
    outputPath,
  ]);

  return outputPath;
}
