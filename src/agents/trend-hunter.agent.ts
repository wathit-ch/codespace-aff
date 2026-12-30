import { GoogleGenAI } from '@google/genai';
import type { TrendIdea } from '../types/video-plan.js';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY environment variable is not set');
  }
  return new GoogleGenAI({ apiKey });
}

function extractJsonArray(rawText: string): TrendIdea[] {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const startIdx = cleaned.indexOf('[');
  const endIdx = cleaned.lastIndexOf(']');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error(`Model response did not contain a valid JSON array: ${rawText.slice(0, 300)}`);
  }

  const jsonSlice = cleaned.slice(startIdx, endIdx + 1);
  const parsed: unknown = JSON.parse(jsonSlice);
  if (!Array.isArray(parsed)) {
    throw new Error('Parsed trend response is not an array');
  }

  return parsed as TrendIdea[];
}

export async function huntAffiliateTrends(
  niche: string,
  count: number = 5,
): Promise<TrendIdea[]> {
  const ai = getClient();

  const prompt = `คุณคือผู้เชี่ยวชาญด้าน Affiliate Marketing และคอนเทนต์วิดีโอสั้น (TikTok Shop, Shopee Video, YouTube Shorts, Reels) ในประเทศไทย

ใช้เครื่องมือ Google Search ค้นหาเทรนด์สินค้า Affiliate ที่กำลังขายดีหรือกำลังเป็นกระแสในประเทศไทยตอนนี้ ในหมวดหมู่: "${niche}"

คัดเลือกมาทั้งหมด ${count} ไอเดียที่มีโอกาสปิดการขายสูง เหมาะสำหรับทำคลิปสั้นแนวตั้ง 45 วินาที

ตอบกลับเป็น JSON Array เท่านั้น (ห้ามใส่คำอธิบายนอก JSON) โดยแต่ละ object ต้องมีโครงสร้างดังนี้:
[
  {
    "title": "ชื่อหัวข้อคลิปที่น่าดึงดูด (ภาษาไทย)",
    "productName": "ชื่อสินค้าหรือกลุ่มสินค้าที่แนะนำ",
    "niche": "${niche}",
    "hookAngle": "มุมเปิดคลิป 5 วินาทีแรกที่หยุดนิ้วคนดู",
    "targetAudience": "กลุ่มเป้าหมายหลัก",
    "estimatedPriceRange": "ช่วงราคาโดยประมาณ (บาท)",
    "searchKeywords": ["คำค้นหา1", "คำค้นหา2", "คำค้นหา3"],
    "whyTrending": "เหตุผลที่กำลังเป็นกระแสในไทยตอนนี้"
  }
]`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      temperature: 0.7,
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error('Empty response from Gemini trend hunter');
  }

  return extractJsonArray(text);
}
