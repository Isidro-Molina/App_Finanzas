import React, { useState } from 'react';
import {
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ArrowLeft, Camera, Check, Mail, Trash2, User } from 'lucide-react-native';
import apiClient from '../../api/client';
import { AvatarPickerSheet } from '../../components/AvatarPickerSheet';
import { Spinner } from '../../components/Spinner';
import { UserAvatar } from '../../components/UserAvatar';
import { useAuth } from '../../context/AuthContext';
import { useDialog } from '../../context/DialogContext';
import { useTheme } from '../../context/ThemeContext';

export const EditProfileScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user, setUserData, refreshProfile } = useAuth();
  const { colors, isDark } = useTheme();
  const { showAlert, toast } = useDialog();

  const [name, setName] = useState(user?.name ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(
    user?.avatarUrl ?? null,
  );
  const [avatarSheetVisible, setAvatarSheetVisible] = useState(false);
  const [loading, setLoading] = useState(false);

  const initialName = user?.name ?? '';
  const initialAvatar = user?.avatarUrl ?? null;
  const hasChanges =
    name.trim() !== initialName || avatarUrl !== initialAvatar;

  const handleSave = async () => {
    if (!name.trim() || name.trim().length < 2) {
      await showAlert({
        title: 'Nombre inválido',
        message: 'El nombre debe tener al menos 2 caracteres.',
      });
      return;
    }

    setLoading(true);
    try {
      const payload: { name: string; avatarUrl?: string | null } = {
        name: name.trim(),
      };
      if (avatarUrl !== initialAvatar) {
        payload.avatarUrl = avatarUrl;
      }

      const res = await apiClient.patch('/users/me', payload);
      if (res.data) {
        await setUserData(res.data);
      } else {
        await refreshProfile();
      }
      toast('Tu perfil fue actualizado');
      navigation.goBack();
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'Error al actualizar el perfil.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setLoading(false);
    }
  };

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0.2 : 0.04,
    shadowRadius: 16,
    elevation: 2,
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: 52,
          paddingBottom: 16,
          gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          disabled={loading}
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            backgroundColor: colors.bgCard,
            borderWidth: 1,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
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
          Editar Perfil
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
      >
        {/* Avatar */}
        <View style={{ alignItems: 'center', paddingVertical: 22 }}>
          <TouchableOpacity
            testID="edit-profile-avatar-button"
            activeOpacity={0.85}
            disabled={loading}
            onPress={() => setAvatarSheetVisible(true)}
            accessibilityLabel="Cambiar foto de perfil"
            style={{ position: 'relative', marginBottom: 12 }}
          >
            <UserAvatar
              testID="edit-profile-avatar"
              name={name || user?.name}
              avatarUrl={avatarUrl}
              size={88}
              backgroundColor={colors.brand}
              fontSize={34}
              fontFamily="Outfit_800ExtraBold"
            />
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
              testID="edit-profile-change-photo-button"
              activeOpacity={0.8}
              disabled={loading}
              onPress={() => setAvatarSheetVisible(true)}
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
                {avatarUrl ? 'Cambiar foto' : 'Agregar foto'}
              </Text>
            </TouchableOpacity>

            {avatarUrl && (
              <TouchableOpacity
                testID="edit-profile-remove-photo-button"
                activeOpacity={0.8}
                disabled={loading}
                onPress={() => setAvatarUrl(null)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 10,
                  backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEF2F2',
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

        {/* Name field */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              marginBottom: 10,
            }}
          >
            <User size={16} color={colors.brand} />
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}
            >
              Nombre
            </Text>
          </View>
          <TextInput
            testID="edit-profile-name-input"
            value={name}
            onChangeText={setName}
            editable={!loading}
            autoCapitalize="words"
            style={{
              fontFamily: 'Inter_500Medium',
              fontSize: 16,
              color: colors.textPrimary,
              borderBottomWidth: 1.5,
              borderBottomColor:
                name !== initialName ? colors.brand : colors.border,
              paddingVertical: 8,
            }}
          />
        </View>

        {/* Email (read-only) */}
        <View style={cardStyle}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              marginBottom: 10,
            }}
          >
            <Mail size={16} color={colors.textMuted} />
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}
            >
              Email
            </Text>
          </View>
          <Text
            style={{
              fontFamily: 'Inter_500Medium',
              fontSize: 16,
              color: colors.textMuted,
              paddingVertical: 8,
            }}
          >
            {user?.email}
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              color: colors.textMuted,
              marginTop: 4,
            }}
          >
            El email no se puede cambiar por el momento.
          </Text>
        </View>

        {/* Save button */}
        {hasChanges && (
          <TouchableOpacity
            testID="edit-profile-save-button"
            onPress={() => void handleSave()}
            disabled={loading}
            activeOpacity={0.8}
            style={{
              backgroundColor: colors.brand,
              borderRadius: 14,
              paddingVertical: 17,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 8,
              shadowColor: colors.brand,
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.4,
              shadowRadius: 16,
              elevation: 4,
            }}
          >
            {loading ? (
              <Spinner size={18} color="#fff" />
            ) : (
              <>
                <Check size={18} color="#fff" />
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 16,
                    color: '#fff',
                  }}
                >
                  Guardar Cambios
                </Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </ScrollView>

      <AvatarPickerSheet
        visible={avatarSheetVisible}
        hasAvatar={Boolean(avatarUrl)}
        busy={loading}
        onClose={() => setAvatarSheetVisible(false)}
        onSelectAvatar={(dataUri) => setAvatarUrl(dataUri)}
        onRemoveAvatar={() => setAvatarUrl(null)}
      />
    </View>
  );
};
