import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { OpenAIImageProvider } from './openai-image.provider';
import { StabilityProvider } from './stability.provider';

type FetchMock = jest.Mock<Promise<Response>, [string, RequestInit?]>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function config(values: Record<string, string>) {
  return { get: (key: string) => values[key] } as never;
}

describe('OpenAIImageProvider', () => {
  let fetchMock: FetchMock;
  const originalFetch = global.fetch;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterAll(() => {
    global.fetch = originalFetch;
  });

  const provider = () => new OpenAIImageProvider(config({ 'ai.image.openai.apiKey': 'sk-test' }));

  it('asks gpt-image-2 for the exact shape and tier, and never sends response_format', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [{ b64_json: 'AAAA' }] }));

    const result = await provider().generateImage({ prompt: 'a cat', aspectRatio: '16:9', quality: 'draft' });

    const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(body.model).toBe('gpt-image-2');
    expect(body.quality).toBe('low');
    expect(body.size).toMatch(/^\d+x\d+$/);
    expect(body).not.toHaveProperty('response_format');
    expect(result.images).toEqual(['data:image/jpeg;base64,AAAA']);
  });

  it('uses the model configured in OPENAI_IMAGE_MODEL', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [{ b64_json: 'AAAA' }] }));
    const p = new OpenAIImageProvider(
      config({ 'ai.image.openai.apiKey': 'sk-test', 'ai.image.openai.model': 'gpt-image-9' }),
    );

    await p.generateImage({ prompt: 'a cat' });

    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string).model).toBe('gpt-image-9');
  });

  it('retries once with a standard size if the custom size is rejected', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: { message: 'Invalid value for size' } }, 400))
      .mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'BBBB' }] }));

    const result = await provider().generateImage({ prompt: 'a cat', aspectRatio: '9:16' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string).size).toBe('1024x1536');
    expect(result.images).toHaveLength(1);
  });

  it('turns a content-policy refusal into a clear, non-retryable message', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: { message: 'Blocked by the safety system' } }, 400));

    await expect(provider().generateImage({ prompt: 'x', aspectRatio: '1:1' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('reports vendor outages and a missing key as service-unavailable', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: { message: 'boom' } }, 500));
    await expect(provider().generateImage({ prompt: 'x' })).rejects.toBeInstanceOf(ServiceUnavailableException);

    const unconfigured = new OpenAIImageProvider(config({}));
    await expect(unconfigured.generateImage({ prompt: 'x' })).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  describe('starting from pictures', () => {
    const pictures = [
      { mimeType: 'image/png' as const, data: Buffer.from('png-bytes') },
      { mimeType: 'image/jpeg' as const, data: Buffer.from('jpeg-bytes') },
    ];

    it('sends them to the edits endpoint as image[] parts, never with input_fidelity', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({
          data: [{ b64_json: 'CCCC' }],
          usage: { input_tokens_details: { image_tokens: 2048 }, output_tokens: 1200 },
        }),
      );

      const result = await provider().generateImage({
        prompt: 'put this pack on a salon counter',
        aspectRatio: '4:5',
        quality: 'standard',
        startingPictures: pictures,
      });

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.openai.com/v1/images/edits');
      const form = init?.body as FormData;
      expect(form).toBeInstanceOf(FormData);
      expect(form.get('model')).toBe('gpt-image-2');
      expect(form.get('prompt')).toBe('put this pack on a salon counter');
      expect(form.get('quality')).toBe('medium');
      expect(form.get('size')).toMatch(/^\d+x\d+$/);
      expect(form.has('input_fidelity')).toBe(false);
      expect(form.has('response_format')).toBe(false);
      const parts = form.getAll('image[]') as File[];
      expect(parts.map((part) => [part.name, part.type])).toEqual([
        ['picture-1.png', 'image/png'],
        ['picture-2.jpg', 'image/jpeg'],
      ]);
      expect(Buffer.from(await parts[0].arrayBuffer()).toString()).toBe('png-bytes');
      // Multipart: fetch sets the boundary itself, so no Content-Type is given.
      expect(init?.headers).toEqual({ Authorization: 'Bearer sk-test' });
      expect(result.images).toEqual(['data:image/jpeg;base64,CCCC']);
    });

    it('retries the size on the edits endpoint too, keeping the pictures', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ error: { message: 'Invalid value for size' } }, 400))
        .mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'DDDD' }] }));

      await provider().generateImage({
        prompt: 'x',
        aspectRatio: '9:16',
        startingPictures: pictures,
      });

      expect(fetchMock.mock.calls[1][0]).toBe('https://api.openai.com/v1/images/edits');
      const retried = fetchMock.mock.calls[1][1]?.body as FormData;
      expect(retried.get('size')).toBe('1024x1536');
      expect(retried.getAll('image[]')).toHaveLength(2);
    });

    it('says plainly when OpenAI cannot read a picture', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ error: { message: 'Invalid image file or mode for image 1' } }, 400),
      );

      await expect(
        provider().generateImage({ prompt: 'x', aspectRatio: '1:1', startingPictures: pictures }),
      ).rejects.toThrow('could not read one of your starting pictures');
    });
  });
});

describe('StabilityProvider', () => {
  let fetchMock: FetchMock;
  const originalFetch = global.fetch;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterAll(() => {
    global.fetch = originalFetch;
  });

  const provider = () => new StabilityProvider(config({ 'ai.image.stability.apiKey': 'sk-test' }));
  const okImage = () => jsonResponse({ image: 'CCCC', finish_reason: 'SUCCESS' });

  it('sends the aspect ratio (it used to ignore it) and uses Core for standard', async () => {
    fetchMock.mockImplementation(async () => okImage());

    await provider().generateImage({ prompt: 'a cat', aspectRatio: '4:5', quality: 'standard' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/generate/core');
    const form = init?.body as FormData;
    expect(form.get('aspect_ratio')).toBe('4:5');
    expect(form.get('prompt')).toBe('a cat');
  });

  it('uses Ultra for the high tier', async () => {
    fetchMock.mockImplementation(async () => okImage());

    await provider().generateImage({ prompt: 'a cat', aspectRatio: '1:1', quality: 'high' });

    expect(fetchMock.mock.calls[0][0]).toContain('/generate/ultra');
  });

  it('generates the requested count (it used to return one and charge for all)', async () => {
    fetchMock.mockImplementation(async () => okImage());

    const result = await provider().generateImage({ prompt: 'a cat', aspectRatio: '1:1', count: 3 });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.images).toHaveLength(3);
  });

  it('maps an explicit size to the nearest supported ratio', async () => {
    fetchMock.mockImplementation(async () => okImage());

    await provider().generateImage({ prompt: 'a cat', size: '1792x1024' });

    expect((fetchMock.mock.calls[0][1]?.body as FormData).get('aspect_ratio')).toBe('16:9');
  });

  it('treats a filtered image as a refundable, non-retryable failure', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ image: 'CCCC', finish_reason: 'CONTENT_FILTERED' }));

    await expect(provider().generateImage({ prompt: 'x', aspectRatio: '1:1' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
