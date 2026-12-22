import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { CustomVoiceModel } from '@modules/custom-voices/infrastructure/persistence/custom-voice.model';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import { StorageService } from '@modules/storage/application/services/storage.service';
import { MediaAssetsService } from '@modules/media/application/services/media-assets.service';
import { MediaAssetType } from '@modules/media/domain/entities/media-asset.entity';
import { buildGenerationCacheKey } from '@shared/utils/generation-cache-key.util';
import { CreditsService } from '@modules/credits/application/services/credits.service';
import { estimateVoiceMinutes, voiceCreditsPerMinute } from '@modules/credits/credits.constants';
import { CreditTransactionReason } from '@modules/credits/domain/entities/credit-transaction.entity';
import { VoiceProviderFactory } from '../../infrastructure/voice-provider.factory';
import { VoiceGenerationResult, VoiceInfo } from '../../domain/interfaces/voice-provider.interface';
import { GenerateSpeechDto } from '../dto/generate-speech.dto';
import { friendlyAssetName } from '@modules/media/domain/friendly-name';

export interface VoiceProviderStatus {
  name: string;
  available: boolean;
}

@Injectable()
export class VoiceService {
  constructor(
    private readonly providerFactory: VoiceProviderFactory,
    private readonly storageService: StorageService,
    private readonly mediaAssetsService: MediaAssetsService,
    private readonly eventEmitter: EventEmitter2,
    private readonly creditsService: CreditsService,
    @InjectModel(CustomVoiceModel)
    private readonly customVoicesModel: typeof CustomVoiceModel,
  ) {}

  /** Provider voice ids of clones owned by the caller's workspace. */
  private async ownCloneIds(user: AuthenticatedUser, provider: string): Promise<Set<string>> {
    if (!user.workspaceId) return new Set();
    const rows = await this.customVoicesModel.findAll({
      where: { workspaceId: user.workspaceId, provider },
      attributes: ['providerVoiceId'],
    });
    return new Set(rows.map((r) => r.providerVoiceId).filter((id): id is string => !!id));
  }

  /** A voiceId naming another tenant's clone (tracked in custom_voices under a
   * different workspace) must not be usable; stock voices aren't tracked there. */
  private async assertVoiceUsable(
    voiceId: string | undefined,
    provider: string,
    user: AuthenticatedUser,
  ): Promise<void> {
    if (!voiceId || user.isPlatformAdmin) return;
    const clone = await this.customVoicesModel.findOne({
      where: { provider, providerVoiceId: voiceId },
      attributes: ['workspaceId'],
    });
    if (clone && clone.workspaceId !== user.workspaceId) {
      throw new ForbiddenException('That voice belongs to another workspace');
    }
  }

  async generateSpeech(
    dto: GenerateSpeechDto,
    user: AuthenticatedUser,
  ): Promise<VoiceGenerationResult> {
    const provider = this.providerFactory.getProvider(dto.provider);
    await this.assertVoiceUsable(dto.voiceId, provider.name, user);
    const cacheKeyHash = buildGenerationCacheKey([
      'voice',
      provider.name,
      dto.model,
      dto.voiceId,
      dto.languageCode,
      dto.text,
    ]);

    const cached = await this.mediaAssetsService.findCached(user.id, cacheKeyHash);
    if (cached) {
      // A cache hit never calls the provider, so it never costs credits.
      const buffer = await this.storageService.readFile(cached.storageKey);
      return {
        provider: cached.provider ?? provider.name,
        model: cached.model ?? dto.model ?? '',
        mimeType: cached.mimeType,
        audioBase64: buffer.toString('base64'),
      };
    }

    const canCharge = Boolean(user.organizationId && user.workspaceId);
    const cost = estimateVoiceMinutes(dto.text) * voiceCreditsPerMinute(provider.name);
    if (canCharge) {
      await this.creditsService.reserve({
        organizationId: user.organizationId!,
        workspaceId: user.workspaceId!,
        amount: cost,
        reason: CreditTransactionReason.GENERATION_VOICE,
        userId: user.id,
      });
    }

    let result: VoiceGenerationResult;
    try {
      result = await provider.generateSpeech({
        text: dto.text,
        voiceId: dto.voiceId,
        model: dto.model,
        languageCode: dto.languageCode,
      });
    } catch (err) {
      if (canCharge) {
        await this.creditsService.refund({
          organizationId: user.organizationId!,
          workspaceId: user.workspaceId!,
          amount: cost,
          userId: user.id,
        });
      }
      throw err;
    }

    this.eventEmitter.emit('voice.generated', { provider: result.provider, userId: user.id });

    if (user.organizationId && user.workspaceId) {
      const buffer = Buffer.from(result.audioBase64, 'base64');
      const extension = result.mimeType.includes('mpeg')
        ? 'mp3'
        : (result.mimeType.split('/')[1] ?? 'mp3');
      const fileName = `speech-${Date.now()}.${extension}`;
      const stored = await this.storageService.uploadFile(
        { originalname: fileName, buffer, mimetype: result.mimeType },
        'gallery/voice',
      );

      await this.mediaAssetsService.saveGenerated(
        {
          organizationId: user.organizationId,
          workspaceId: user.workspaceId,
          fileName: friendlyAssetName(dto.text, 'Voiceover', extension),
          storageKey: stored.key,
          url: stored.url,
          mimeType: result.mimeType,
          sizeBytes: buffer.length,
          type: MediaAssetType.AUDIO,
          prompt: dto.text,
          provider: result.provider,
          model: result.model,
          voiceId: dto.voiceId ?? null,
          cacheKeyHash,
        },
        user.id,
      );
    }

    return result;
  }

  async listVoices(
    providerName: string | undefined,
    user: AuthenticatedUser,
  ): Promise<VoiceInfo[]> {
    const provider = this.providerFactory.getProvider(providerName);
    const voices = await provider.listVoices();
    if (user.isPlatformAdmin) return voices;
    // Cloned/generated voices on the shared vendor account belong to whichever
    // tenant created them - only stock voices plus the caller's own clones list.
    const own = await this.ownCloneIds(user, provider.name);
    return voices.filter(
      (voice) =>
        (voice.category !== 'cloned' && voice.category !== 'generated') || own.has(voice.id),
    );
  }

  async getProviderStatuses(): Promise<VoiceProviderStatus[]> {
    const names = this.providerFactory.listProviders();
    return Promise.all(
      names.map(async (name) => ({
        name,
        available: await this.providerFactory.getProvider(name).healthCheck(),
      })),
    );
  }

  listProviders(): string[] {
    return this.providerFactory.listProviders();
  }
}
