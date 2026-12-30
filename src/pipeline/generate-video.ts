import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  generateImagen,
  generateSrtFromAudio,
  generateVeoHook,
  generateVideoPlan,
  generateVoiceover,
} from '../services/gemini.service.js';
import { assembleShort } from '../services/ffmpeg.service.js';
import { uploadVideoToGcs } from '../services/storage.service.js';
import type { PipelineInput, PipelineResult } from '../types/video-plan.js';

/**
 * Runs the end-to-end 45s vertical video generation pipeline:
 * 1. Generate structured video plan (5s hook + 7 scenes)
 * 2. Run Veo hook + 7 Imagen images + TTS voiceover in parallel inside /tmp/<jobId>
 * 3. Generate Thai SRT subtitles from the voiceover WAV
 * 4. Assemble final 1080x1920 MP4 with FFmpeg
 * 5. Upload MP4 to Google Cloud Storage
 * 6. Always clean up /tmp/<jobId> in finally
 */
export async function runVideoPipeline(input: PipelineInput): Promise<PipelineResult> {
  const jobId = randomUUID();
  const workDir = path.join('/tmp', jobId);
  const useVeoHook = input.useVeoHook ?? true;

  await mkdir(workDir, { recursive: true });

  try {
    const plan = await generateVideoPlan(input.topic);

    const veoHookPath = path.join(workDir, 'hook_veo.mp4');
    const audioPath = path.join(workDir, 'voiceover.wav');
    const srtPath = path.join(workDir, 'subtitles.srt');
    const finalVideoPath = path.join(workDir, `short_${jobId}.mp4`);

    const veoTask: Promise<string | undefined> = useVeoHook
      ? generateVeoHook(plan.hookVeoPrompt, veoHookPath)
      : Promise.resolve(undefined);

    const imagenTasks = plan.scenes.map((scene, index) => {
      const imgPath = path.join(workDir, `scene_${String(index + 1).padStart(2, '0')}.png`);
      return generateImagen(scene.imagePrompt, imgPath).then((savedPath) => ({
        imagePath: savedPath,
        durationSeconds: scene.durationSeconds,
      }));
    });

    const ttsTask = generateVoiceover(plan.fullScript, audioPath);

    const [resolvedVeoPath, sceneClips, resolvedAudioPath] = await Promise.all([
      veoTask,
      Promise.all(imagenTasks),
      ttsTask,
    ]);

    const resolvedSrtPath = await generateSrtFromAudio(resolvedAudioPath, srtPath);

    await assembleShort({
      workDir,
      veoHookPath: resolvedVeoPath,
      scenes: sceneClips,
      audioPath: resolvedAudioPath,
      srtPath: resolvedSrtPath,
      outputPath: finalVideoPath,
    });

    const datePrefix = new Date().toISOString().slice(0, 10);
    const objectName = `shorts/${datePrefix}/${jobId}.mp4`;
    const uploaded = await uploadVideoToGcs(finalVideoPath, objectName);

    return {
      jobId,
      topic: input.topic,
      title: plan.title,
      videoUrl: uploaded.url,
      gcsUri: uploaded.gcsUri,
      durationSeconds: plan.totalDurationSeconds,
      usedVeoHook: Boolean(resolvedVeoPath),
      plan,
      createdAt: new Date().toISOString(),
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
