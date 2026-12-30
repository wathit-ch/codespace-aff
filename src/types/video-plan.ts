export interface TrendIdea {
  title: string;
  productName: string;
  niche: string;
  hookAngle: string;
  targetAudience: string;
  estimatedPriceRange: string;
  searchKeywords: string[];
  whyTrending: string;
}

export interface SceneAsset {
  sceneNumber: number;
  durationSeconds: number;
  narration: string;
  imagePrompt: string;
  visualStyle: string;
  imagePath?: string;
}

export interface VideoPlan {
  title: string;
  hookNarration: string;
  hookVeoPrompt: string;
  hookDurationSeconds: number;
  scenes: SceneAsset[];
  fullScript: string;
  callToAction: string;
  hashtags: string[];
  totalDurationSeconds: number;
}

export interface PipelineInput {
  topic: string;
  affiliateUrl?: string;
  useVeoHook?: boolean;
}

export interface PipelineResult {
  jobId: string;
  topic: string;
  title: string;
  videoUrl: string;
  gcsUri: string;
  durationSeconds: number;
  usedVeoHook: boolean;
  plan: VideoPlan;
  createdAt: string;
}
