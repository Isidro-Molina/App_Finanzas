import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Camera, ImagePlus, Trash2, X } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useDialog } from '../context/DialogContext';

const MAX_AVATAR_BASE64_LENGTH = 150_000;

export interface AvatarPickerSheetProps {
  visible: boolean;
  hasAvatar: boolean;
  busy?: boolean;
  title?: string;
  onClose: () => void;
  onSelectAvatar: (dataUri: string) => void | Promise<void>;
  onRemoveAvatar: () => void | Promise<void>;
}

export const AvatarPickerSheet: React.FC<AvatarPickerSheetProps> = ({
  visible,
  hasAvatar,
  busy = false,
  title = 'Foto de perfil',
  onClose,
  onSelectAvatar,
  onRemoveAvatar,
}) => {
  const { colors, isDark } = useTheme();
  const { showAlert } = useDialog();

  const handlePickFromSource = async (source: 'camera' | 'library') => {
    if (busy) return;
    try {
      const permission =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (permission.status !== 'granted') {
        await showAlert({
          title: 'Permiso necesario',
          message:
            source === 'camera'
              ? 'Necesitamos acceso a la cámara para sacar tu foto de perfil.'
              : 'Necesitamos acceso a tu galería para elegir una foto de perfil.',
        });
        return;
      }

      const pickerOptions: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.2,
        exif: false,
        base64: true,
      };

      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync(pickerOptions)
          : await ImagePicker.launchImageLibraryAsync(pickerOptions);

      if (result.canceled || !result.assets?.[0]) {
        return;
      }

      const asset = result.assets[0];
      if (!asset.base64) {
        await showAlert({
          title: 'Error',
          message: 'No pudimos procesar la imagen seleccionada.',
        });
        return;
      }

      const dataUri = `data:image/jpeg;base64,${asset.base64}`;
      if (dataUri.length > MAX_AVATAR_BASE64_LENGTH) {
        await showAlert({
          title: 'Imagen muy pesada',
          message:
            'Elegí una imagen más liviana o recortala un poco más para usarla como foto de perfil.',
        });
        return;
      }

      onClose();
      await onSelectAvatar(dataUri);
    } catch (error) {
      console.error('Error al seleccionar foto de perfil:', error);
      await showAlert({
        title: 'No pudimos abrir la imagen',
        message:
          source === 'camera'
            ? 'La cámara no está disponible en este dispositivo.'
            : 'No se pudo cargar la imagen seleccionada.',
      });
    }
  };

  const handleRemove = async () => {
    if (busy) return;
    onClose();
    await onRemoveAvatar();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: 'rgba(15, 23, 42, 0.52)' },
          ]}
          onPress={() => {
            if (!busy) onClose();
          }}
        />
        <View
          style={{
            backgroundColor: colors.bgCard,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingHorizontal: 20,
            paddingTop: 18,
            paddingBottom: 34,
            borderTopWidth: isDark ? 1 : 0,
            borderColor: colors.border,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 14,
            }}
          >
            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontSize: 17,
                color: colors.textPrimary,
              }}
            >
              {title}
            </Text>
            <TouchableOpacity
              testID="avatar-sheet-close"
              onPress={onClose}
              disabled={busy}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{
                width: 32,
                height: 32,
                borderRadius: 10,
                backgroundColor: colors.bgInput,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: busy ? 0.5 : 1,
              }}
            >
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={{ gap: 10 }}>
            <TouchableOpacity
              testID="avatar-option-library"
              activeOpacity={0.8}
              disabled={busy}
              onPress={() => void handlePickFromSource('library')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 13,
                paddingHorizontal: 14,
                borderRadius: 14,
                backgroundColor: colors.bgInput,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  backgroundColor: colors.brandLight,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ImagePlus size={18} color={colors.brand} />
              </View>
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 14,
                  color: colors.textPrimary,
                }}
              >
                Elegir de la galería
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="avatar-option-camera"
              activeOpacity={0.8}
              disabled={busy}
              onPress={() => void handlePickFromSource('camera')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 13,
                paddingHorizontal: 14,
                borderRadius: 14,
                backgroundColor: colors.bgInput,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  backgroundColor: colors.brandLight,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Camera size={18} color={colors.brand} />
              </View>
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 14,
                  color: colors.textPrimary,
                }}
              >
                Tomar foto con cámara
              </Text>
            </TouchableOpacity>

            {hasAvatar && (
              <TouchableOpacity
                testID="avatar-option-remove"
                activeOpacity={0.8}
                disabled={busy}
                onPress={() => void handleRemove()}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingVertical: 13,
                  paddingHorizontal: 14,
                  borderRadius: 14,
                  backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#FEF2F2',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(239, 68, 68, 0.28)' : '#FECACA',
                }}
              >
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.2)' : '#FEE2E2',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Trash2 size={18} color="#EF4444" />
                </View>
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 14,
                    color: '#EF4444',
                  }}
                >
                  Quitar foto actual
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};
