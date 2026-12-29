import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  AppStateStatus,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  AlertCircle,
  AlertTriangle,
  BellOff,
  Check,
  CheckCheck,
  ChevronRight,
  MoreHorizontal,
  Receipt,
  RefreshCw,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { SwipeableNotificationRow } from '../../components/notifications/SwipeableNotificationRow';
import {
  AppNotification,
  countUnreadNotifications,
  formatNotificationTime,
  groupNotificationsByPeriod,
  isActionableGroupInvite,
  isMemberSuggestionNotification,
  NotificationSection,
  restoreNotificationInList,
} from '../../utils/notifications';

type FilterMode = 'ALL' | 'UNREAD';

interface Props {
  /** Avisa al navegador cuántas notificaciones sin leer hay (para el badge del tab) */
  onUnreadChange?: (count: number) => void;
}

const SkeletonBlock = ({
  width,
  height,
  borderRadius,
  backgroundColor,
}: {
  width: number | `${number}%`;
  height: number;
  borderRadius: number;
  backgroundColor: string;
}) => (
  <View style={{ width, height, borderRadius, backgroundColor }} />
);

export const NotificationsScreen = ({ onUnreadChange }: Props) => {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const { showAlert, showConfirm, toast } = useDialog();

  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [actionsMenuVisible, setActionsMenuVisible] = useState(false);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [isSwiping, setIsSwiping] = useState(false);

  const itemsRef = useRef<AppNotification[]>([]);
  const hasLoadedRef = useRef(false);
  const fetchIdRef = useRef(0);
  const mutationEpochRef = useRef(0);
  const pendingDeletesRef = useRef<Set<string>>(new Set());
  const respondingIdsRef = useRef<Set<string>>(new Set());
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const unreadCount = useMemo(() => countUnreadNotifications(items), [items]);
  const readCount = items.length - unreadCount;

  useEffect(() => {
    if (!hasLoadedRef.current) return;
    onUnreadChange?.(unreadCount);
  }, [unreadCount, onUnreadChange]);

  const load = useCallback(
    async (options?: { silent?: boolean; forceApply?: boolean }) => {
      const fetchId = ++fetchIdRef.current;
      const startEpoch = mutationEpochRef.current;
      if (!options?.silent && itemsRef.current.length === 0) {
        setHasError(false);
      }
      try {
        const res = await apiClient.get<AppNotification[]>('/notifications');
        if (fetchId !== fetchIdRef.current) return;
        if (!options?.forceApply && startEpoch !== mutationEpochRef.current) {
          return;
        }
        hasLoadedRef.current = true;
        setHasError(false);
        setItems(res.data);
        onUnreadChange?.(countUnreadNotifications(res.data));
      } catch (e) {
        if (fetchId !== fetchIdRef.current) return;
        console.error('Error cargando notificaciones', e);
        if (itemsRef.current.length === 0) {
          setHasError(true);
        }
      } finally {
        if (fetchId === fetchIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [onUnreadChange],
  );

  useFocusEffect(
    useCallback(() => {
      void load({ silent: hasLoadedRef.current });

      appStateRef.current = AppState.currentState;
      const subscription = AppState.addEventListener(
        'change',
        (nextState: AppStateStatus) => {
          const prev = appStateRef.current;
          appStateRef.current = nextState;
          if (
            (prev === 'background' || prev === 'inactive') &&
            nextState === 'active'
          ) {
            void load({ silent: true });
          }
        },
      );

      return () => {
        subscription.remove();
      };
    }, [load]),
  );

  const visibleItems = useMemo(() => {
    if (filterMode === 'UNREAD') {
      return items.filter((n) => !n.isRead);
    }
    return items;
  }, [items, filterMode]);

  const sections = useMemo<NotificationSection[]>(
    () => groupNotificationsByPeriod(visibleItems),
    [visibleItems],
  );

  const handleMarkAllRead = useCallback(async () => {
    setActionsMenuVisible(false);
    setOpenSwipeId(null);

    const previouslyUnreadIds = new Set(
      itemsRef.current.filter((n) => !n.isRead).map((n) => n.id),
    );
    if (previouslyUnreadIds.size === 0) return;

    mutationEpochRef.current += 1;
    setItems((prev) => prev.map((n) => (n.isRead ? n : { ...n, isRead: true })));

    try {
      await apiClient.patch('/notifications/read-all');
      toast('Todas marcadas como leídas');
    } catch (e) {
      console.error('Error marcando como leídas', e);
      mutationEpochRef.current += 1;
      setItems((prev) =>
        prev.map((n) =>
          previouslyUnreadIds.has(n.id) ? { ...n, isRead: false } : n,
        ),
      );
      toast('No se pudieron marcar como leídas');
    }
  }, [toast]);

  const handleDeleteOne = useCallback(
    async (id: string) => {
      if (pendingDeletesRef.current.has(id)) return;

      const current = itemsRef.current;
      const originalIndex = current.findIndex((n) => n.id === id);
      if (originalIndex === -1) return;
      const target = current[originalIndex];

      pendingDeletesRef.current.add(id);
      mutationEpochRef.current += 1;
      setOpenSwipeId((prev) => (prev === id ? null : prev));
      setItems((prev) => prev.filter((n) => n.id !== id));

      try {
        await apiClient.delete(`/notifications/${id}`);
      } catch (e) {
        console.error('Error eliminando notificación', e);
        mutationEpochRef.current += 1;
        setItems((prev) => restoreNotificationInList(prev, target, originalIndex));
        toast('No se pudo eliminar la notificación');
      } finally {
        pendingDeletesRef.current.delete(id);
      }
    },
    [toast],
  );

  const handleClearRead = useCallback(async () => {
    setActionsMenuVisible(false);
    setOpenSwipeId(null);

    const readSnapshot = itemsRef.current
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.isRead);
    if (readSnapshot.length === 0) return;

    mutationEpochRef.current += 1;
    setItems((prev) => prev.filter((n) => !n.isRead));

    try {
      await apiClient.delete('/notifications?onlyRead=true');
      toast('Notificaciones leídas eliminadas');
    } catch (e) {
      console.error('Error eliminando notificaciones leídas', e);
      mutationEpochRef.current += 1;
      setItems((prev) => {
        let next = prev;
        for (const { item, index } of readSnapshot) {
          next = restoreNotificationInList(next, item, index);
        }
        return next;
      });
      toast('No se pudieron eliminar las notificaciones leídas');
    }
  }, [toast]);

  const handleClearAll = useCallback(async () => {
    setActionsMenuVisible(false);
    setOpenSwipeId(null);

    const confirmed = await showConfirm({
      title: 'Eliminar todas',
      message:
        'Se eliminarán todas tus notificaciones, incluidas las que aún no leíste.',
      confirmText: 'Eliminar todas',
      destructive: true,
    });
    if (!confirmed) return;

    const snapshot = itemsRef.current;
    if (snapshot.length === 0) return;

    mutationEpochRef.current += 1;
    setItems([]);

    try {
      await apiClient.delete('/notifications');
      toast('Todas las notificaciones eliminadas');
    } catch (e) {
      console.error('Error vaciando notificaciones', e);
      mutationEpochRef.current += 1;
      setItems((prev) => (prev.length === 0 ? snapshot : prev));
      toast('No se pudieron eliminar las notificaciones');
    }
  }, [showConfirm, toast]);

  const respondInvite = useCallback(
    async (n: AppNotification, action: 'accept' | 'reject') => {
      if (!n.relatedId || respondingIdsRef.current.has(n.id)) return;

      const groupId = n.relatedId;
      const nextStatus = action === 'accept' ? 'ACCEPTED' : 'DECLINED';
      const affectedSnapshot = itemsRef.current
        .filter(
          (item) =>
            item.type === 'GROUP_INVITE' &&
            !isMemberSuggestionNotification(item) &&
            item.relatedId === groupId,
        )
        .map((item) => ({
          id: item.id,
          isRead: item.isRead,
          inviteStatus: item.inviteStatus,
        }));

      respondingIdsRef.current.add(n.id);
      mutationEpochRef.current += 1;
      setOpenSwipeId((prev) => (prev === n.id ? null : prev));

      // Actualización optimista inmediata
      setItems((prev) =>
        prev.map((item) => {
          if (
            item.type === 'GROUP_INVITE' &&
            !isMemberSuggestionNotification(item) &&
            item.relatedId === groupId
          ) {
            return { ...item, isRead: true, inviteStatus: nextStatus };
          }
          return item;
        }),
      );

      if (action === 'reject') {
        toast('Invitación rechazada');
      }

      try {
        await apiClient.post(`/groups/${groupId}/invitations/${action}`);
        if (action === 'accept') {
          navigation.navigate('Grupos', {
            screen: 'GroupDetail',
            params: { groupId },
          });
        }
      } catch (e: any) {
        mutationEpochRef.current += 1;
        const snapshotById = new Map(
          affectedSnapshot.map((entry) => [entry.id, entry]),
        );
        setItems((prev) =>
          prev.map((item) => {
            const orig = snapshotById.get(item.id);
            if (!orig) return item;
            return {
              ...item,
              isRead: orig.isRead,
              inviteStatus: orig.inviteStatus,
            };
          }),
        );
        const msg =
          e.response?.data?.message || 'No se pudo responder la invitación';
        await showAlert({
          title: 'Error',
          message: Array.isArray(msg) ? msg[0] : msg,
        });
        void load({ silent: true, forceApply: true });
      } finally {
        respondingIdsRef.current.delete(n.id);
      }
    },
    [load, navigation, showAlert, toast],
  );

  const handlePress = useCallback(
    (n: AppNotification) => {
      if (openSwipeId === n.id) {
        setOpenSwipeId(null);
        return;
      }
      if (openSwipeId !== null) {
        setOpenSwipeId(null);
      }

      if (!n.isRead) {
        mutationEpochRef.current += 1;
        setItems((prev) =>
          prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)),
        );
        apiClient.patch(`/notifications/${n.id}/read`).catch((e) => {
          console.error('Error marcando notificación como leída', e);
          mutationEpochRef.current += 1;
          setItems((prev) =>
            prev.map((x) => (x.id === n.id ? { ...x, isRead: false } : x)),
          );
        });
      }

      if (n.type === 'BUDGET_ALERT') {
        navigation.navigate('Finanzas');
        return;
      }
      if (n.type === 'SYSTEM') {
        navigation.navigate('Perfil');
        return;
      }

      const isSuggestion = isMemberSuggestionNotification(n);
      if (
        n.type === 'GROUP_INVITE' &&
        !isSuggestion &&
        (n.inviteStatus === 'PENDING' || n.inviteStatus === 'DECLINED')
      ) {
        return;
      }

      if (n.relatedId) {
        navigation.navigate('Grupos', {
          screen: 'GroupDetail',
          params: { groupId: n.relatedId, refreshTimestamp: Date.now() },
        });
      }
    },
    [navigation, openSwipeId],
  );

  const getVisualMeta = useCallback(
    (item: AppNotification) => {
      const readIconBg = isDark ? 'rgba(148, 163, 184, 0.12)' : '#F1F5F9';

      if (item.type === 'BUDGET_ALERT') {
        const isExceeded = item.title.toLowerCase().includes('superado');
        const accent = isExceeded
          ? colors.expense
          : isDark
            ? '#FBBF24'
            : '#D97706';
        return {
          Icon: AlertTriangle,
          accent,
          unreadBg: isExceeded
            ? isDark
              ? 'rgba(251, 113, 133, 0.18)'
              : '#FEF2F2'
            : isDark
              ? 'rgba(251, 191, 36, 0.16)'
              : '#FFFBEB',
          readBg: readIconBg,
        };
      }

      if (item.type === 'SYSTEM') {
        const accent = isDark ? '#FBBF24' : '#D97706';
        return {
          Icon: Trophy,
          accent,
          unreadBg: isDark ? 'rgba(251, 191, 36, 0.16)' : '#FFFBEB',
          readBg: readIconBg,
        };
      }

      if (item.type === 'GROUP_INVITE' || item.type === 'MEMBER_SUGGESTION') {
        return {
          Icon: Users,
          accent: colors.brand,
          unreadBg: isDark ? 'rgba(59, 130, 246, 0.2)' : '#EFF6FF',
          readBg: readIconBg,
        };
      }

      const expenseAccent = isDark ? '#818CF8' : '#4F46E5';
      return {
        Icon: Receipt,
        accent: expenseAccent,
        unreadBg: isDark ? 'rgba(129, 140, 248, 0.2)' : '#EEF2FF',
        readBg: readIconBg,
      };
    },
    [colors.brand, colors.expense, isDark],
  );

  const handleOpenSwipe = useCallback((id: string) => {
    setOpenSwipeId(id);
  }, []);

  const handleCloseSwipe = useCallback((id: string) => {
    setOpenSwipeId((prev) => (prev === id ? null : prev));
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: AppNotification }) => {
      const { Icon, accent, unreadBg, readBg } = getVisualMeta(item);
      const isSuggestion = isMemberSuggestionNotification(item);
      const isPendingInvite = isActionableGroupInvite(item);
      const isAcceptedInvite =
        item.type === 'GROUP_INVITE' &&
        !isSuggestion &&
        item.inviteStatus === 'ACCEPTED';
      const isDeclinedInvite =
        item.type === 'GROUP_INVITE' &&
        !isSuggestion &&
        item.inviteStatus === 'DECLINED';
      const isUnread = !item.isRead;
      const timeLabel = formatNotificationTime(item.createdAt);

      const cardBg = isUnread
        ? isDark
          ? '#1E2D45'
          : '#FFFFFF'
        : isDark
          ? 'rgba(30, 41, 59, 0.58)'
          : 'rgba(255, 255, 255, 0.72)';

      const cardBorder = isUnread
        ? isDark
          ? 'rgba(59, 130, 246, 0.34)'
          : '#DBEAFE'
        : colors.borderSubtle;

      return (
        <SwipeableNotificationRow
          id={item.id}
          isOpen={openSwipeId === item.id}
          onOpen={handleOpenSwipe}
          onClose={handleCloseSwipe}
          onSwipeActiveChange={setIsSwiping}
          onDelete={() => void handleDeleteOne(item.id)}
        >
          <TouchableOpacity
            testID={`notification-card-${item.id}`}
            activeOpacity={0.78}
            onPress={() => handlePress(item)}
            style={[
              styles.card,
              {
                backgroundColor: cardBg,
                borderColor: cardBorder,
                shadowOpacity: isUnread ? (isDark ? 0.22 : 0.045) : 0,
                elevation: isUnread ? 2 : 0,
              },
            ]}
          >
            {/* Barra lateral sutil para destacar no leídas */}
            {isUnread && (
              <View
                testID={`notification-unread-bar-${item.id}`}
                style={[styles.unreadBar, { backgroundColor: accent }]}
              />
            )}

            <View style={styles.cardInner}>
              <View
                style={[
                  styles.iconBadge,
                  { backgroundColor: isUnread ? unreadBg : readBg },
                ]}
              >
                <Icon
                  size={17}
                  color={isUnread ? accent : colors.textMuted}
                  strokeWidth={2.1}
                />
              </View>

              <View style={styles.cardBody}>
                <View style={styles.cardHeaderRow}>
                  <Text
                    testID={`notification-title-${item.id}`}
                    style={[
                      styles.cardTitle,
                      {
                        fontFamily: isUnread
                          ? 'Inter_700Bold'
                          : 'Inter_500Medium',
                        color: isUnread
                          ? colors.textPrimary
                          : colors.textSecondary,
                      },
                    ]}
                    numberOfLines={2}
                  >
                    {item.title}
                  </Text>

                  <View style={styles.timeMeta}>
                    {timeLabel ? (
                      <Text
                        style={[
                          styles.timeText,
                          {
                            color: isUnread
                              ? colors.textSecondary
                              : colors.textMuted,
                          },
                        ]}
                      >
                        {timeLabel}
                      </Text>
                    ) : null}
                    {isUnread && (
                      <View
                        testID={`notification-unread-dot-${item.id}`}
                        style={[
                          styles.unreadDot,
                          { backgroundColor: colors.brand },
                        ]}
                      />
                    )}
                  </View>
                </View>

                <Text
                  style={[
                    styles.cardMessage,
                    {
                      color: isUnread ? colors.textSecondary : colors.textMuted,
                    },
                  ]}
                  numberOfLines={3}
                >
                  {item.message}
                </Text>

                {isPendingInvite && (
                  <View style={styles.inviteActions}>
                    <TouchableOpacity
                      testID={`invite-accept-${item.id}`}
                      onPress={() => void respondInvite(item, 'accept')}
                      activeOpacity={0.82}
                      style={[
                        styles.inviteBtnPrimary,
                        { backgroundColor: colors.brand },
                      ]}
                    >
                      <Text style={styles.inviteBtnPrimaryText}>Aceptar</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID={`invite-reject-${item.id}`}
                      onPress={() => void respondInvite(item, 'reject')}
                      activeOpacity={0.8}
                      style={[
                        styles.inviteBtnSecondary,
                        {
                          backgroundColor: colors.bgInput,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.inviteBtnSecondaryText,
                          { color: colors.textSecondary },
                        ]}
                      >
                        Rechazar
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                {isAcceptedInvite && (
                  <View
                    testID={`invite-status-accepted-${item.id}`}
                    style={styles.inviteStatusRow}
                  >
                    <Check size={13} color={colors.income} strokeWidth={2.5} />
                    <Text
                      style={[styles.inviteStatusText, { color: colors.income }]}
                    >
                      Invitación aceptada · Ver grupo
                    </Text>
                    <ChevronRight size={13} color={colors.income} />
                  </View>
                )}

                {isDeclinedInvite && (
                  <Text
                    testID={`invite-status-declined-${item.id}`}
                    style={[
                      styles.inviteDeclinedText,
                      { color: colors.textMuted },
                    ]}
                  >
                    Invitación rechazada o cancelada
                  </Text>
                )}
              </View>
            </View>
          </TouchableOpacity>
        </SwipeableNotificationRow>
      );
    },
    [
      colors.bgInput,
      colors.border,
      colors.borderSubtle,
      colors.brand,
      colors.income,
      colors.textMuted,
      colors.textPrimary,
      colors.textSecondary,
      getVisualMeta,
      handleCloseSwipe,
      handleDeleteOne,
      handleOpenSwipe,
      handlePress,
      isDark,
      openSwipeId,
      respondInvite,
    ],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: NotificationSection }) => {
      const isFirst = sections[0]?.key === section.key;
      return (
        <View
          style={[
            styles.sectionHeader,
            { paddingTop: isFirst ? 2 : 12 },
          ]}
        >
          <Text
            testID={`notifications-section-${section.key}`}
            style={[styles.sectionHeaderText, { color: colors.textMuted }]}
          >
            {section.title}
          </Text>
        </View>
      );
    },
    [colors.textMuted, sections],
  );

  const skeletonBg = isDark ? '#334155' : '#E2E8F0';
  const subtitleText =
    unreadCount > 0
      ? `${unreadCount} sin leer`
      : items.length > 0
        ? 'Todo al día'
        : null;

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      {/* Header limpio alineado con Mis Finanzas */}
      <View style={styles.header}>
        <View style={styles.headerTitleCol}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            Notificaciones
          </Text>
          {!loading && subtitleText ? (
            <Text
              testID="notifications-subtitle"
              style={[
                styles.headerSubtitle,
                {
                  color: unreadCount > 0 ? colors.brand : colors.textMuted,
                  fontFamily:
                    unreadCount > 0 ? 'Inter_600SemiBold' : 'Inter_400Regular',
                },
              ]}
            >
              {subtitleText}
            </Text>
          ) : null}
        </View>

        {!loading && items.length > 0 && (
          <TouchableOpacity
            testID="notifications-actions-button"
            onPress={() => {
              setOpenSwipeId(null);
              setActionsMenuVisible(true);
            }}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Acciones de notificaciones"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={[
              styles.headerActionBtn,
              {
                backgroundColor: colors.bgCard,
                borderColor: colors.border,
              },
            ]}
          >
            <MoreHorizontal size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Barra sutil de filtros y acción rápida */}
      {!loading && items.length > 0 && (
        <View style={styles.filterBar}>
          <View style={styles.filterPills}>
            <TouchableOpacity
              testID="notifications-filter-all"
              onPress={() => {
                setOpenSwipeId(null);
                setFilterMode('ALL');
              }}
              activeOpacity={0.75}
              style={[
                styles.filterPill,
                {
                  backgroundColor:
                    filterMode === 'ALL' ? colors.brand : colors.bgCard,
                  borderColor:
                    filterMode === 'ALL' ? colors.brand : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterPillText,
                  {
                    color:
                      filterMode === 'ALL' ? '#FFFFFF' : colors.textSecondary,
                  },
                ]}
              >
                Todas
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="notifications-filter-unread"
              onPress={() => {
                setOpenSwipeId(null);
                setFilterMode('UNREAD');
              }}
              activeOpacity={0.75}
              style={[
                styles.filterPill,
                {
                  backgroundColor:
                    filterMode === 'UNREAD' ? colors.brand : colors.bgCard,
                  borderColor:
                    filterMode === 'UNREAD' ? colors.brand : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterPillText,
                  {
                    color:
                      filterMode === 'UNREAD'
                        ? '#FFFFFF'
                        : colors.textSecondary,
                  },
                ]}
              >
                {unreadCount > 0 ? `Sin leer (${unreadCount})` : 'Sin leer'}
              </Text>
            </TouchableOpacity>
          </View>

          {unreadCount > 0 && (
            <TouchableOpacity
              testID="notifications-quick-mark-read"
              onPress={() => void handleMarkAllRead()}
              activeOpacity={0.75}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.quickReadBtn}
            >
              <CheckCheck size={14} color={colors.brand} />
              <Text style={[styles.quickReadText, { color: colors.brand }]}>
                Marcar leídas
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Contenido */}
      {loading && items.length === 0 ? (
        <View style={styles.skeletonContainer} testID="notifications-skeleton">
          <SkeletonBlock
            width={44}
            height={11}
            borderRadius={4}
            backgroundColor={skeletonBg}
          />
          {[1, 2, 3, 4].map((idx) => (
            <View
              key={idx}
              style={[
                styles.skeletonCard,
                {
                  backgroundColor: colors.bgCard,
                  borderColor: colors.borderSubtle,
                },
              ]}
            >
              <SkeletonBlock
                width={36}
                height={36}
                borderRadius={11}
                backgroundColor={skeletonBg}
              />
              <View style={{ flex: 1, gap: 7 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <SkeletonBlock
                    width="58%"
                    height={14}
                    borderRadius={5}
                    backgroundColor={skeletonBg}
                  />
                  <SkeletonBlock
                    width={46}
                    height={11}
                    borderRadius={4}
                    backgroundColor={skeletonBg}
                  />
                </View>
                <SkeletonBlock
                  width="92%"
                  height={12}
                  borderRadius={4}
                  backgroundColor={skeletonBg}
                />
                <SkeletonBlock
                  width="68%"
                  height={12}
                  borderRadius={4}
                  backgroundColor={skeletonBg}
                />
              </View>
            </View>
          ))}
        </View>
      ) : hasError && items.length === 0 ? (
        <View style={styles.stateWrapper}>
          <View
            style={[
              styles.stateCard,
              {
                backgroundColor: colors.bgCard,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.stateIconBadge,
                {
                  backgroundColor: isDark
                    ? 'rgba(251, 113, 133, 0.16)'
                    : '#FEF2F2',
                },
              ]}
            >
              <AlertCircle size={24} color={colors.expense} />
            </View>
            <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
              No pudimos cargar tus notificaciones
            </Text>
            <Text style={[styles.stateDescription, { color: colors.textMuted }]}>
              Revisá tu conexión e intentá nuevamente.
            </Text>
            <TouchableOpacity
              testID="notifications-retry-button"
              onPress={() => {
                setLoading(true);
                void load({ forceApply: true });
              }}
              activeOpacity={0.8}
              style={[styles.stateActionBtn, { backgroundColor: colors.brand }]}
            >
              <RefreshCw size={14} color="#FFFFFF" />
              <Text style={styles.stateActionBtnText}>Reintentar</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          renderSectionHeader={renderSectionHeader}
          stickySectionHeadersEnabled={false}
          scrollEnabled={!isSwiping}
          onScrollBeginDrag={() => {
            if (openSwipeId !== null) setOpenSwipeId(null);
          }}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setOpenSwipeId(null);
                setRefreshing(true);
                void load({ silent: true, forceApply: true });
              }}
              tintColor={colors.brand}
            />
          }
          ListFooterComponent={
            visibleItems.length > 0 ? (
              <Text style={[styles.swipeHint, { color: colors.textMuted }]}>
                Deslizá una notificación hacia la izquierda para eliminarla
              </Text>
            ) : null
          }
          ListEmptyComponent={
            filterMode === 'UNREAD' && items.length > 0 ? (
              <View style={styles.stateWrapper}>
                <View
                  style={[
                    styles.stateCard,
                    {
                      backgroundColor: colors.bgCard,
                      borderColor: colors.borderSubtle,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.stateIconBadge,
                      {
                        backgroundColor: isDark
                          ? 'rgba(52, 211, 153, 0.16)'
                          : '#ECFDF5',
                      },
                    ]}
                  >
                    <CheckCheck size={24} color={colors.income} />
                  </View>
                  <Text
                    style={[styles.stateTitle, { color: colors.textPrimary }]}
                  >
                    Estás al día
                  </Text>
                  <Text
                    style={[
                      styles.stateDescription,
                      { color: colors.textMuted },
                    ]}
                  >
                    No tenés notificaciones pendientes sin leer.
                  </Text>
                  <TouchableOpacity
                    testID="notifications-show-all-button"
                    onPress={() => setFilterMode('ALL')}
                    activeOpacity={0.8}
                    style={[
                      styles.stateSecondaryBtn,
                      { backgroundColor: colors.brandLight },
                    ]}
                  >
                    <Text
                      style={[
                        styles.stateSecondaryBtnText,
                        { color: colors.brand },
                      ]}
                    >
                      Ver todas ({items.length})
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.stateWrapper}>
                <View
                  style={[
                    styles.stateCard,
                    {
                      backgroundColor: colors.bgCard,
                      borderColor: colors.borderSubtle,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.stateIconBadge,
                      { backgroundColor: colors.brandLight },
                    ]}
                  >
                    <BellOff size={24} color={colors.brand} />
                  </View>
                  <Text
                    style={[styles.stateTitle, { color: colors.textPrimary }]}
                  >
                    Sin notificaciones
                  </Text>
                  <Text
                    style={[
                      styles.stateDescription,
                      { color: colors.textMuted },
                    ]}
                  >
                    Cuando haya invitaciones, gastos grupales o alertas de
                    presupuestos, las vas a ver acá.
                  </Text>
                </View>
              </View>
            )
          }
        />
      )}

      {/* Menú de acciones del encabezado */}
      <Modal
        visible={actionsMenuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setActionsMenuVisible(false)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActionsMenuVisible(false)}
          />
          <View
            testID="notifications-actions-sheet"
            style={[
              styles.sheetCard,
              {
                backgroundColor: colors.bgCard,
                borderColor: colors.borderSubtle,
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: colors.border },
              ]}
            />

            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
              Acciones
            </Text>

            <View style={styles.sheetOptions}>
              {unreadCount > 0 && (
                <TouchableOpacity
                  testID="action-mark-all-read"
                  onPress={() => void handleMarkAllRead()}
                  activeOpacity={0.75}
                  style={[
                    styles.sheetOptionRow,
                    {
                      backgroundColor: colors.bgInput,
                      borderColor: colors.borderSubtle,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.sheetOptionIcon,
                      { backgroundColor: colors.brandLight },
                    ]}
                  >
                    <CheckCheck size={17} color={colors.brand} />
                  </View>
                  <Text
                    style={[
                      styles.sheetOptionLabel,
                      { color: colors.textPrimary },
                    ]}
                  >
                    Marcar todas como leídas
                  </Text>
                  <View
                    style={[
                      styles.sheetCountPill,
                      { backgroundColor: colors.brandLight },
                    ]}
                  >
                    <Text
                      style={[
                        styles.sheetCountText,
                        { color: colors.brand },
                      ]}
                    >
                      {unreadCount}
                    </Text>
                  </View>
                </TouchableOpacity>
              )}

              {readCount > 0 && (
                <TouchableOpacity
                  testID="action-clear-read"
                  onPress={() => void handleClearRead()}
                  activeOpacity={0.75}
                  style={[
                    styles.sheetOptionRow,
                    {
                      backgroundColor: colors.bgInput,
                      borderColor: colors.borderSubtle,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.sheetOptionIcon,
                      {
                        backgroundColor: isDark
                          ? 'rgba(148, 163, 184, 0.14)'
                          : '#F1F5F9',
                      },
                    ]}
                  >
                    <Trash2 size={16} color={colors.textSecondary} />
                  </View>
                  <Text
                    style={[
                      styles.sheetOptionLabel,
                      { color: colors.textPrimary },
                    ]}
                  >
                    Eliminar leídas
                  </Text>
                  <Text
                    style={[
                      styles.sheetCountMuted,
                      { color: colors.textMuted },
                    ]}
                  >
                    {readCount}
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                testID="action-clear-all"
                onPress={() => void handleClearAll()}
                activeOpacity={0.75}
                style={[
                  styles.sheetOptionRow,
                  {
                    backgroundColor: isDark
                      ? 'rgba(251, 113, 133, 0.1)'
                      : '#FEF2F2',
                    borderColor: isDark
                      ? 'rgba(251, 113, 133, 0.22)'
                      : '#FEE2E2',
                  },
                ]}
              >
                <View
                  style={[
                    styles.sheetOptionIcon,
                    {
                      backgroundColor: isDark
                        ? 'rgba(251, 113, 133, 0.18)'
                        : '#FEE2E2',
                    },
                  ]}
                >
                  <Trash2 size={16} color={colors.expense} />
                </View>
                <Text
                  style={[styles.sheetOptionLabel, { color: colors.expense }]}
                >
                  Eliminar todas
                </Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              testID="action-sheet-cancel"
              onPress={() => setActionsMenuVisible(false)}
              activeOpacity={0.75}
              style={[
                styles.sheetCancelBtn,
                {
                  backgroundColor: colors.bgInput,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.sheetCancelText,
                  { color: colors.textSecondary },
                ]}
              >
                Cancelar
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 58,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: 'Outfit_700Bold',
    fontSize: 24,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  headerActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBar: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  filterPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterPillText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  quickReadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  quickReadText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 116,
    flexGrow: 1,
  },
  sectionHeader: {
    paddingHorizontal: 4,
    paddingBottom: 7,
  },
  sectionHeaderText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 8,
  },
  unreadBar: {
    width: 3.5,
  },
  cardInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 13,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 14,
    lineHeight: 19,
  },
  timeMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
    flexShrink: 0,
  },
  timeText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 11,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  cardMessage: {
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    lineHeight: 18,
    marginTop: 3,
  },
  inviteActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 11,
  },
  inviteBtnPrimary: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteBtnPrimaryText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    color: '#FFFFFF',
  },
  inviteBtnSecondary: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteBtnSecondaryText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  inviteStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 9,
  },
  inviteStatusText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  inviteDeclinedText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    marginTop: 8,
  },
  swipeHint: {
    fontFamily: 'Inter_400Regular',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 12,
  },
  skeletonContainer: {
    paddingHorizontal: 20,
    paddingTop: 8,
    gap: 10,
  },
  skeletonCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  stateWrapper: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 28,
  },
  stateCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
  },
  stateIconBadge: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  stateTitle: {
    fontFamily: 'Outfit_700Bold',
    fontSize: 16,
    marginBottom: 6,
    textAlign: 'center',
  },
  stateDescription: {
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  stateActionBtn: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 11,
  },
  stateActionBtnText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    color: '#FFFFFF',
  },
  stateSecondaryBtn: {
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
  },
  stateSecondaryBtnText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 34 : 24,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 99,
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetTitle: {
    fontFamily: 'Outfit_700Bold',
    fontSize: 17,
    marginBottom: 14,
  },
  sheetOptions: {
    gap: 8,
  },
  sheetOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  sheetOptionIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetOptionLabel: {
    flex: 1,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
  sheetCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  sheetCountText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 11,
  },
  sheetCountMuted: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    paddingRight: 4,
  },
  sheetCancelBtn: {
    marginTop: 12,
    borderRadius: 13,
    borderWidth: 1,
    paddingVertical: 13,
    alignItems: 'center',
  },
  sheetCancelText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
});
