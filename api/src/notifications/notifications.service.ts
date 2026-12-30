import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, NotificationType } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';

type DbClient = PrismaService | Prisma.TransactionClient;

export interface NotificationPayloadInput {
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  relatedId?: string;
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_PUSH_TOKEN_REGEX = /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Lista las notificaciones del usuario. Las de tipo GROUP_INVITE incluyen `inviteStatus`:
   * PENDING (puede aceptar/rechazar), ACCEPTED (ya es miembro) o DECLINED (rechazada/cancelada).
   */
  async findAll(userId: string) {
    const notifications = await this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const groupIds = notifications
      .filter((n) => n.type === 'GROUP_INVITE' && n.relatedId)
      .map((n) => n.relatedId as string);
    if (groupIds.length === 0) return notifications;

    const memberships = await this.prisma.groupMember.findMany({
      where: { userId, groupId: { in: groupIds } },
      select: { groupId: true, status: true },
    });
    const statusByGroup = new Map(
      memberships.map((m) => [m.groupId, m.status]),
    );

    return notifications.map((n) => {
      if (n.type !== 'GROUP_INVITE' || !n.relatedId) return n;
      const status = statusByGroup.get(n.relatedId);
      const inviteStatus =
        status === 'PENDING'
          ? 'PENDING'
          : status === 'ACTIVE'
            ? 'ACCEPTED'
            : 'DECLINED';
      return { ...n, inviteStatus };
    });
  }

  /** Marca como leídas las notificaciones de invitación de un grupo */
  markInviteRead(userId: string, groupId: string) {
    return this.prisma.notification.updateMany({
      where: {
        userId,
        type: 'GROUP_INVITE',
        relatedId: groupId,
        isRead: false,
      },
      data: { isRead: true },
    });
  }

  /** Crea una notificación y despacha push vía Expo Push API (solo si no corre dentro de una transacción abierta). */
  async create(data: NotificationPayloadInput, db: DbClient = this.prisma) {
    const created = await db.notification.create({ data });
    if (db === this.prisma) {
      void this.dispatchPushNotifications([data]);
    }
    return created;
  }

  /** Crea varias notificaciones a la vez y despacha push en lote (solo si no corre dentro de una transacción abierta). */
  async createMany(
    data: NotificationPayloadInput[],
    db: DbClient = this.prisma,
  ) {
    if (data.length === 0) return { count: 0 };
    const result = await db.notification.createMany({ data });
    if (db === this.prisma) {
      void this.dispatchPushNotifications(data);
    }
    return result;
  }

  /**
   * Envía notificaciones push reales mediante Expo Push API a los usuarios que tienen
   * notificaciones activas y un expoPushToken válido registrado.
   */
  async dispatchPushNotifications(
    items: NotificationPayloadInput[],
  ): Promise<{ sent: number }> {
    if (items.length === 0) return { sent: 0 };
    if (
      process.env.NODE_ENV === 'test' &&
      process.env.ENABLE_PUSH_IN_TESTS !== 'true'
    ) {
      return { sent: 0 };
    }

    try {
      const userIds = Array.from(new Set(items.map((item) => item.userId)));
      if (!this.prisma?.user?.findMany) return { sent: 0 };

      const users = await this.prisma.user.findMany({
        where: {
          id: { in: userIds },
          isDeleted: false,
          notificationsEnabled: true,
          expoPushToken: { not: null },
        },
        select: {
          id: true,
          expoPushToken: true,
        },
      });

      const tokenByUser = new Map<string, string>();
      for (const u of users) {
        if (u.expoPushToken && EXPO_PUSH_TOKEN_REGEX.test(u.expoPushToken)) {
          tokenByUser.set(u.id, u.expoPushToken);
        }
      }

      if (tokenByUser.size === 0) return { sent: 0 };

      const messages = items
        .map((item) => {
          const to = tokenByUser.get(item.userId);
          if (!to) return null;
          const isGroupEvent =
            item.type === 'GROUP_EXPENSE' ||
            item.type === 'GROUP_INVITE' ||
            item.type === 'MEMBER_SUGGESTION';
          return {
            to,
            sound: 'default',
            title: item.title,
            body: item.message,
            data: {
              type: item.type,
              relatedId: item.relatedId ?? null,
              ...(isGroupEvent && item.relatedId
                ? { groupId: item.relatedId }
                : {}),
            },
          };
        })
        .filter((m): m is NonNullable<typeof m> => m !== null);

      if (messages.length === 0) return { sent: 0 };

      // Expo Push API recomienda lotes de hasta 100 mensajes
      let sent = 0;
      for (let i = 0; i < messages.length; i += 100) {
        const chunk = messages.slice(i, i + 100);
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        };
        if (process.env.EXPO_ACCESS_TOKEN?.trim()) {
          headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN.trim()}`;
        }

        const response = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify(chunk),
          signal: AbortSignal.timeout(10_000),
        });

        if (!response.ok) {
          this.logger.warn(`Expo Push API respondió HTTP ${response.status}`);
          continue;
        }

        // Procesar tickets para limpiar tokens inválidos (DeviceNotRegistered)
        try {
          const ticketPayload = (await response.json()) as {
            data?: Array<{
              status?: string;
              details?: { error?: string };
            }>;
          };
          const tickets = Array.isArray(ticketPayload?.data)
            ? ticketPayload.data
            : [];
          const deadTokens: string[] = [];
          tickets.forEach((ticket, idx) => {
            if (
              ticket?.status === 'error' &&
              ticket?.details?.error === 'DeviceNotRegistered' &&
              chunk[idx]?.to
            ) {
              deadTokens.push(chunk[idx].to);
            }
          });
          if (deadTokens.length > 0 && this.prisma?.user?.updateMany) {
            await this.prisma.user
              .updateMany({
                where: { expoPushToken: { in: deadTokens } },
                data: { expoPushToken: null },
              })
              .catch(() => {});
          }
        } catch {
          // Respuesta sin JSON parseable no debe romper el flujo
        }

        sent += chunk.length;
      }

      return { sent };
    } catch (err) {
      this.logger.warn(
        `No se pudo despachar push via Expo Push API: ${(err as Error).message}`,
      );
      return { sent: 0 };
    }
  }

  async markAsRead(userId: string, id: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id },
    });

    if (!notification || notification.userId !== userId) {
      throw new NotFoundException('Notificación no encontrada');
    }

    return this.prisma.notification.update({
      where: { id },
      data: { isRead: true },
    });
  }

  markAllAsRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
  }

  async remove(userId: string, id: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id },
    });

    if (!notification || notification.userId !== userId) {
      throw new NotFoundException('Notificación no encontrada');
    }

    await this.prisma.notification.delete({ where: { id } });
    return { message: 'Notificación eliminada' };
  }

  async removeAll(userId: string, onlyRead = false) {
    const where: Prisma.NotificationWhereInput = { userId };
    if (onlyRead) {
      where.isRead = true;
    }
    const result = await this.prisma.notification.deleteMany({ where });
    return { message: `${result.count} notificaciones eliminadas` };
  }
}
