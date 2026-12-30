import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  RefreshControl,
  Pressable,
  AppState,
  AppStateStatus,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import { Users, Plus, X, Lock, ChevronRight } from 'lucide-react-native';
import { Spinner } from '../../components/Spinner';
import { UserAvatar } from '../../components/UserAvatar';
import { extractPlanLimitFeature } from '../../utils/billingErrors';
import { registerGroupsListRefresh } from '../../utils/syncEvents';

interface Group {
  id: string;
  name: string;
  isSettled: boolean;
  createdAt: string;
  members: Array<{
    user: {
      id: string;
      name: string;
      avatarUrl?: string | null;
    };
  }>;
}

const AVATAR_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];

const AvatarStack = ({
  members,
  borderColor,
}: {
  members: Array<{ user: { id: string; name: string; avatarUrl?: string | null } }>;
  borderColor: string;
}) => {
  const visible = members.slice(0, 4);
  const extra = members.length - 4;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {visible.map((m, i) => (
        <UserAvatar
          key={m.user.id || i}
          name={m.user.name}
          avatarUrl={m.user.avatarUrl}
          size={22}
          backgroundColor={AVATAR_COLORS[i % AVATAR_COLORS.length]}
          borderWidth={1.5}
          borderColor={borderColor}
          fontSize={8}
          fontFamily="Inter_700Bold"
          style={{ marginLeft: i > 0 ? -6 : 0 }}
        />
      ))}
      {extra > 0 && (
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            backgroundColor: '#CBD5E1',
            borderWidth: 1.5,
            borderColor,
            marginLeft: -6,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            style={{
              fontFamily: 'Inter_600SemiBold',
              fontSize: 8,
              color: '#475569',
            }}
          >
            +{extra}
          </Text>
        </View>
      )}
    </View>
  );
};

export const GroupsScreen = () => {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const { showAlert } = useDialog();
  const { isPro, limits, openPaywall, refreshStatus } = useSubscription();
  const insets = useSafeInsetsSafe();

  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const activeFetchIdRef = useRef(0);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  const fetchGroups = useCallback(async () => {
    const fetchId = ++activeFetchIdRef.current;
    try {
      const res = await apiClient.get('/groups');
      if (fetchId !== activeFetchIdRef.current) return;
      setGroups(res.data);
    } catch (e) {
      if (fetchId !== activeFetchIdRef.current) return;
      console.error('Error al cargar grupos:', e);
    } finally {
      if (fetchId === activeFetchIdRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    return registerGroupsListRefresh(fetchGroups);
  }, [fetchGroups]);

  useFocusEffect(
    useCallback(() => {
      fetchGroups();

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
            fetchGroups();
          }
        },
      );

      return () => {
        subscription.remove();
      };
    }, [fetchGroups]),
  );

  const activeGroupsCount = groups.filter((g) => !g.isSettled).length;
  const atGroupLimit =
    !isPro &&
    limits.groupsMax !== null &&
    activeGroupsCount >= limits.groupsMax;

  const handleOpenCreateModal = () => {
    if (atGroupLimit) {
      openPaywall('groups');
      return;
    }
    setIsCreateModalOpen(true);
  };

  const handleCreateGroup = async () => {
    if (creatingRef.current) return;
    if (!newGroupName.trim()) {
      await showAlert({
        title: 'Nombre requerido',
        message: 'Por favor ingresá un nombre para el grupo.',
      });
      return;
    }

    creatingRef.current = true;
    setCreating(true);
    try {
      const res = await apiClient.post('/groups', {
        name: newGroupName.trim(),
      });
      setNewGroupName('');
      setIsCreateModalOpen(false);
      fetchGroups();
      void refreshStatus();
      navigation.navigate('GroupDetail', { groupId: res.data.id });
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        setIsCreateModalOpen(false);
        openPaywall(limitFeature);
        return;
      }
      const msg = e.response?.data?.message || 'Error al crear el grupo';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  if (loading && !refreshing) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <Spinner size="large" color={colors.brand} />
      </View>
    );
  }

  const cardShadow = {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0.2 : 0.035,
    shadowRadius: 12,
    elevation: 2,
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 108 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchGroups();
            }}
            tintColor={colors.brand}
          />
        }
      >
        {/* Header */}
        <View
          style={{
            paddingHorizontal: 20,
            paddingTop: Math.max(insets.top + 14, 52),
            paddingBottom: 14,
          }}
        >
          <Text
            style={{
              fontFamily: 'Outfit_700Bold',
              fontSize: 22,
              color: colors.textPrimary,
            }}
          >
            Grupos
          </Text>
        </View>

        {/* Primary Action Button */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 18 }}>
          <TouchableOpacity
            testID="new-group-button"
            onPress={handleOpenCreateModal}
            activeOpacity={0.85}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              paddingVertical: 14,
              borderRadius: 14,
              backgroundColor: colors.brand,
              shadowColor: colors.brand,
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.3,
              shadowRadius: 12,
              elevation: 4,
            }}
          >
            {atGroupLimit ? (
              <Lock size={16} color="#fff" />
            ) : (
              <Plus size={18} color="#fff" />
            )}
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 15,
                color: '#fff',
              }}
            >
              Nuevo grupo
            </Text>
          </TouchableOpacity>
        </View>

        {/* Group cards */}
        <View style={{ paddingHorizontal: 20, gap: 10 }}>
          {groups.length === 0 ? (
            <View
              style={{
                backgroundColor: colors.bgCard,
                borderRadius: 20,
                padding: 32,
                alignItems: 'center',
                ...cardShadow,
              }}
            >
              <View
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 16,
                  backgroundColor: colors.brandLight,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 14,
                }}
              >
                <Users size={26} color={colors.brand} />
              </View>
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 16,
                  color: colors.textPrimary,
                  marginBottom: 6,
                }}
              >
                Aún no tenés grupos
              </Text>
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 13,
                  color: colors.textMuted,
                  textAlign: 'center',
                  lineHeight: 19,
                }}
              >
                Tocá "Nuevo grupo" para armar un grupo con amigos y empezar a
                dividir gastos.
              </Text>
            </View>
          ) : (
            groups.map((g) => (
              <TouchableOpacity
                key={g.id}
                onPress={() =>
                  navigation.navigate('GroupDetail', { groupId: g.id })
                }
                activeOpacity={0.8}
                style={{
                  backgroundColor: colors.bgCard,
                  borderRadius: 18,
                  padding: 16,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 14,
                  ...cardShadow,
                }}
              >
                {/* Icon */}
                <View
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 14,
                    backgroundColor: colors.brandLight,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Users size={21} color={colors.brand} />
                </View>

                {/* Info */}
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: 'Outfit_700Bold',
                      fontSize: 15,
                      color: colors.textPrimary,
                      marginBottom: 5,
                    }}
                    numberOfLines={1}
                  >
                    {g.name}
                  </Text>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <AvatarStack
                      members={g.members}
                      borderColor={colors.bgCard}
                    />
                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 12,
                        color: colors.textMuted,
                      }}
                    >
                      {g.members.length}{' '}
                      {g.members.length === 1 ? 'miembro' : 'miembros'}
                    </Text>
                  </View>
                </View>

                {/* Settled badge */}
                {g.isSettled && (
                  <View
                    style={{
                      backgroundColor: isDark
                        ? 'rgba(52, 211, 153, 0.16)'
                        : '#ECFDF5',
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 8,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 11,
                        color: colors.income,
                      }}
                    >
                      Saldado
                    </Text>
                  </View>
                )}

                <ChevronRight size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ))
          )}
        </View>
      </ScrollView>

      {/* Create Group Modal */}
      <Modal
        visible={isCreateModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!creatingRef.current) setIsCreateModalOpen(false);
        }}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: 'rgba(0,0,0,0.5)' },
            ]}
            onPress={() => {
              if (!creatingRef.current) setIsCreateModalOpen(false);
            }}
          />
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 24,
              padding: 24,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 10 },
              shadowOpacity: 0.15,
              shadowRadius: 20,
              elevation: 10,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 18,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 19,
                  color: colors.textPrimary,
                }}
              >
                Nuevo grupo
              </Text>
              <TouchableOpacity
                onPress={() => {
                  if (!creatingRef.current) setIsCreateModalOpen(false);
                }}
                disabled={creating}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  backgroundColor: colors.bgInput,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
                marginBottom: 8,
              }}
            >
              Nombre del grupo
            </Text>

            <TextInput
              testID="create-group-name-input"
              value={newGroupName}
              onChangeText={setNewGroupName}
              autoFocus
              returnKeyType="done"
              editable={!creating}
              onSubmitEditing={() => {
                if (!creatingRef.current) void handleCreateGroup();
              }}
              style={{
                borderWidth: 1.5,
                borderColor: colors.border,
                borderRadius: 14,
                paddingHorizontal: 16,
                paddingVertical: 13,
                fontSize: 15,
                fontFamily: 'Inter_500Medium',
                color: colors.textPrimary,
                marginBottom: 22,
                backgroundColor: colors.bgInput,
              }}
            />

            <View style={{ flexDirection: 'row', gap: 12 }}>
              <TouchableOpacity
                onPress={() => {
                  if (!creatingRef.current) setIsCreateModalOpen(false);
                }}
                disabled={creating}
                style={{
                  flex: 1,
                  paddingVertical: 14,
                  backgroundColor: colors.bgInput,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    color: colors.textSecondary,
                  }}
                >
                  Cancelar
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="confirm-create-group-button"
                onPress={handleCreateGroup}
                disabled={creating}
                style={{
                  flex: 1,
                  paddingVertical: 14,
                  backgroundColor: colors.brand,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                {creating ? (
                  <Spinner size={18} color="#fff" />
                ) : (
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      color: '#fff',
                    }}
                  >
                    Crear
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};
