import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import {
  useAudioRecorder,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import { Mic, Square, X, Send, Volume2 } from 'lucide-react-native';
import apiClient from '../api/client';
import { Spinner } from './Spinner';
import { useTheme } from '../context/ThemeContext';
import { captureEvent } from '../utils/analytics';
import { extractPlanLimitFeature } from '../utils/billingErrors';

export interface VoiceParsedDraft {
  transcript: string;
  description: string;
  amount: string;
  currency: string;
  type: 'EXPENSE' | 'INCOME';
  date: string;
  suggestedCategoryId: string | null;
  suggestedCategoryName: string;
  provider: string;
  isFallback: boolean;
}

interface VoiceExpenseModalProps {
  visible: boolean;
  onClose: () => void;
  onParsed: (draft: VoiceParsedDraft) => void;
  remainingFreeUses?: number | null;
  onQuotaExceeded?: () => void;
}

const VoiceRecorderContent: React.FC<{
  onClose: () => void;
  onParsed: (draft: VoiceParsedDraft) => void;
  remainingFreeUses?: number | null;
  onQuotaExceeded?: () => void;
  busyRef: React.MutableRefObject<boolean>;
}> = ({
  onClose,
  onParsed,
  remainingFreeUses = null,
  onQuotaExceeded,
  busyRef,
}) => {
  const { colors, isDark } = useTheme();
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualText, setManualText] = useState('');
  const [showTextMode, setShowTextMode] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isRecordingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    busyRef.current = isRecording || processing;
  }, [busyRef, isRecording, processing]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      busyRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      // Nunca leer propiedades del objeto nativo audioRecorder al desmontar:
      // useAudioRecorder puede haber liberado ya el shared object nativo en Swift.
      if (isRecordingRef.current) {
        isRecordingRef.current = false;
        try {
          void audioRecorder.stop().catch(() => {});
        } catch {
          // Shared object ya liberado por expo-audio
        }
      }
    };
  }, [audioRecorder]);

  const stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleStartRecording = async () => {
    if (processing) return;
    setErrorMsg(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg(
          'Necesitamos acceso al micrófono para registrar gastos por voz. Podés habilitarlo en Ajustes o escribir la frase abajo.',
        );
        setShowTextMode(true);
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      isRecordingRef.current = true;
      setIsRecording(true);
      setSeconds(0);

      stopTimer();
      timerRef.current = setInterval(() => {
        setSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      setErrorMsg(
        'No se pudo iniciar la grabación de micrófono en este dispositivo. Podés dictar o escribir la frase manualmente.',
      );
      setShowTextMode(true);
    }
  };

  const handleStopAndParse = async () => {
    if (!isRecording || processing) return;
    stopTimer();
    isRecordingRef.current = false;
    setIsRecording(false);
    setProcessing(true);
    setErrorMsg(null);

    try {
      await audioRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      const uri = audioRecorder.uri;
      if (!uri) {
        setErrorMsg('No se obtuvo un archivo de audio válido. Intentá de nuevo.');
        setProcessing(false);
        return;
      }

      const form = new FormData();
      const fileName = uri.split('/').pop() || 'voice-expense.m4a';
      const mimeType = fileName.endsWith('.wav')
        ? 'audio/wav'
        : fileName.endsWith('.webm')
          ? 'audio/webm'
          : 'audio/m4a';
      form.append('file', {
        uri,
        name: fileName,
        type: mimeType,
      } as any);

      const res = await apiClient.post<VoiceParsedDraft>(
        '/transactions/parse-voice',
        form,
        {
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: 30000,
        },
      );
      if (!mountedRef.current) return;
      captureEvent('voice_expense_parsed', {
        provider: res.data.provider,
        isFallback: res.data.isFallback,
      });
      onParsed(res.data);
      onClose();
    } catch (e: any) {
      if (!mountedRef.current) return;
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        onClose();
        onQuotaExceeded?.();
        return;
      }
      const msg =
        e?.response?.data?.message ||
        'No pudimos interpretar el audio. Intentá hablar más cerca o escribir la frase.';
      setErrorMsg(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      if (mountedRef.current) {
        setProcessing(false);
      }
    }
  };

  const handleParseText = async () => {
    const clean = manualText.trim();
    if (!clean || processing) return;
    setProcessing(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.post<VoiceParsedDraft>(
        '/transactions/parse-voice',
        { transcript: clean },
      );
      if (!mountedRef.current) return;
      captureEvent('voice_expense_parsed', {
        provider: res.data.provider,
        isFallback: res.data.isFallback,
      });
      onParsed(res.data);
      onClose();
    } catch (e: any) {
      if (!mountedRef.current) return;
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        onClose();
        onQuotaExceeded?.();
        return;
      }
      const msg =
        e?.response?.data?.message ||
        'No pudimos interpretar la frase. Probá incluir monto y concepto.';
      setErrorMsg(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      if (mountedRef.current) {
        setProcessing(false);
      }
    }
  };

  const formatTimer = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60)
      .toString()
      .padStart(2, '0');
    const secs = (totalSec % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, justifyContent: 'flex-end' }}
    >
      <Pressable
        onPress={processing || isRecording ? undefined : onClose}
        style={{
          flex: 1,
          backgroundColor: 'rgba(15, 23, 42, 0.55)',
          justifyContent: 'flex-end',
        }}
      >
        <Pressable
          onPress={() => {}}
          style={{
            backgroundColor: colors.bgCard,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            padding: 22,
            paddingBottom: Platform.OS === 'ios' ? 36 : 24,
            borderTopWidth: isDark ? 1 : 0,
            borderColor: colors.border,
            gap: 16,
          }}
        >
          {/* Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 11,
                  backgroundColor: colors.brandLight,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Volume2 size={18} color={colors.brand} />
              </View>
              <View>
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 18,
                    color: colors.textPrimary,
                  }}
                >
                  Anotar gasto por voz
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 12,
                    color: colors.textMuted,
                  }}
                >
                  {remainingFreeUses !== null
                    ? `Plan Gratis: ${remainingFreeUses} de 3 usos disponibles este mes`
                    : 'Decí el monto y en qué gastaste'}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              disabled={processing || isRecording}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{
                width: 32,
                height: 32,
                borderRadius: 10,
                backgroundColor: colors.bgInput,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: processing || isRecording ? 0.4 : 1,
              }}
            >
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {!!errorMsg && (
            <View
              style={{
                backgroundColor: isDark ? '#450A0A' : '#FFF1F2',
                borderWidth: 1,
                borderColor: isDark ? '#991B1B' : '#FECDD3',
                borderRadius: 12,
                padding: 12,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 12,
                  color: isDark ? '#FECACA' : '#BE123C',
                  textAlign: 'center',
                }}
              >
                {errorMsg}
              </Text>
            </View>
          )}

          {/* Botón central de grabación */}
          <View style={{ alignItems: 'center', paddingVertical: 10, gap: 12 }}>
            <TouchableOpacity
              testID="voice-record-toggle-button"
              onPress={isRecording ? handleStopAndParse : handleStartRecording}
              disabled={processing}
              activeOpacity={0.85}
              style={{
                width: 82,
                height: 82,
                borderRadius: 41,
                backgroundColor: isRecording ? colors.expense : colors.brand,
                alignItems: 'center',
                justifyContent: 'center',
                shadowColor: isRecording ? colors.expense : colors.brand,
                shadowOffset: { width: 0, height: 8 },
                shadowOpacity: 0.35,
                shadowRadius: 18,
                elevation: 6,
              }}
            >
              {processing ? (
                <Spinner size={24} color="#FFFFFF" />
              ) : isRecording ? (
                <Square size={26} color="#FFFFFF" fill="#FFFFFF" />
              ) : (
                <Mic size={30} color="#FFFFFF" />
              )}
            </TouchableOpacity>

            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontSize: 15,
                color: isRecording ? colors.expense : colors.textPrimary,
                fontVariant: ['tabular-nums'],
              }}
            >
              {processing
                ? 'Interpretando tu gasto...'
                : isRecording
                  ? `Grabando ${formatTimer(seconds)} — Tocá para finalizar`
                  : 'Tocá para empezar a hablar'}
            </Text>

            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 12,
                color: colors.textMuted,
                textAlign: 'center',
                paddingHorizontal: 14,
              }}
            >
              Ejemplo: "Gasté 18.500 pesos en supermercado ayer" o "Pagué 20 dólares en Uber"
            </Text>
          </View>

          {/* Alternativa rápida de dictado / texto */}
          {!showTextMode ? (
            <TouchableOpacity
              testID="voice-open-text-fallback"
              onPress={() => setShowTextMode(true)}
              disabled={processing || isRecording}
              style={{ alignSelf: 'center', paddingVertical: 4 }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: colors.brand,
                }}
              >
                O escribir / dictar con teclado
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={{ gap: 8 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  backgroundColor: colors.bgInput,
                  borderWidth: 1.5,
                  borderColor: colors.border,
                  borderRadius: 14,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                }}
              >
                <TextInput
                  testID="voice-text-input"
                  value={manualText}
                  onChangeText={setManualText}
                  editable={!processing}
                  returnKeyType="send"
                  onSubmitEditing={handleParseText}
                  style={{
                    flex: 1,
                    fontFamily: 'Inter_400Regular',
                    fontSize: 14,
                    color: colors.textPrimary,
                    paddingVertical: 8,
                  }}
                />
                <TouchableOpacity
                  testID="voice-text-submit"
                  onPress={handleParseText}
                  disabled={processing || !manualText.trim()}
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: colors.brand,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: processing || !manualText.trim() ? 0.45 : 1,
                  }}
                >
                  <Send size={16} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            </View>
          )}
        </Pressable>
      </Pressable>
    </KeyboardAvoidingView>
  );
};

export const VoiceExpenseModal: React.FC<VoiceExpenseModalProps> = ({
  visible,
  onClose,
  onParsed,
  remainingFreeUses = null,
  onQuotaExceeded,
}) => {
  const busyRef = useRef(false);
  if (!visible) return null;
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!busyRef.current) onClose();
      }}
    >
      <VoiceRecorderContent
        onClose={onClose}
        onParsed={onParsed}
        remainingFreeUses={remainingFreeUses}
        onQuotaExceeded={onQuotaExceeded}
        busyRef={busyRef}
      />
    </Modal>
  );
};
