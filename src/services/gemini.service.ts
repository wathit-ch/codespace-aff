import { GoogleGenAI, Type } from '@google/genai';
import { readFile, writeFile } from 'node:fs/promises';
import type { VideoPlan } from '../types/video-plan.js';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY environment variable is not set');
  }
  return new GoogleGenAI({ apiKey });
}

/**
 * Generates a structured 45-second vertical video plan:
 * - 5s Veo hook (hookVeoPrompt + hookNarration)
 * - 7 scenes totaling 40s (image prompts + Thai narration)
 */
export async function generateVideoPlan(topic: string): Promise<VideoPlan> {
  const ai = getClient();

  const prompt = `คุณคือผู้กำกับและนักเขียนสคริปต์วิดีโอสั้นแนวตั้ง (9:16) ความยาวรวม 45 วินาที สำหรับทำ Affiliate Marketing ในประเทศไทย

หัวข้อ/สินค้า: "${topic}"

ข้อกำหนด:
1. ช่วง Hook 5 วินาทีแรก (hookDurationSeconds = 5):
   - เขียน hookNarration ภาษาไทยที่สั้น กระชับ หยุดนิ้วคนดู
   - เขียน hookVeoPrompt เป็นภาษาอังกฤษแบบ cinematic สำหรับ Veo 3.1 (แนวตั้ง 9:16, ไม่ต้องมีตัวอักษรในภาพ)
2. ช่วงเนื้อหา 7 ฉาก (scenes มีทั้งหมด 7 รายการ ความยาวรวมกัน 40 วินาที เช่น 6, 6, 6, 6, 6, 5, 5 วินาที):
   - แต่ละฉากมี narration ภาษาไทยที่พูดเป็นธรรมชาติ กระชับ ฟังลื่นไหล
   - แต่ละฉากมี imagePrompt เป็นภาษาอังกฤษละเอียดสูงสำหรับ Imagen 3 (แนวตั้ง 9:16, photorealistic, high commercial lighting, no text, no watermark)
   - ฉากสุดท้ายปิดด้วย Call-to-Action ชวนกดตะกร้า/ลิงก์
3. fullScript คือบทพูดภาษาไทยทั้งหมดเรียงต่อกันตั้งแต่ hookNarration จนจบฉากที่ 7 สำหรับส่งเข้า TTS`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          hookNarration: { type: Type.STRING },
          hookVeoPrompt: { type: Type.STRING },
          hookDurationSeconds: { type: Type.NUMBER },
          scenes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sceneNumber: { type: Type.NUMBER },
                durationSeconds: { type: Type.NUMBER },
                narration: { type: Type.STRING },
                imagePrompt: { type: Type.STRING },
                visualStyle: { type: Type.STRING },
              },
              required: [
                'sceneNumber',
                'durationSeconds',
                'narration',
                'imagePrompt',
                'visualStyle',
              ],
            },
          },
          fullScript: { type: Type.STRING },
          callToAction: { type: Type.STRING },
          hashtags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          totalDurationSeconds: { type: Type.NUMBER },
        },
        required: [
          'title',
          'hookNarration',
          'hookVeoPrompt',
          'hookDurationSeconds',
          'scenes',
          'fullScript',
          'callToAction',
          'hashtags',
          'totalDurationSeconds',
        ],
      },
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error('Empty response from Gemini when generating video plan');
  }

  return JSON.parse(text) as VideoPlan;
}

/**
 * Generates a 9:16 vertical image using Imagen 3 and writes it to outPath.
 */
export async function generateImagen(prompt: string, outPath: string): Promise<string> {
  const ai = getClient();

  const response = await ai.models.generateImages({
    model: 'imagen-3.0-generate-002',
    prompt,
    config: {
      numberOfImages: 1,
      aspectRatio: '9:16',
      outputMimeType: 'image/png',
    },
  });

  const imageBytes = response.generatedImages?.[0]?.image?.imageBytes;
  if (!imageBytes) {
    throw new Error('Imagen did not return image bytes');
  }

  const buffer = Buffer.from(imageBytes, 'base64');
  await writeFile(outPath, buffer);
  return outPath;
}

/**
 * Generates a 5-second 9:16 video hook using Veo 3.1 with polling loop.
 */
export async function generateVeoHook(prompt: string, outPath: string): Promise<string> {
  const ai = getClient();

  let operation = await ai.models.generateVideos({
    model: 'veo-3.1-generate-preview',
    prompt,
    config: {
      aspectRatio: '9:16',
      durationSeconds: 5,
    },
  });

  const maxAttempts = 60;
  const pollIntervalMs = 10_000;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (operation.done) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    operation = await ai.operations.getVideosOperation({ operation });
  }

  if (!operation.done) {
    throw new Error('Veo video generation timed out after polling');
  }

  const generatedVideo = operation.response?.generatedVideos?.[0]?.video;
  if (!generatedVideo) {
    throw new Error('Veo operation completed without a generated video');
  }

  await ai.files.download({
    file: generatedVideo,
    downloadPath: outPath,
  });

  return outPath;
}

/**
 * Builds a standard 44-byte RIFF/WAVE header for raw PCM audio.
 */
function createWavHeader(
  pcmByteLength: number,
  sampleRate: number,
  numChannels: number,
  bitsPerSample: number,
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmByteLength, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmByteLength, 40);

  return header;
}

/**
 * Generates Thai voiceover using gemini-2.5-flash-preview-tts (Kore voice),
 * wraps raw PCM 24kHz 16-bit Mono with a WAV header, and saves to outPath.
 */
export async function generateVoiceover(
  scriptText: string,
  outPath: string,
): Promise<string> {
  const ai = getClient();

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash-preview-tts',
    contents: [
      {
        parts: [
          {
            text: `อ่านบทพากย์ภาษาไทยนี้ด้วยน้ำเสียงกระฉับกระเฉง เป็นธรรมชาติ น่าเชื่อถือ เหมาะกับวิดีโอสั้น:\n\n${scriptText}`,
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: 'Kore',
          },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((part) => part.inlineData?.data);
  const base64Pcm = audioPart?.inlineData?.data;

  if (!base64Pcm) {
    throw new Error('Gemini TTS did not return audio data');
  }

  const pcmBuffer = Buffer.from(base64Pcm, 'base64');
  const wavHeader = createWavHeader(pcmBuffer.length, 24_000, 1, 16);
  const wavBuffer = Buffer.concat([wavHeader, pcmBuffer]);

  await writeFile(outPath, wavBuffer);
  return outPath;
}

/**
 * Transcribes a WAV audio file into a short-line Thai SRT subtitle file using gemini-2.5-flash.
 */
export async function generateSrtFromAudio(
  audioPath: string,
  outSrtPath: string,
): Promise<string> {
  const ai = getClient();
  const audioBytes = await readFile(audioPath);

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [
      {
        parts: [
          {
            inlineData: {
              mimeType: 'audio/wav',
              data: audioBytes.toString('base64'),
            },
          },
          {
            text: `ถอดเสียงจากไฟล์ WAV นี้เป็นไฟล์ซับไตเติลรูปแบบ .srt ภาษาไทยที่ตรงเวลาแม่นยำ

ข้อกำหนด:
- ตอบกลับเป็นเนื้อหาไฟล์ SRT เท่านั้น ห้ามใส่ markdown code block หรือคำอธิบายเพิ่มเติม
- ใช้รูปแบบเวลา HH:MM:SS,mmm --> HH:MM:SS,mmm
- แต่ละบรรทัดต้องสั้น กระชับ (ไม่เกิน 18-22 ตัวอักษรต่อบรรทัด สูงสุด 2 บรรทัดต่อช่วง) เพื่อให้อ่านง่ายบนวิดีโอแนวตั้ง 9:16
- สะกดคำภาษาไทยให้ถูกต้อง`,
          },
        ],
      },
    ],
  });

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new Error('Gemini did not return SRT content');
  }

  const cleanedSrt = rawText
    .replace(/^```(?:srt)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  await writeFile(outSrtPath, `${cleanedSrt}\n`, 'utf8');
  return outSrtPath;
}
