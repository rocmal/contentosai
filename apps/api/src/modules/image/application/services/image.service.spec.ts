import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import { buildGenerationCacheKey } from '@shared/utils/generation-cache-key.util';
import { ImageService } from './image.service';
import {
  IMAGE_ASPECT_RATIOS,
  nearestStandardOpenAiSize,
  openAiSizeFor,
} from '../../domain/image-formats';
import {
  IMAGE_STARTING_PICTURE_CREDITS,
  imageCreditCost,
} from '@modules/credits/credits.constants';

const user: AuthenticatedUser = {
  id: 'u1',
  email: 'u@example.com',
  organizationId: 'org-1',
  workspaceId: 'ws-1',
  roles: [],
  permissions: [],
};

const JPEG_DATA_URI = `data:image/jpeg;base64,${Buffer.from('fake-image-bytes').toString('base64')}`;

/** The first 24 bytes of a PNG: signature, then the IHDR chunk with a 1024 x 1024 size. */
const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
  Buffer.from('IHDR'),
  Buffer.from([0, 0, 4, 0, 0, 0, 4, 0]),
]);
const PICTURE_ID = '4f1c2d3e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const LOGO_ID = '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d';

function galleryItem(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    fileName: `${id}.png`,
    storageKey: `gallery/${id}.png`,
    type: 'image',
    sizeBytes: PNG_BYTES.length,
    workspaceId: 'ws-1',
    ...overrides,
  };
}

function makeService(
  providerResult: unknown = {
    provider: 'openai',
    model: 'gpt-image-2',
    status: 'completed',
    images: [JPEG_DATA_URI],
  },
  acceptsStartingPictures = true,
) {
  const generateImage = jest.fn().mockResolvedValue(providerResult);
  const credits = {
    reserve: jest.fn().mockResolvedValue(undefined),
    refund: jest.fn().mockResolvedValue(undefined),
  };
  const storage = {
    uploadFile: jest.fn().mockResolvedValue({ key: 'k', url: 'https://cdn/x.jpg' }),
    readFile: jest.fn().mockResolvedValue(PNG_BYTES),
  };
  const media = {
    findCached: jest.fn().mockResolvedValue(null),
    saveGenerated: jest.fn().mockResolvedValue(undefined),
    findForActor: jest.fn((id: string) => Promise.resolve(galleryItem(id))),
  };
  const service = new ImageService(
    {
      getProvider: () => ({ name: 'openai', acceptsStartingPictures, generateImage }),
      listProviders: () => ['openai', 'stability'],
    } as never,
    storage as never,
    media as never,
    { emit: jest.fn() } as never,
    credits as never,
    { get: (key: string) => (key === 'ai.image.openai.apiKey' ? 'sk-test' : '') } as never,
  );
  return { service, generateImage, credits, storage, media };
}

describe('openAiSizeFor', () => {
  it.each(IMAGE_ASPECT_RATIOS)('gives a valid gpt-image custom size for %s', (ratio) => {
    const [w, h] = openAiSizeFor(ratio).split('x').map(Number);
    expect(w % 16).toBe(0);
    expect(h % 16).toBe(0);
    expect(w / h).toBeGreaterThanOrEqual(1 / 3);
    expect(w / h).toBeLessThanOrEqual(3);
    expect(w * h).toBeGreaterThanOrEqual(655_360);
    expect(w * h).toBeLessThanOrEqual(8_294_400);
  });

  it('keeps the requested shape closely', () => {
    const [w, h] = openAiSizeFor('16:9').split('x').map(Number);
    expect(Math.abs(w / h - 16 / 9)).toBeLessThan(0.03);
    const [pw, ph] = openAiSizeFor('9:16').split('x').map(Number);
    expect(Math.abs(pw / ph - 9 / 16)).toBeLessThan(0.03);
  });

  it('falls back to one of the three standard sizes', () => {
    expect(nearestStandardOpenAiSize('16:9')).toBe('1536x1024');
    expect(nearestStandardOpenAiSize('9:16')).toBe('1024x1536');
    expect(nearestStandardOpenAiSize('1:1')).toBe('1024x1024');
  });
});

describe('imageCreditCost', () => {
  it('prices each vendor and tier, and falls back to the vendor standard tier', () => {
    expect(imageCreditCost('openai', 'draft')).toBe(2);
    expect(imageCreditCost('openai', 'standard')).toBe(13);
    expect(imageCreditCost('openai', 'high')).toBe(50);
    expect(imageCreditCost('stability', 'standard')).toBe(6);
    expect(imageCreditCost('stability', 'draft')).toBe(6);
  });
});

describe('ImageService.generateImage', () => {
  it('charges the tier price per image and refunds it if the provider fails', async () => {
    const { service, generateImage, credits } = makeService();
    generateImage.mockRejectedValue(new Error('vendor down'));

    await expect(
      service.generateImage(
        { prompt: 'a cat', provider: 'openai', quality: 'high', count: 2 },
        user,
      ),
    ).rejects.toThrow('vendor down');

    expect(credits.reserve).toHaveBeenCalledWith(expect.objectContaining({ amount: 100 }));
    expect(credits.refund).toHaveBeenCalledWith(expect.objectContaining({ amount: 100 }));
  });

  it('preview mode returns inline images, stores nothing and still charges', async () => {
    const { service, credits, storage, media, generateImage } = makeService();

    const result = await service.generateImage(
      {
        prompt: 'a cat',
        provider: 'openai',
        aspectRatio: '16:9',
        quality: 'standard',
        saveToGallery: false,
      },
      user,
    );

    expect(generateImage).toHaveBeenCalledWith(
      expect.objectContaining({ aspectRatio: '16:9', quality: 'standard' }),
    );
    expect(credits.reserve).toHaveBeenCalledWith(expect.objectContaining({ amount: 13 }));
    expect(result.creditsUsed).toBe(13);
    expect(result.images[0]).toMatch(/^data:image\/jpeg;base64,/);
    expect(storage.uploadFile).not.toHaveBeenCalled();
    expect(media.saveGenerated).not.toHaveBeenCalled();
    expect(media.findCached).not.toHaveBeenCalled();
  });

  it('default mode saves to storage and the gallery', async () => {
    const { service, storage, media } = makeService();

    const result = await service.generateImage({ prompt: 'a cat', provider: 'openai' }, user);

    expect(storage.uploadFile).toHaveBeenCalledTimes(1);
    expect(media.saveGenerated).toHaveBeenCalledTimes(1);
    expect(result.images).toEqual(['https://cdn/x.jpg']);
  });

  it('a cache hit costs nothing', async () => {
    const { service, credits, media, generateImage } = makeService();
    media.findCached.mockResolvedValue({
      url: 'https://cdn/cached.jpg',
      provider: 'openai',
      model: 'gpt-image-2',
    });

    const result = await service.generateImage({ prompt: 'a cat', provider: 'openai' }, user);

    expect(result.creditsUsed).toBe(0);
    expect(credits.reserve).not.toHaveBeenCalled();
    expect(generateImage).not.toHaveBeenCalled();
  });

  it('options report configured vendors and credits from the same table as the charge', () => {
    const { service } = makeService();
    const { providers } = service.getOptions();
    const openai = providers.find((p) => p.id === 'openai')!;

    expect(openai.configured).toBe(true);
    expect(openai.recommended).toBe(true);
    expect(openai.qualities.map((q) => q.credits)).toEqual([2, 13, 50]);
    expect(openai.startingPictures).toEqual({ max: 4, credits: IMAGE_STARTING_PICTURE_CREDITS });
    expect(providers.map((p) => p.id)).toEqual(['openai']);
  });
});

describe('ImageService.generateImage with starting pictures', () => {
  it('reads each picture from the caller’s Gallery, passes it on, and charges for each one', async () => {
    const { service, generateImage, credits, media, storage } = makeService();

    await service.generateImage(
      {
        prompt: 'put this pack on a salon counter',
        provider: 'openai',
        quality: 'standard',
        aspectRatio: '4:5',
        saveToGallery: false,
        startingPictureIds: [PICTURE_ID, LOGO_ID],
      },
      user,
    );

    expect(media.findForActor).toHaveBeenCalledWith(PICTURE_ID, user);
    expect(media.findForActor).toHaveBeenCalledWith(LOGO_ID, user);
    expect(storage.readFile).toHaveBeenCalledWith(`gallery/${PICTURE_ID}.png`);
    const sent = generateImage.mock.calls[0][0];
    expect(sent.startingPictures).toHaveLength(2);
    expect(sent.startingPictures[0].mimeType).toBe('image/png');
    expect(Buffer.compare(sent.startingPictures[0].data, PNG_BYTES)).toBe(0);
    expect(credits.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 13 + 2 * IMAGE_STARTING_PICTURE_CREDITS }),
    );
  });

  it('refuses a video as a starting picture before charging anything', async () => {
    const { service, generateImage, credits, media } = makeService();
    media.findForActor.mockResolvedValueOnce(
      galleryItem(PICTURE_ID, { type: 'video', fileName: 'clip.mp4' }) as never,
    );

    await expect(
      service.generateImage(
        { prompt: 'x', provider: 'openai', startingPictureIds: [PICTURE_ID] },
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(credits.reserve).not.toHaveBeenCalled();
    expect(generateImage).not.toHaveBeenCalled();
  });

  it('a picture from another workspace is not found, and nothing is charged', async () => {
    const { service, credits, media } = makeService();
    media.findForActor.mockRejectedValueOnce(new NotFoundException('not found'));

    await expect(
      service.generateImage(
        { prompt: 'x', provider: 'openai', startingPictureIds: [PICTURE_ID] },
        user,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(credits.reserve).not.toHaveBeenCalled();
  });

  it('refuses pictures for a provider that cannot start from one', async () => {
    const { service, credits, media } = makeService(undefined, false);

    await expect(
      service.generateImage(
        { prompt: 'x', provider: 'stability', startingPictureIds: [PICTURE_ID] },
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(media.findForActor).not.toHaveBeenCalled();
    expect(credits.reserve).not.toHaveBeenCalled();
  });

  it('keeps the cache key of a plain prompt unchanged, and a picture gives a different one', async () => {
    const { service, media } = makeService();

    await service.generateImage({ prompt: 'a cat', provider: 'openai' }, user);
    await service.generateImage(
      { prompt: 'a cat', provider: 'openai', startingPictureIds: [PICTURE_ID] },
      user,
    );

    const [plainKey, pictureKey] = media.findCached.mock.calls.map((call) => call[1]);
    expect(plainKey).toBe(
      buildGenerationCacheKey(['image', 'openai', undefined, undefined, 'standard', 'a cat']),
    );
    expect(pictureKey).not.toBe(plainKey);
  });
});
