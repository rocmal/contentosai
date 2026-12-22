import { StorageService, storedExtension } from './storage.service';

describe('storedExtension', () => {
  it('keeps the extension of pictures, video, audio, PDF and text (lower-cased)', () => {
    expect(storedExtension('Bridal Facial Kit.JPG')).toBe('.jpg');
    expect(storedExtension('clip.mov')).toBe('.mov');
    expect(storedExtension('voice note.m4a')).toBe('.m4a');
    expect(storedExtension('speech-1.wav')).toBe('.wav');
    expect(storedExtension('price list.pdf')).toBe('.pdf');
  });

  it('stores anything a browser could run as .bin', () => {
    for (const name of [
      'page.html',
      'page.HTM',
      'logo.svg',
      'x.js',
      'x.mjs',
      'feed.xml',
      'a.xhtml',
      'a.php',
    ]) {
      expect(storedExtension(name)).toBe('.bin');
    }
  });

  it('gives a file with no extension .bin', () => {
    expect(storedExtension('blob')).toBe('.bin');
    expect(storedExtension('')).toBe('.bin');
  });
});

describe('StorageService.uploadFile', () => {
  it('names the stored file from the safe extension, never the uploader’s own one', async () => {
    const upload = jest.fn((input: { key: string }): Promise<{ key: string; url: string }> =>
      Promise.resolve({ key: input.key, url: `https://cdn/${input.key}` }),
    );
    const service = new StorageService(
      { getProvider: () => ({ upload }) } as never,
      { findOne: jest.fn() } as never,
    );

    await service.uploadFile(
      { originalname: 'evil.html', buffer: Buffer.from('<script>'), mimetype: 'image/png' },
      'gallery',
    );
    await service.uploadFile(
      { originalname: 'pack.png', buffer: Buffer.from('png'), mimetype: 'image/png' },
      'gallery',
    );

    expect(upload.mock.calls[0][0].key).toMatch(/^gallery\/[0-9a-f-]{36}\.bin$/);
    expect(upload.mock.calls[1][0].key).toMatch(/^gallery\/[0-9a-f-]{36}\.png$/);
  });
});
