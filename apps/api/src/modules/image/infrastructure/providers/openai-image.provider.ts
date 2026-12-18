import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  IImageProvider,
  ImageGenerationRequest,
  ImageGenerationResult,
  StartingPicture,
} from '../../domain/interfaces/image-provider.interface';
import {
  nearestStandardOpenAiSize,
  OPENAI_QUALITY,
  openAiSizeFor,
} from '../../domain/image-formats';

interface OpenAIImagesResponse {
  data: { url?: string; b64_json?: string }[];
  usage?: {
    input_tokens_details?: { image_tokens?: number; text_tokens?: number };
    output_tokens?: number;
  };
}

const PICTURE_EXTENSION: Record<StartingPicture['mimeType'], string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

interface OpenAIErrorBody {
  error?: { message?: string; code?: string };
}

/** Image generation through OpenAI's gpt-image family. DALL-E 2 and 3 were shut
 * down on 2026-05-12, and gpt-image-1.5 / gpt-image-1-mini follow on
 * 2026-12-01, so the model is configurable (OPENAI_IMAGE_MODEL) and defaults to
 * gpt-image-2. gpt-image models always return base64 and reject DALL-E's
 * `response_format`, so it is never sent.
 *
 * With starting pictures (Image Studio's "Start from your own picture") the
 * request goes to /v1/images/edits as multipart `image[]` parts instead.
 * `input_fidelity` is never sent: OpenAI says to omit it for GPT Image 2 and
 * later, which always read input pictures at high fidelity. Note: OpenAI marks
 * gpt-image-2 deprecated, shutting down 2027-02-10 - move OPENAI_IMAGE_MODEL
 * to its successor before then. */
@Injectable()
export class OpenAIImageProvider implements IImageProvider {
  readonly name = 'openai';
  readonly acceptsStartingPictures = true;
  private readonly logger = new Logger(OpenAIImageProvider.name);
  private readonly fallbackModel = 'gpt-image-2';

  constructor(private readonly configService: ConfigService) {}

  async generateImage(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
    const apiKey = this.configService.get<string>('ai.image.openai.apiKey') ?? '';
    if (!apiKey) {
      throw new ServiceUnavailableException('OpenAI image generation is not configured');
    }

    const model =
      request.model ??
      this.configService.get<string>('ai.image.openai.model') ??
      this.fallbackModel;
    const size = request.aspectRatio
      ? openAiSizeFor(request.aspectRatio)
      : (request.size ?? '1024x1024');

    const pictures = request.startingPictures ?? [];
    let response = await this.post(apiKey, model, request, size, pictures);

    // A custom size is documented as supported, but if the account's model
    // rejects it, retry once with the nearest of the three standard sizes - the
    // studio then trims the result to the platform's exact ratio.
    if (response.status === 400 && request.aspectRatio) {
      const detail = await this.errorMessage(response);
      if (/size/i.test(detail)) {
        response = await this.post(
          apiKey,
          model,
          request,
          nearestStandardOpenAiSize(request.aspectRatio),
          pictures,
        );
      } else {
        throw this.toException(400, detail, pictures.length > 0);
      }
    }

    if (!response.ok) {
      throw this.toException(
        response.status,
        await this.errorMessage(response),
        pictures.length > 0,
      );
    }

    const body = (await response.json()) as OpenAIImagesResponse;
    if (pictures.length > 0) {
      // OpenAI does not publish how many tokens a starting picture costs; this is what the
      // IMAGE_STARTING_PICTURE_CREDITS price is checked against.
      this.logger.log(
        `Image from ${pictures.length} starting picture(s): ${body.usage?.input_tokens_details?.image_tokens ?? 'unknown'} image input tokens, ${body.usage?.output_tokens ?? 'unknown'} output tokens`,
      );
    }
    const images = body.data.map((item) =>
      item.b64_json ? `data:image/jpeg;base64,${item.b64_json}` : (item.url ?? ''),
    );
    if (images.length === 0 || images.some((image) => !image)) {
      throw new ServiceUnavailableException('OpenAI returned no image. Please try again.');
    }

    return { provider: this.name, model, status: 'completed', images };
  }

  private post(
    apiKey: string,
    model: string,
    request: ImageGenerationRequest,
    size: string,
    pictures: StartingPicture[],
  ): Promise<Response> {
    if (pictures.length > 0) {
      const form = new FormData();
      form.append('model', model);
      form.append('prompt', request.prompt);
      form.append('n', String(request.count ?? 1));
      form.append('size', size);
      form.append('quality', OPENAI_QUALITY[request.quality ?? 'standard']);
      form.append('output_format', 'jpeg');
      form.append('output_compression', '92');
      pictures.forEach((picture, index) => {
        form.append(
          'image[]',
          new Blob([new Uint8Array(picture.data)], { type: picture.mimeType }),
          `picture-${index + 1}.${PICTURE_EXTENSION[picture.mimeType]}`,
        );
      });
      return fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(110_000),
      });
    }

    return fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        prompt: request.prompt,
        n: request.count ?? 1,
        size,
        quality: OPENAI_QUALITY[request.quality ?? 'standard'],
        // JPEG keeps each response to a few hundred KB instead of several MB of PNG.
        output_format: 'jpeg',
        output_compression: 92,
      }),
      signal: AbortSignal.timeout(110_000),
    });
  }

  private async errorMessage(response: Response): Promise<string> {
    try {
      const body = (await response.clone().json()) as OpenAIErrorBody;
      return body.error?.message ?? `status ${response.status}`;
    } catch {
      return `status ${response.status}`;
    }
  }

  private toException(status: number, detail: string, withPictures = false): Error {
    if (status === 400 && /safety|policy|moderation|blocked/i.test(detail)) {
      return new BadRequestException(
        withPictures
          ? 'OpenAI declined this prompt or picture under its content policy. Try a different picture or wording - no credits were used.'
          : 'OpenAI declined this prompt under its content policy. Rephrase it and try again - no credits were used.',
      );
    }
    if (
      status === 400 &&
      withPictures &&
      /(invalid|unsupported|could not|unable to)[^.]*(image|file|format|mime)/i.test(detail)
    ) {
      this.logger.warn(`OpenAI could not read a starting picture: ${detail}`);
      return new BadRequestException(
        'OpenAI could not read one of your starting pictures. Try it as a JPEG or PNG - no credits were used.',
      );
    }
    // The vendor's own wording (account, key, quota, billing) is for the
    // operator, not the customer - log it here and show a plain message.
    this.logger.error(`OpenAI image request failed (${status}): ${detail}`);
    if (status === 401 || status === 403) {
      return new ServiceUnavailableException(
        'Image generation is temporarily unavailable on our side. Please try again later - no credits were used.',
      );
    }
    if (status === 429) {
      return new ServiceUnavailableException(
        'Image generation is busy right now. Please try again in a minute - no credits were used.',
      );
    }
    return new ServiceUnavailableException(
      'The image could not be generated. Please try again - no credits were used.',
    );
  }
}
