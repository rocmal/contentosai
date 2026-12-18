import { ImageAspectRatio, ImageQuality } from '../image-formats';

/** A picture the new image starts from: kept as it is, changed only where the prompt says. */
export interface StartingPicture {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  data: Buffer;
}

export interface ImageGenerationRequest {
  prompt: string;
  /** Explicit `WIDTHxHEIGHT`; ignored when `aspectRatio` is given. */
  size?: string;
  /** Preferred way to ask for a shape - each provider maps it to its own parameters. */
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQuality;
  count?: number;
  model?: string;
  /** Pictures to start from. Only sent to a provider whose `acceptsStartingPictures` is true. */
  startingPictures?: StartingPicture[];
}

export interface ImageGenerationResult {
  provider: string;
  model: string;
  status: 'completed' | 'processing';
  images: string[];
  jobId?: string;
  /** Credits taken for this request (0 when served from the cache). */
  creditsUsed?: number;
}

/** Port every image-generation provider adapter implements. */
export interface IImageProvider {
  readonly name: string;
  /** True when the provider can start from pictures (ImageGenerationRequest.startingPictures). */
  readonly acceptsStartingPictures?: boolean;
  generateImage(request: ImageGenerationRequest): Promise<ImageGenerationResult>;
}
