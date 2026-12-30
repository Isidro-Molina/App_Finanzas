import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Linking,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import * as StoreReview from 'expo-store-review';
import { Star, MessageSquare, X, Send } from 'lucide-react-native';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { Spinner } from '../Spinner';
import { getAppStoreId } from '../../utils/legalLinks';

interface RateAppModalProps {
  visible: boolean;
  onClose: () => void;
}

export const RateAppModal: React.FC<RateAppModalProps> = ({ visible, onClose }) => {
  const { colors, isDark } = useTheme();
  const { toast, showAlert } = useDialog();

  const [step, setStep] = useState<'gate' | 'feedback'>('gate');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setStep('gate');
      setMessage('');
      setSubmitting(false);
    }
  }, [visible]);

  const handlePositiveReview = async () => {
    onClose();
    // Esperar el cierre del Modal en iOS antes de abrir el diálogo nativo de StoreKit
    await new Promise<void>((resolve) => setTimeout(resolve, 300));
    try {
      const canReview = await StoreReview.hasAction();
      if (canReview) {
        await StoreReview.requestReview();
        return;
      }
    } catch {
      // Fallback a enlace directo de App Store si está configurado
    }

    const appStoreId = getAppStoreId();
    if (appStoreId) {
      const url = `itms-apps://apps.apple.com/app/id${appStoreId}?action=write-review`;
      await Linking.openURL(url).catch(() => {});
      return;
    }

    toast('Gracias por usar Finova');
  };

  const handleSubmitFeedback = async () => {
    const trimmed = message.trim();
    if (trimmed.length < 3) {
      await showAlert({
        title: 'Contanos un poco más',
        message: 'Escribí al menos 3 caracteres para que podamos entender tu sugerencia.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.post('/users/me/feedback', {
        message: trimmed,
        platform: Platform.OS,
      });
      onClose();
      toast('Gracias por tu sugerencia. La revisaremos pronto.');
    } catch (e: any) {
      const msg = e.response?.data?.message || 'No pudimos enviar tu sugerencia. Intentá de nuevo.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!submitting) onClose();
      }}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable
          onPress={() => {
            if (!submitting) onClose();
          }}
          style={{
            flex: 1,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            justifyContent: 'center',
            paddingHorizontal: 24,
          }}
        >
          <Pressable
            onPress={() => {}}
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 24,
              padding: 24,
              borderWidth: isDark ? 1 : 0,
              borderColor: colors.border,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 14,
              }}
            >
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 12,
                  backgroundColor: colors.brandLight,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {step === 'gate' ? (
                  <Star size={20} color={colors.brand} />
                ) : (
                  <MessageSquare size={20} color={colors.brand} />
                )}
              </View>
              <TouchableOpacity
                testID="rate-modal-close"
                onPress={onClose}
                disabled={submitting}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  backgroundColor: colors.bgInput,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: submitting ? 0.5 : 1,
                }}
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {step === 'gate' ? (
              <>
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 19,
                    color: colors.textPrimary,
                    marginBottom: 6,
                  }}
                >
                  Tu opinión sobre Finova
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 14,
                    lineHeight: 20,
                    color: colors.textSecondary,
                    marginBottom: 20,
                  }}
                >
                  ¿Te está sirviendo la app o necesitás ayuda?
                </Text>

                <View style={{ gap: 10 }}>
                  <TouchableOpacity
                    testID="rate-modal-positive"
                    onPress={handlePositiveReview}
                    activeOpacity={0.85}
                    style={{
                      backgroundColor: colors.brand,
                      borderRadius: 14,
                      paddingVertical: 14,
                      alignItems: 'center',
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 14,
                        color: '#FFFFFF',
                      }}
                    >
                      Me sirve, calificar
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    testID="rate-modal-feedback"
                    onPress={() => setStep('feedback')}
                    activeOpacity={0.85}
                    style={{
                      backgroundColor: colors.bgInput,
                      borderRadius: 14,
                      paddingVertical: 14,
                      alignItems: 'center',
                      borderWidth: 1,
                      borderColor: colors.border,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 14,
                        color: colors.textPrimary,
                      }}
                    >
                      Enviar sugerencia
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 19,
                    color: colors.textPrimary,
                    marginBottom: 6,
                  }}
                >
                  ¿Qué podemos mejorar?
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 13,
                    lineHeight: 19,
                    color: colors.textSecondary,
                    marginBottom: 14,
                  }}
                >
                  Contanos tu idea, problema o sugerencia. Leemos todos los mensajes.
                </Text>

                <TextInput
                  testID="rate-modal-input"
                  value={message}
                  onChangeText={setMessage}
                  multiline
                  maxLength={1000}
                  textAlignVertical="top"
                  editable={!submitting}
                  style={{
                    minHeight: 110,
                    backgroundColor: colors.bgInput,
                    borderWidth: 1.5,
                    borderColor: colors.border,
                    borderRadius: 14,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    fontFamily: 'Inter_400Regular',
                    fontSize: 14,
                    color: colors.textPrimary,
                    marginBottom: 16,
                  }}
                />

                <TouchableOpacity
                  testID="rate-modal-submit"
                  onPress={handleSubmitFeedback}
                  disabled={submitting}
                  activeOpacity={0.85}
                  style={{
                    backgroundColor: colors.brand,
                    borderRadius: 14,
                    paddingVertical: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    opacity: submitting ? 0.7 : 1,
                  }}
                >
                  {submitting ? (
                    <Spinner size={18} color="#FFFFFF" />
                  ) : (
                    <>
                      <Send size={16} color="#FFFFFF" />
                      <Text
                        style={{
                          fontFamily: 'Inter_600SemiBold',
                          fontSize: 14,
                          color: '#FFFFFF',
                        }}
                      >
                        Enviar sugerencia
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
};
