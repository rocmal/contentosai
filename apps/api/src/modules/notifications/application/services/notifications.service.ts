import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { AuthenticatedUser } from '@common/interfaces/jwt-payload.interface';
import { OrganizationMemberModel } from '@modules/organizations/infrastructure/persistence/organization-member.model';
import { FindAllOptions, PaginatedResult } from '@shared/interfaces/base-repository.interface';
import { Notification } from '../../domain/entities/notification.entity';
import {
  INotificationsRepository,
  NOTIFICATIONS_REPOSITORY,
} from '../../domain/repositories/notification-repository.interface';
import { PushService } from './push.service';
import { CreateNotificationDto } from '../dto/create-notification.dto';
import { UpdateNotificationDto } from '../dto/update-notification.dto';

/**
 * No `notifications.created` event is emitted here - doing so would let a
 * listener react to a notification by creating another notification, looping
 * forever.
 */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(NOTIFICATIONS_REPOSITORY)
    private readonly notificationsRepository: INotificationsRepository,
    private readonly pushService: PushService,
    @InjectModel(OrganizationMemberModel)
    private readonly membersModel: typeof OrganizationMemberModel,
  ) {}

  /** HTTP entry point: the recipient must belong to the caller's organization
   * (or be the caller / a platform admin). Internal system callers (queues,
   * reminders) use create() directly and are trusted. */
  async createFromActor(
    dto: CreateNotificationDto,
    actor: AuthenticatedUser,
  ): Promise<Notification> {
    if (!actor.isPlatformAdmin && dto.userId !== actor.id) {
      const membership = actor.organizationId
        ? await this.membersModel.findOne({
            where: { organizationId: actor.organizationId, userId: dto.userId },
          })
        : null;
      if (!membership) {
        throw new ForbiddenException('You can only notify members of your own organization');
      }
    }
    return this.create(dto, actor.id);
  }

  async create(dto: CreateNotificationDto, actorId?: string): Promise<Notification> {
    const notification = await this.notificationsRepository.create(
      {
        userId: dto.userId,
        title: dto.title,
        message: dto.message,
        type: dto.type,
        metadata: dto.metadata ?? null,
      },
      actorId,
    );
    // Fire and forget: PushService never throws, and the in-app record is already saved.
    // `link` names the app screen to open when the push is tapped (gallery, calendar, video).
    const link = typeof dto.metadata?.link === 'string' ? dto.metadata.link : undefined;
    void this.pushService.sendToUser(dto.userId, {
      title: dto.title,
      body: dto.message,
      data: link ? { notificationId: notification.id, link } : { notificationId: notification.id },
    });
    return notification;
  }

  async findAll(options?: FindAllOptions): Promise<PaginatedResult<Notification>> {
    return this.notificationsRepository.findAll(options);
  }

  async findByUser(
    userId: string,
    options?: FindAllOptions,
  ): Promise<PaginatedResult<Notification>> {
    return this.notificationsRepository.listByUser(userId, options);
  }

  async findById(id: string): Promise<Notification> {
    const notification = await this.notificationsRepository.findById(id);
    if (!notification) {
      throw new NotFoundException(`Notification with id "${id}" not found`);
    }
    return notification;
  }

  /**
   * Same lookup as findById, but for the single-record read/write routes,
   * which are reached by id rather than through the already-user-scoped
   * findByUser list. Without this, `notifications.read`/`.update`/`.delete`
   * being granted at all (even just "read/update/delete your own") would let
   * one user act on another user's notification by id.
   */
  private async findOwnedById(id: string, actorId: string): Promise<Notification> {
    const notification = await this.findById(id);
    if (notification.userId !== actorId) {
      throw new ForbiddenException('You do not have access to this notification');
    }
    return notification;
  }

  async findOwned(id: string, actorId: string): Promise<Notification> {
    return this.findOwnedById(id, actorId);
  }

  async update(id: string, dto: UpdateNotificationDto, actorId: string): Promise<Notification> {
    await this.findOwnedById(id, actorId);
    return this.notificationsRepository.update(id, dto, actorId);
  }

  async markAsRead(id: string, actorId: string): Promise<Notification> {
    await this.findOwnedById(id, actorId);
    return this.notificationsRepository.update(id, { readAt: new Date() }, actorId);
  }

  async remove(id: string, actorId: string): Promise<void> {
    await this.findOwnedById(id, actorId);
    await this.notificationsRepository.delete(id, actorId);
  }
}
