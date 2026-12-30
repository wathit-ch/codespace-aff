import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { huntAffiliateTrends } from './agents/trend-hunter.agent.js';
import { runVideoPipeline } from './pipeline/generate-video.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

const trendsRequestSchema = z.object({
  niche: z.string().min(1, 'niche is required'),
  count: z.number().int().min(1).max(20).optional().default(5),
});

const generateRequestSchema = z.object({
  topic: z.string().min(1, 'topic is required'),
  affiliateUrl: z.string().url('affiliateUrl must be a valid URL').optional(),
  useVeoHook: z.boolean().optional().default(true),
});

function apiKeyAuth(req: Request, res: Response, next: NextFunction): void {
  const expectedKey = process.env.PIPELINE_API_KEY;
  if (!expectedKey) {
    next();
    return;
  }

  const providedKey = req.header('x-api-key');
  if (providedKey !== expectedKey) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
}

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'ai-shorts-pipeline' });
});

app.post('/api/trends', apiKeyAuth, async (req: Request, res: Response) => {
  const parsed = trendsRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid request payload',
      details: parsed.error.flatten(),
    });
    return;
  }

  try {
    const { niche, count } = parsed.data;
    const trends = await huntAffiliateTrends(niche, count);
    res.json({ niche, count: trends.length, trends });
  } catch (error) {
    console.error('[POST /api/trends] Error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch affiliate trends',
    });
  }
});

app.post('/api/generate', apiKeyAuth, async (req: Request, res: Response) => {
  const parsed = generateRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid request payload',
      details: parsed.error.flatten(),
    });
    return;
  }

  try {
    const result = await runVideoPipeline(parsed.data);
    res.json(result);
  } catch (error) {
    console.error('[POST /api/generate] Error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to generate video',
    });
  }
});

const port = Number(process.env.PORT || 8080);
app.listen(port, () => {
  console.log(`ai-shorts-pipeline server listening on port ${port}`);
});
