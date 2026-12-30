import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { GroupsService } from './groups.service';

describe('GroupsService - Reglas de administración y sugerencias', () => {
  let service: GroupsService;
  let mockPrisma: any;
  let mockUsersService: any;
  let mockMailService: any;
  let mockNotifications: any;
  let mockBalanceService: any;
  let mockBillingService: any;

  beforeEach(() => {
    mockPrisma = {
      group: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
      },
      groupMember: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        delete: jest.fn(),
      },
    };
    mockUsersService = {
      findById: jest.fn().mockResolvedValue({ id: 'user-2', name: 'Mateo' }),
    };
    mockMailService = {
      sendGroupInvitation: jest.fn(),
    };
    mockNotifications = {
      create: jest.fn().mockResolvedValue(undefined),
    };
    mockBalanceService = {
      getBalance: jest.fn().mockResolvedValue({
        isSettled: true,
        balances: [{ userId: 'admin-1', net: 0 }],
      }),
    };
    mockBillingService = {
      assertCanCreateGroup: jest.fn().mockResolvedValue(undefined),
    };

    service = new GroupsService(
      mockPrisma,
      mockUsersService,
      mockMailService,
      mockNotifications,
      mockBalanceService,
      mockBillingService,
    );
  });

  it('debe delegar removeMember a leaveGroup cuando el usuario intenta eliminarse a sí mismo (evitando grupo sin ADMIN)', async () => {
    mockPrisma.groupMember.findUnique.mockResolvedValue({
      userId: 'admin-1',
      groupId: 'group-1',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    // 0 otros admins, pero 1 otro miembro activo
    mockPrisma.groupMember.count
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1);

    await expect(
      service.removeMember('admin-1', 'group-1', 'admin-1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('debe crear notificación de tipo MEMBER_SUGGESTION al sugerir un miembro', async () => {
    mockPrisma.group.findUnique.mockResolvedValue({
      id: 'group-1',
      name: 'Viaje',
      members: [
        { userId: 'admin-1', role: 'ADMIN', status: 'ACTIVE' },
        { userId: 'user-2', role: 'MEMBER', status: 'ACTIVE' },
      ],
    });
    mockPrisma.groupMember.findMany.mockResolvedValue([
      { userId: 'admin-1', role: 'ADMIN', status: 'ACTIVE' },
    ]);

    await service.suggestMember('user-2', 'group-1', {
      email: 'nuevo@finova.com',
    });

    expect(mockNotifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'admin-1',
        type: 'MEMBER_SUGGESTION',
        relatedId: 'group-1',
      }),
    );
  });

  it('debe omitir icon Base64 al listar grupos en findAll', async () => {
    await service.findAll('user-1');

    expect(mockPrisma.group.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.not.objectContaining({ icon: true }),
      }),
    );
  });

  it('debe incluir paymentAlias y paymentBank de miembros activos en findOne pero omitirlos en invitaciones pendientes', async () => {
    mockPrisma.group.findUnique.mockResolvedValue({
      id: 'group-1',
      name: 'Asado',
      members: [{ userId: 'admin-1', role: 'ADMIN', status: 'ACTIVE' }],
    });
    await service.findOne('admin-1', 'group-1');

    expect(mockPrisma.group.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          members: expect.objectContaining({
            where: { status: 'ACTIVE' },
            include: {
              user: {
                select: expect.objectContaining({
                  paymentAlias: true,
                  paymentBank: true,
                }),
              },
            },
          }),
        }),
      }),
    );

    mockPrisma.groupMember.findUnique.mockResolvedValue({
      userId: 'admin-1',
      groupId: 'group-1',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    mockPrisma.groupMember.findMany.mockResolvedValue([]);
    await service.listPendingInvitations('admin-1', 'group-1');

    expect(mockPrisma.groupMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { groupId: 'group-1', status: 'PENDING' },
        include: {
          user: {
            select: expect.not.objectContaining({
              paymentAlias: true,
              paymentBank: true,
            }),
          },
        },
      }),
    );
  });

  it('debe propagar 403 ForbiddenException cuando se supera el limite de grupos activos del plan Gratis', async () => {
    mockBillingService.assertCanCreateGroup.mockRejectedValueOnce(
      new ForbiddenException({
        code: 'PLAN_LIMIT_GROUPS',
        message: 'Límite alcanzado',
      }),
    );

    await expect(
      service.create('user-free', { name: 'Tercer grupo' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('debe guardar defaultSplitConfig por porcentajes cuando los miembros son activos y suman 100%', async () => {
    mockPrisma.groupMember.findUnique.mockResolvedValue({
      userId: 'admin-1',
      groupId: 'group-1',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    mockPrisma.groupMember.findMany.mockResolvedValue([
      { userId: 'admin-1' },
      { userId: 'member-2' },
    ]);
    mockPrisma.group.update = jest.fn().mockResolvedValue({
      id: 'group-1',
      defaultSplitConfig: {
        mode: 'PERCENTAGE',
        participants: [
          { userId: 'admin-1', included: true, percentage: 60 },
          { userId: 'member-2', included: true, percentage: 40 },
        ],
      },
    });

    const result = await service.update('admin-1', 'group-1', {
      defaultSplitConfig: {
        mode: 'PERCENTAGE',
        participants: [
          { userId: 'admin-1', included: true, percentage: 60 },
          { userId: 'member-2', included: true, percentage: 40 },
        ],
      },
    });

    expect(mockPrisma.group.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'group-1' },
        data: expect.objectContaining({
          defaultSplitConfig: {
            mode: 'PERCENTAGE',
            participants: [
              { userId: 'admin-1', included: true, percentage: 60 },
              { userId: 'member-2', included: true, percentage: 40 },
            ],
          },
        }),
      }),
    );
    expect(result.defaultSplitConfig).toBeDefined();
  });

  it('debe rechazar defaultSplitConfig en modo PERCENTAGE si no suma 100%', async () => {
    mockPrisma.groupMember.findUnique.mockResolvedValue({
      userId: 'admin-1',
      groupId: 'group-1',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    mockPrisma.groupMember.findMany.mockResolvedValue([
      { userId: 'admin-1' },
      { userId: 'member-2' },
    ]);

    await expect(
      service.update('admin-1', 'group-1', {
        defaultSplitConfig: {
          mode: 'PERCENTAGE',
          participants: [
            { userId: 'admin-1', included: true, percentage: 50 },
            { userId: 'member-2', included: true, percentage: 30 },
          ],
        },
      }),
    ).rejects.toThrow('100%');
  });

  it('rechaza settle si el grupo aún tiene deudas pendientes (AUD3-18)', async () => {
    mockPrisma.groupMember.findUnique.mockResolvedValue({
      userId: 'admin-1',
      groupId: 'group-1',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    mockBalanceService.getBalance.mockResolvedValueOnce({
      isSettled: false,
      balances: [
        { userId: 'admin-1', net: 5000 },
        { userId: 'user-2', net: -5000 },
      ],
    });

    await expect(service.settle('admin-1', 'group-1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('bloquea acceptInvitation con 403 PLAN_LIMIT_GROUPS cuando el usuario Gratis alcanzó 3 grupos activos (AUD3-18)', async () => {
    mockPrisma.groupMember.findUnique.mockResolvedValue({
      userId: 'user-free',
      groupId: 'group-4',
      status: 'PENDING',
    });
    mockBillingService.assertCanCreateGroup.mockRejectedValueOnce(
      new ForbiddenException({
        code: 'PLAN_LIMIT_GROUPS',
        message: 'El plan Gratis permite hasta 3 grupos activos.',
      }),
    );

    await expect(
      service.acceptInvitation('user-free', 'group-4'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PLAN_LIMIT_GROUPS' }),
    });
  });
});
