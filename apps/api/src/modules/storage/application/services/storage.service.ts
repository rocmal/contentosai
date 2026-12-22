import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import { MediaAssetModel } from '@modules/media/infrastructure/persistence/media-asset.model';
import { assertInWorkspace, tenantScope } from '@shared/security/tenant-scope';
import { randomUUID } from 'crypto';
import { extname } from 'path';
import { StorageProviderFactory } from '../../infrastructure/storage-provider.factory';
import { StoredFile } from '../../domain/interfaces/storage-provider.interface';

export interface UploadableFile {
  originalname: string;
  buffer: Buffer;
  mimetype: string;
}

/** Extensions a stored file may keep: pictures, video, audio, PDF and plain text. */
const SAFE_EXTENSIONS = new Set(
  [
    'png jpg jpeg webp gif avif heic heif bmp',
    'mp4 m4v mov webm mkv avi 3gp',
    'mp3 m4a aac wav ogg oga opus weba flac amr',
    'pdf txt csv',
  ]
    .join(' ')
    .split(' ')
    .map((extension) => `.${extension}`),
);

/**
 * The extension a stored file gets. Stored files are public and served from the site's own address
 * (/storage/uploads, by extension), so a page, SVG or script stored there would run with the site's rights and
 * could read a visitor's sign-in from the browser. Until 2026-12-18 the uploader's own file name decided it (and
 * POST /storage/upload took any file); now anything but the types above is stored as ".bin", which browsers
 * download instead of opening.
 */
export function storedExtension(originalName: string): string {
  const extension = extname(originalName).toLowerCase();
  return SAFE_EXTENSIONS.has(extension) ? extension : '.bin';
}

@Injectable()
export class StorageService {
  constructor(
    private readonly providerFactory: StorageProviderFactory,
    @InjectModel(MediaAssetModel)
    private readonly mediaAssetsModel: typeof MediaAssetModel,
  ) {}

  async uploadFile(file: UploadableFile, keyPrefix = 'general'): Promise<StoredFile> {
    const key = `${keyPrefix}/${randomUUID()}${storedExtension(file.originalname)}`;
    return this.providerFactory.getProvider().upload({
      key,
      buffer: file.buffer,
      contentType: file.mimetype,
    });
  }

  async getUrl(key: string): Promise<string> {
    return this.providerFactory.getProvider().getUrl(key);
  }

  /** HTTP entry point: a signed/fresh URL is only minted for a key that maps
   * to a media asset in the caller's workspace (platform admins excepted).
   * Keys with no media record are not exposed this way; internal callers that
   * already checked ownership use getUrl() directly. */
  async getUrlForUser(key: string, user: AuthenticatedUser): Promise<string> {
    if (!user.isPlatformAdmin) {
      const asset = await this.mediaAssetsModel.findOne({
        where: { storageKey: key },
        attributes: ['workspaceId'],
      });
      if (!asset) throw new NotFoundException('File not found');
      assertInWorkspace(asset, tenantScope(user), 'File');
    }
    return this.getUrl(key);
  }

  async readFile(key: string): Promise<Buffer> {
    return this.providerFactory.getProvider().read(key);
  }

  async delete(key: string): Promise<void> {
    await this.providerFactory.getProvider().delete(key);
  }
}
