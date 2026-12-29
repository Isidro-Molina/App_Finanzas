import React, { useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  AlignLeft,
  ArrowLeft,
  Camera,
  Check,
  Trash2,
  Users,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { AvatarPickerSheet } from '../../components/AvatarPickerSheet';
import {
  DefaultSplitEditor,
  EditableDefaultSplitMember,
  GroupDefaultSplitConfig,
  buildDefaultSplitPayload,
} from '../../components/split/DefaultSplitEditor';
import { Spinner } from '../../components/Spinner';
import { useDialog } from '../../context/DialogContext';
import { useTheme } from '../../context/ThemeContext';
import {
  awaitGroupDetailRefresh,
  awaitGroupsListRefresh,
} from '../../utils/syncEvents';

interface EditGroupMemberParam {
  userId: string;
  user: {
    id: string;
    name: string;
    avatarUrl?: string | null;
  };
}

interface EditGroupParam {
  id: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  strictPayments?: boolean;
  defaultSplitConfig?: GroupDefaultSplitConfig | null;
  members: EditGroupMemberParam[];
}

function distributeEqually(
  list: EditableDefaultSplitMember[],
): EditableDefaultSplitMember[] {
  const includedIndices = list
    .map((m, idx) => (m.included ? idx : -1))
    .filter((idx) => idx >= 0);
  if (includedIndices.length === 0) return list;

  const base = Math.floor((100 / includedIndices.length) * 100) / 100;
  const remainder = +(100 - base * includedIndices.length).toFixed(2);
  return list.map((m, idx) => {
    if (!m.included) return { ...m, percentageText: '0' };
    const isFirstIncluded = idx === includedIndices[0];
    const val = isFirstIncluded ? +(base + remainder).toFixed(2) : base;
    return { ...m, percentageText: String(val) };
  });
}

function buildInitialSplitMembers(
  group: EditGroupParam,
): EditableDefaultSplitMember[] {
  const existingRule = group.defaultSplitConfig;
  const ruleByUser = new Map(
    (existingRule?.participants ?? []).map((p) => [p.userId, p]),
  );
  const memberCount = Math.max(1, group.members.length);
  const basePct = Math.floor((100 / memberCount) * 100) / 100;
  const remainder = +(100 - basePct * memberCount).toFixed(2);

  return group.members.map((m, idx) => {
    const saved = ruleByUser.get(m.userId);
    const fallbackPct = idx === 0 ? +(basePct + remainder).toFixed(2) : basePct;
    const pct =
      saved && typeof saved.percentage === 'number'
        ? saved.percentage
        : fallbackPct;
    return {
      userId: m.userId,
      name: m.user.name,
      avatarUrl: m.user.avatarUrl ?? null,
      included: saved ? Boolean(saved.included) : true,
      percentageText: String(pct),
    };
  });
}

export const EditGroupScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { showAlert, toast } = useDialog();

  const group: EditGroupParam | undefined = route.params?.group;
  const groupId: string = route.params?.groupId || group?.id || '';

  const [name, setName] = useState(group?.name ?? '');
  const [description, setDescription] = useState(group?.description ?? '');
  const [icon, setIcon] = useState<string | null>(group?.icon ?? null);
  const [strictPayments, setStrictPayments] = useState(
    Boolean(group?.strictPayments),
  );
  const [photoSheetVisible, setPhotoSheetVisible] = useState(false);

  const [defaultSplitEnabled, setDefaultSplitEnabled] = useState(() =>
    Boolean(
      group?.defaultSplitConfig?.mode === 'PERCENTAGE' &&
        Array.isArray(group.defaultSplitConfig.participants) &&
        group.defaultSplitConfig.participants.length > 0,
    ),
  );
  const [splitMembers, setSplitMembers] = useState<
    EditableDefaultSplitMember[]
  >(() => (group ? buildInitialSplitMembers(group) : []));
  const [saving, setSaving] = useState(false);

  const handleToggleSplitEnabled = (nextEnabled: boolean) => {
    setDefaultSplitEnabled(nextEnabled);
    if (nextEnabled) {
      setSplitMembers((prev) => {
        const sum = prev
          .filter((m) => m.included)
          .reduce((acc, m) => acc + (parseFloat(m.percentageText) || 0), 0);
        return Math.abs(sum - 100) <= 0.05 ? prev : distributeEqually(prev);
      });
    }
  };

  const handleSave = async () => {
    if (!name.trim() || name.trim().length < 2) {
      await showAlert({
        title: 'Nombre requerido',
        message: 'El nombre del grupo debe tener al menos 2 caracteres.',
      });
      return;
    }

    const splitValidation = buildDefaultSplitPayload(
      defaultSplitEnabled,
      splitMembers,
    );
    if (!splitValidation.valid) {
      await showAlert({
        title: 'División por porcentajes inválida',
        message:
          splitValidation.error || 'Revisá los porcentajes e integrantes.',
      });
      return;
    }

    setSaving(true);
    try {
      await apiClient.patch(`/groups/${groupId}`, {
        name: name.trim(),
        description: description.trim() || null,
        icon: icon || null,
        strictPayments,
        defaultSplitConfig: splitValidation.payload,
      });
      void awaitGroupDetailRefresh(groupId).catch(() => {});
      void awaitGroupsListRefresh().catch(() => {});
      toast('Grupo actualizado correctamente');
      navigation.goBack();
    } catch (e: any) {
      const msg = e.response?.data?.message || 'Error al actualizar el grupo.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setSaving(false);
    }
  };

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 20,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0.2 : 0.035,
    shadowRadius: 12,
    elevation: 2,
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: Math.max(insets.top + 10, 44),
          paddingBottom: 14,
          gap: 12,
        }}
      >
        <TouchableOpacity
          testID="edit-group-back-button"
          onPress={() => navigation.goBack()}
          disabled={saving}
          accessibilityLabel="Volver"
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            backgroundColor: colors.bgCard,
            borderWidth: 1,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: saving ? 0.5 : 1,
          }}
        >
          <ArrowLeft size={18} color={colors.textSecondary} />
        </TouchableOpacity>
        <Text
          style={{
            fontFamily: 'Outfit_700Bold',
            fontSize: 20,
            color: colors.textPrimary,
            flex: 1,
          }}
        >
          Editar grupo
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: 24,
        }}
      >
        {/* Foto del grupo — misma UX que Editar Perfil */}
        <View style={{ alignItems: 'center', paddingVertical: 18 }}>
          <TouchableOpacity
            testID="edit-group-avatar-button"
            activeOpacity={0.85}
            disabled={saving}
            onPress={() => setPhotoSheetVisible(true)}
            accessibilityLabel="Cambiar foto del grupo"
            style={{ position: 'relative', marginBottom: 12 }}
          >
            <View
              style={{
                width: 88,
                height: 88,
                borderRadius: 44,
                backgroundColor: colors.brandLight,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                borderWidth: 2,
                borderColor: colors.borderSubtle,
              }}
            >
              {icon ? (
                <Image
                  source={{ uri: icon }}
                  style={{ width: '100%', height: '100%' }}
                  resizeMode="cover"
                />
              ) : (
                <Users size={34} color={colors.brand} />
              )}
            </View>
            <View
              style={{
                position: 'absolute',
                right: -2,
                bottom: -2,
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: colors.bgCard,
                borderWidth: 2,
                borderColor: colors.bg,
                alignItems: 'center',
                justifyContent: 'center',
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.14,
                shadowRadius: 4,
                elevation: 3,
              }}
            >
              <Camera size={14} color={colors.brand} />
            </View>
          </TouchableOpacity>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TouchableOpacity
              testID="edit-group-change-photo-button"
              activeOpacity={0.8}
              disabled={saving}
              onPress={() => setPhotoSheetVisible(true)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 7,
                borderRadius: 10,
                backgroundColor: colors.brandLight,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: colors.brand,
                }}
              >
                {icon ? 'Cambiar foto' : 'Agregar foto'}
              </Text>
            </TouchableOpacity>

            {icon && (
              <TouchableOpacity
                testID="edit-group-remove-photo-button"
                activeOpacity={0.8}
                disabled={saving}
                onPress={() => setIcon(null)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 10,
                  backgroundColor: isDark
                    ? 'rgba(239, 68, 68, 0.16)'
                    : '#FEF2F2',
                }}
              >
                <Trash2 size={12} color="#EF4444" />
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 12,
                    color: '#EF4444',
                  }}
                >
                  Quitar
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Nombre */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <Users size={15} color={colors.brand} />
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}
            >
              Nombre del grupo
            </Text>
          </View>
          <TextInput
            testID="edit-group-name-input"
            value={name}
            onChangeText={setName}
            editable={!saving}
            maxLength={60}
            style={{
              fontFamily: 'Inter_500Medium',
              fontSize: 16,
              color: colors.textPrimary,
              borderBottomWidth: 1.5,
              borderBottomColor: colors.border,
              paddingVertical: 8,
            }}
          />
        </View>

        {/* Descripción */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <AlignLeft size={15} color={colors.brand} />
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}
            >
              Descripción (opcional)
            </Text>
          </View>
          <TextInput
            testID="edit-group-desc-input"
            value={description}
            onChangeText={setDescription}
            editable={!saving}
            multiline
            numberOfLines={3}
            maxLength={300}
            style={{
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 12,
              paddingHorizontal: 14,
              paddingVertical: 10,
              fontSize: 14,
              fontFamily: 'Inter_400Regular',
              color: colors.textPrimary,
              backgroundColor: colors.bgInput,
              minHeight: 74,
              textAlignVertical: 'top',
            }}
          />
        </View>

        {/* Modo estricto */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 14,
                  color: colors.textPrimary,
                  marginBottom: 3,
                }}
              >
                Solo quien pagó confirma cobros
              </Text>
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 12,
                  lineHeight: 17,
                  color: colors.textMuted,
                }}
              >
                Los participantes no podrán marcarse como pagados por su cuenta.
              </Text>
            </View>
            <TouchableOpacity
              testID="edit-group-strict-toggle"
              activeOpacity={0.8}
              disabled={saving}
              onPress={() => setStrictPayments((prev) => !prev)}
              style={{
                width: 46,
                height: 26,
                borderRadius: 13,
                backgroundColor: strictPayments
                  ? colors.brand
                  : isDark
                    ? '#475569'
                    : '#CBD5E1',
                justifyContent: 'center',
              }}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  backgroundColor: '#FFFFFF',
                  position: 'absolute',
                  left: strictPayments ? 23 : 3,
                }}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* División por porcentajes */}
        {splitMembers.length > 0 && (
          <View style={cardStyle}>
            <DefaultSplitEditor
              enabled={defaultSplitEnabled}
              members={splitMembers}
              onToggleEnabled={handleToggleSplitEnabled}
              onToggleMember={(uid) => {
                setSplitMembers((prev) => {
                  const toggled = prev.map((m) =>
                    m.userId === uid ? { ...m, included: !m.included } : m,
                  );
                  return distributeEqually(toggled);
                });
              }}
              onChangePercentage={(uid, val) => {
                setSplitMembers((prev) =>
                  prev.map((m) =>
                    m.userId === uid ? { ...m, percentageText: val } : m,
                  ),
                );
              }}
              onDistributeEqually={() => {
                setSplitMembers((prev) => distributeEqually(prev));
              }}
            />
          </View>
        )}
      </ScrollView>

      {/* Footer fijo Guardar cambios */}
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom + 14, 22),
          backgroundColor: colors.bg,
          borderTopWidth: 1,
          borderTopColor: colors.borderSubtle,
        }}
      >
        <TouchableOpacity
          testID="edit-group-save-button"
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.85}
          style={{
            backgroundColor: colors.brand,
            borderRadius: 14,
            height: 52,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            shadowColor: colors.brand,
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: isDark ? 0.35 : 0.25,
            shadowRadius: 14,
            elevation: 4,
            opacity: saving ? 0.7 : 1,
          }}
        >
          {saving ? (
            <Spinner size={18} color="#FFFFFF" />
          ) : (
            <>
              <Check size={18} color="#FFFFFF" />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 15,
                  color: '#FFFFFF',
                }}
              >
                Guardar cambios
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      <AvatarPickerSheet
        visible={photoSheetVisible}
        hasAvatar={Boolean(icon)}
        busy={saving}
        title="Foto del grupo"
        onClose={() => setPhotoSheetVisible(false)}
        onSelectAvatar={(dataUri) => {
          setIcon(dataUri);
        }}
        onRemoveAvatar={() => {
          setIcon(null);
        }}
      />
    </KeyboardAvoidingView>
  );
};
