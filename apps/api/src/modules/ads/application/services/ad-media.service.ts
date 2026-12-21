import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import { EncryptionService } from '@shared/security/encryption.service';
import { MediaAssetsService } from '@modules/media/application/services/media-assets.service';
import { MediaAssetType } from '@modules/media/domain/entities/media-asset.entity';
import { StorageService } from '@modules/storage/application/services/storage.service';
import { AdMedia } from '../../domain/creative';
import { MetaMarketingApiClient } from '../../infrastructure/meta-marketing-api.client';
import { adsHttpError } from '../ads-errors';
import { AdsConnection, AdsConnectionService } from './ads-connection.service';

/** What a prepared item's token carries. Encrypted, so the browser can hold it but neither read nor change it. */
interface MediaTokenPayload {
  w: string;
  a: string;
  m: string;
  k: 'image' | 'video';
  h?: string;
  v?: string;
  iat: number;
}

export interface PreparedAdMedia {
  /** Handed back when creating the campaign. */
  mediaToken: string;
  mediaAssetId: string;
  kind: 'image' | 'video';
  /** Pictures are ready at once; videos once Facebook has prepared them (see videoState). */
  ready: boolean;
}

/** A prepared item is usable for a day; after that the person picks it again. */
const MEDIA_TOKEN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Meta takes ad pictures up to 30 MB; Gallery files are 25 MB at most anyway. */
const MAX_AD_FILE_BYTES = 30 * 1024 * 1024;

/**
 * Gallery pictures and videos copied into the ad account. A separate step from creating the campaign, so a video
 * can be uploaded and prepared by Facebook (minutes, sometimes) without one long request: the Ads page prepares
 * each item when it is picked and checks a video until it is ready.
 */
@Injectable()
export class AdMediaService {
  private readonly logger = new Logger(AdMediaService.name);

  constructor(
    private readonly connections: AdsConnectionService,
    private readonly mediaAssetsService: MediaAssetsService,
    private readonly storageService: StorageService,
    private readonly encryptionService: EncryptionService,
    private readonly metaApi: MetaMarketingApiClient,
  ) {}

  async prepare(user: AuthenticatedUser, mediaAssetId: string): Promise<PreparedAdMedia> {
    const connection = await this.connections.requireConnection(user);
    const asset = await this.mediaAssetsService.findForActor(mediaAssetId, user);
    if (asset.type !== MediaAssetType.IMAGE && asset.type !== MediaAssetType.VIDEO) {
      throw new BadRequestException(`"${asset.fileName}" is not a picture or a video.`);
    }
    if (asset.sizeBytes > MAX_AD_FILE_BYTES) {
      throw new BadRequestException(`"${asset.fileName}" is too large for an ad (over 30 MB).`);
    }

    let bytes: Buffer;
    try {
      bytes = await this.storageService.readFile(asset.storageKey);
    } catch (err) {
      this.logger.error(
        `Could not read ${asset.id} (${asset.storageKey}) for an ad: ${(err as Error).message}`,
      );
      throw new ServiceUnavailableException(
        `Could not open "${asset.fileName}" just now. Please try again.`,
      );
    }

    const base = {
      w: connection.workspaceId,
      a: connection.settings.adAccountId,
      m: asset.id,
      iat: Date.now(),
    };
    try {
      if (asset.type === MediaAssetType.IMAGE) {
        const hash = await this.metaApi.uploadImage(
          connection.token,
          connection.settings.adAccountId,
          bytes,
        );
        return {
          mediaToken: this.encode({ ...base, k: 'image', h: hash }),
          mediaAssetId: asset.id,
          kind: 'image',
          ready: true,
        };
      }
      const videoId = await this.metaApi.uploadVideo(
        connection.token,
        connection.settings.adAccountId,
        bytes,
        asset.fileName,
        asset.mimeType || 'video/mp4',
      );
      return {
        mediaToken: this.encode({ ...base, k: 'video', v: videoId }),
        mediaAssetId: asset.id,
        kind: 'video',
        ready: false,
      };
    } catch (error) {
      throw adsHttpError(error, `take "${asset.fileName}"`);
    }
  }

  /** Whether Facebook has finished preparing an uploaded video. */
  async videoState(
    user: AuthenticatedUser,
    mediaToken: string,
  ): Promise<{ ready: boolean; failed: boolean }> {
    const connection = await this.connections.requireConnection(user);
    const payload = this.decode(mediaToken, connection);
    if (payload.k !== 'video' || !payload.v) return { ready: true, failed: false };
    try {
      const state = await this.metaApi.videoState(connection.token, payload.v);
      return {
        ready: state.status === 'ready' && !!state.thumbnailUrl,
        failed: state.status === 'error',
      };
    } catch (error) {
      throw adsHttpError(error, 'check your video');
    }
  }

  /** The ad's picture or video, checked to belong to this workspace and ad account. */
  async resolve(
    connection: AdsConnection,
    mediaToken: string,
  ): Promise<{ media: AdMedia; mediaAssetId: string }> {
    const payload = this.decode(mediaToken, connection);
    if (payload.k === 'image' && payload.h) {
      return { media: { kind: 'image', imageHash: payload.h }, mediaAssetId: payload.m };
    }
    if (payload.k === 'video' && payload.v) {
      const state = await this.metaApi.videoState(connection.token, payload.v);
      if (state.status === 'error') {
        throw new BadRequestException(
          'Facebook could not use one of the videos. Pick another video, or the same one again.',
        );
      }
      if (state.status !== 'ready' || !state.thumbnailUrl) {
        throw new ConflictException(
          'Facebook is still preparing a video. Wait a minute, then press Create again.',
        );
      }
      return {
        media: { kind: 'video', videoId: payload.v, thumbnailUrl: state.thumbnailUrl },
        mediaAssetId: payload.m,
      };
    }
    throw new BadRequestException('Pick the ad pictures and videos again.');
  }

  private encode(payload: MediaTokenPayload): string {
    return this.encryptionService.encrypt(JSON.stringify(payload));
  }

  private decode(mediaToken: string, connection: AdsConnection): MediaTokenPayload {
    let payload: MediaTokenPayload;
    try {
      payload = JSON.parse(this.encryptionService.decrypt(mediaToken)) as MediaTokenPayload;
    } catch {
      throw new BadRequestException('Pick the ad pictures and videos again.');
    }
    if (
      payload.w !== connection.workspaceId ||
      payload.a !== connection.settings.adAccountId ||
      Date.now() - payload.iat > MEDIA_TOKEN_MAX_AGE_MS
    ) {
      throw new BadRequestException(
        'Pick the ad pictures and videos again (they were prepared for another ad account, or too long ago).',
      );
    }
    return payload;
  }
}
