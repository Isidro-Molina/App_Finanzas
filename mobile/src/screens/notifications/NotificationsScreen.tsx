import React, { useCallback, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, RefreshControl, Modal, Pressable } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Users, Receipt, BellOff, CheckCheck, Trash2, AlertTriangle, Trophy } from 'lucide-react-native';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { Spinner } from '../../components/Spinner';

interface AppNotification {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  type: 'GROUP_INVITE' | 'GROUP_EXPENSE' | 'MEMBER_SUGGESTION' | 'BUDGET_ALERT' | 'SYSTEM';
  relatedId: string | null;
  createdAt: string;
  /** Solo en GROUP_INVITE: estado actual de la invitación */
  inviteStatus?: 'PENDING' | 'ACCEPTED' | 'DECLINED';
}

interface Props {
  /** Avisa al navegador cuántas notificaciones sin leer hay (para el badge del tab) */
  onUnreadChange?: (count: number) => void;
}

const timeAgo = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'Ahora';
  if (min < 60) return `Hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `Hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `Hace ${d} d`;
  return new Date(iso).toLocaleDateString('es-AR');
};

export const NotificationsScreen = ({ onUnreadChange }: Props) => {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const { showAlert, showConfirm, toast } = useDialog();

  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [clearModalVisible, setClearModalVisible] = useState(false);
  const [clearing, setClearing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiClient.get<AppNotification[]>('/notifications');
      setItems(res.data);
      onUnreadChange?.(res.data.filter((n) => !n.isRead).length);
    } catch (e) {
      console.error('Error cargando notificaciones', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onUnreadChange]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const unreadCount = items.filter((n) => !n.isRead).length;

  const markAllRead = async () => {
    try {
      await apiClient.patch('/notifications/read-all');
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      onUnreadChange?.(0);
    } catch (e) {
      console.error('Error marcando como leídas', e);
    }
  };

  const deleteOne = async (id: string) => {
    const confirmed = await showConfirm({
      title: 'Eliminar notificación',
      message: '¿Querés eliminar esta notificación?',
      confirmText: 'Eliminar',
      destructive: true,
    });
    if (!confirmed) return;

    try {
      const target = items.find((n) => n.id === id);
      await apiClient.delete(`/notifications/${id}`);
      const updated = items.filter((n) => n.id !== id);
      setItems(updated);
      if (target && !target.isRead) {
        onUnreadChange?.(Math.max(0, unreadCount - 1));
      }
    } catch (e) {
      console.error('Error eliminando notificación', e);
      await showAlert({ title: 'Error', message: 'No se pudo eliminar la notificación.' });
    }
  };

  const clearAll = () => {
    setClearModalVisible(true);
  };

  const handleClearNotifications = async (onlyRead: boolean) => {
    setClearing(true);
    try {
      if (onlyRead) {
        await apiClient.delete('/notifications?onlyRead=true');
        setItems((prev) => prev.filter((n) => !n.isRead));
        toast('Notificaciones leídas eliminadas');
      } else {
        await apiClient.delete('/notifications');
        setItems([]);
        onUnreadChange?.(0);
        toast('Todas las notificaciones eliminadas');
      }
      setClearModalVisible(false);
    } catch (e) {
      console.error('Error vaciando notificaciones', e);
      await showAlert({ title: 'Error', message: 'No se pudieron eliminar las notificaciones.' });
    } finally {
      setClearing(false);
    }
  };

  const respondInvite = async (n: AppNotification, action: 'accept' | 'reject') => {
    if (!n.relatedId) return;
    setRespondingId(n.id);
    try {
      await apiClient.post(`/groups/${n.relatedId}/invitations/${action}`);
      await load();
      if (action === 'accept') {
        navigation.navigate('Grupos', {
          screen: 'GroupDetail',
          params: { groupId: n.relatedId },
        });
      }
    } catch (e: any) {
      const msg = e.response?.data?.message || 'No se pudo responder la invitación';
      await showAlert({ title: 'Error', message: Array.isArray(msg) ? msg[0] : msg });
      load();
    } finally {
      setRespondingId(null);
    }
  };

  const handlePress = async (n: AppNotification) => {
    if (!n.isRead) {
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
      onUnreadChange?.(Math.max(0, unreadCount - 1));
      apiClient.patch(`/notifications/${n.id}/read`).catch((e) => console.error(e));
    }
    if (n.type === 'BUDGET_ALERT') {
      navigation.navigate('Finanzas');
      return;
    }
    if (n.type === 'SYSTEM') {
      navigation.navigate('Perfil');
      return;
    }
    // Invitación pendiente o rechazada propia: no hay grupo al que entrar todavía (a menos que sea sugerencia de miembro)
    const isSuggestion = n.title.toLowerCase().includes('sugerencia');
    if (n.type === 'GROUP_INVITE' && n.inviteStatus === 'PENDING' && !isSuggestion) return;
    if (n.relatedId) {
      navigation.navigate('Grupos', {
        screen: 'GroupDetail',
        params: { groupId: n.relatedId, refreshTimestamp: Date.now() },
      });
    }
  };

  const renderItem = ({ item }: { item: AppNotification }) => {
    const isBudgetExceeded = item.type === 'BUDGET_ALERT' && item.title.toLowerCase().includes('superado');
    const Icon =
      item.type === 'GROUP_INVITE' || item.type === 'MEMBER_SUGGESTION'
        ? Users
        : item.type === 'BUDGET_ALERT'
          ? AlertTriangle
          : item.type === 'SYSTEM'
            ? Trophy
            : Receipt;
    const iconColor =
      item.type === 'BUDGET_ALERT'
        ? isBudgetExceeded
          ? '#EF4444'
          : '#F59E0B'
        : item.type === 'SYSTEM'
          ? '#F59E0B'
          : colors.brand;
    const isSuggestion = item.type === 'MEMBER_SUGGESTION' || item.title.toLowerCase().includes('sugerencia');
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => handlePress(item)}
        style={{
          flexDirection: 'row',
          gap: 12,
          padding: 14,
          marginBottom: 10,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: item.isRead ? colors.border : colors.brand,
          backgroundColor: item.isRead ? colors.bgCard : colors.brandLight,
        }}
      >
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.bgCard, alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={20} color={iconColor} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ flex: 1, fontFamily: 'Inter_700Bold', fontSize: 14, color: colors.textPrimary }}>{item.title}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {!item.isRead && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#EF4444' }} />}
              <TouchableOpacity onPress={() => deleteOne(item.id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Trash2 size={15} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          </View>
          <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textMuted, marginTop: 2, lineHeight: 18 }}>{item.message}</Text>
          <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 11, color: colors.textMuted, marginTop: 6 }}>{timeAgo(item.createdAt)}</Text>

          {item.type === 'GROUP_INVITE' && !isSuggestion && item.inviteStatus === 'PENDING' && (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              {respondingId === item.id ? (
                <Spinner size={18} color={colors.brand} />
              ) : (
                <>
                  <TouchableOpacity
                    onPress={() => respondInvite(item, 'accept')}
                    activeOpacity={0.8}
                    style={{ flex: 1, backgroundColor: colors.brand, borderRadius: 10, paddingVertical: 10, alignItems: 'center' }}
                  >
                    <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: '#fff' }}>Aceptar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => respondInvite(item, 'reject')}
                    activeOpacity={0.8}
                    style={{ flex: 1, borderWidth: 1.5, borderColor: colors.border, borderRadius: 10, paddingVertical: 10, alignItems: 'center' }}
                  >
                    <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.textMuted }}>Rechazar</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}
          {item.type === 'GROUP_INVITE' && !isSuggestion && item.inviteStatus === 'ACCEPTED' && (
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: '#059669', marginTop: 8 }}>Ya sos parte del grupo · Tocar para abrir</Text>
          )}
          {item.type === 'GROUP_INVITE' && !isSuggestion && item.inviteStatus === 'DECLINED' && (
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.textMuted, marginTop: 8 }}>Invitación rechazada o cancelada</Text>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 60, paddingHorizontal: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <Text style={{ fontFamily: 'Outfit_800ExtraBold', fontSize: 28, color: colors.textPrimary }}>Notificaciones</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {unreadCount > 0 && (
            <TouchableOpacity onPress={markAllRead} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <CheckCheck size={16} color={colors.brand} />
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.brand }}>Leídas</Text>
            </TouchableOpacity>
          )}
          {items.length > 0 && (
            <TouchableOpacity onPress={clearAll} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Trash2 size={15} color="#EF4444" />
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: '#EF4444' }}>Vaciar</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {loading ? (
        <View style={{ alignItems: 'center', marginTop: 40 }}>
          <Spinner size="large" color={colors.brand} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(n) => n.id}
          renderItem={renderItem}
          contentContainerStyle={{ paddingBottom: 24, flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              tintColor={colors.brand}
            />
          }
          ListEmptyComponent={
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingTop: 80 }}>
              <BellOff size={40} color={colors.textMuted} />
              <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 14, color: colors.textMuted }}>No tenés notificaciones</Text>
            </View>
          }
        />
      )}

      <Modal
        visible={clearModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !clearing && setClearModalVisible(false)}
      >
        <Pressable
          onPress={() => !clearing && setClearModalVisible(false)}
          style={{
            flex: 1,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: 24,
          }}
        >
          <Pressable
            onPress={() => {}}
            style={{
              width: '100%',
              maxWidth: 360,
              backgroundColor: colors.bgCard,
              borderRadius: 22,
              padding: 22,
              borderWidth: isDark ? 1 : 0,
              borderColor: colors.border,
              gap: 10,
            }}
          >
            <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 18, color: colors.textPrimary, textAlign: 'center' }}>
              Vaciar notificaciones
            </Text>
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.textSecondary, textAlign: 'center', marginBottom: 6 }}>
              ¿Qué querés eliminar?
            </Text>

            <TouchableOpacity
              disabled={clearing}
              onPress={() => handleClearNotifications(true)}
              style={{
                backgroundColor: colors.bgSubtle,
                borderRadius: 12,
                paddingVertical: 13,
                alignItems: 'center',
                opacity: clearing ? 0.6 : 1,
              }}
            >
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 14, color: colors.textPrimary }}>
                Solo las leídas
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={clearing}
              onPress={() => handleClearNotifications(false)}
              style={{
                backgroundColor: '#EF4444',
                borderRadius: 12,
                paddingVertical: 13,
                alignItems: 'center',
                opacity: clearing ? 0.6 : 1,
              }}
            >
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 14, color: '#FFFFFF' }}>
                Eliminar todas
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={clearing}
              onPress={() => setClearModalVisible(false)}
              style={{
                paddingVertical: 10,
                alignItems: 'center',
                opacity: clearing ? 0.6 : 1,
              }}
            >
              <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 14, color: colors.textMuted }}>
                Cancelar
              </Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};
