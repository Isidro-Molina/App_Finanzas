import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ArrowLeft,
  ShieldCheck,
  Eye,
  EyeOff,
  CheckCircle2,
  Circle,
} from 'lucide-react-native';
import { Spinner } from '../../components/Spinner';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import apiClient from '../../api/client';

type FocusedField = 'email' | 'code' | 'password' | 'confirm' | null;

export const ResetPasswordScreen = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { colors, isDark } = useTheme();
  const { showAlert } = useDialog();
  const insets = useSafeAreaInsets();

  const [email, setEmail] = useState<string>(route.params?.email ?? '');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<FocusedField>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async () => {
    setErrorMsg('');
    if (!email.trim() || code.length !== 6 || !newPassword || !confirmPassword) {
      setErrorMsg('Completá todos los campos (el código tiene 6 dígitos).');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMsg('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Las contraseñas no coinciden.');
      return;
    }
    setLoading(true);
    try {
      await apiClient.post('/auth/reset-password', {
        email: email.trim().toLowerCase(),
        code,
        newPassword,
      });
      await showAlert({
        title: 'Listo',
        message: 'Tu contraseña fue actualizada. Ya podés iniciar sesión.',
        confirmText: 'Ir al login',
      });
      navigation.popToTop();
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        'No se pudo restablecer la contraseña. Verificá tu conexión.';
      setErrorMsg(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setLoading(false);
    }
  };

  const getFieldBox = (field: FocusedField) => {
    const isFocused = focusedField === field;
    return {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: isFocused ? colors.brand : colors.border,
      backgroundColor: isFocused
        ? isDark
          ? '#0B162C'
          : '#FFFFFF'
        : colors.bgInput,
      paddingHorizontal: 16,
      minHeight: 52,
    };
  };

  const labelStyle = {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 6,
  };

  const passwordValidLength = newPassword.length >= 8;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1, backgroundColor: colors.bg }}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: 24,
          paddingTop: Math.max(insets.top + 12, 32),
          paddingBottom: Math.max(insets.bottom + 24, 32),
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            backgroundColor: colors.bgCard,
            borderWidth: 1,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 24,
          }}
          accessibilityLabel="Volver"
        >
          <ArrowLeft size={19} color={colors.textSecondary} />
        </TouchableOpacity>

        <View style={{ alignItems: 'center', marginBottom: 26 }}>
          <LinearGradient
            colors={['#1D4ED8', '#2563EB']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              width: 58,
              height: 58,
              borderRadius: 18,
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 16,
              shadowColor: '#2563EB',
              shadowOffset: { width: 0, height: 6 },
              shadowOpacity: isDark ? 0.35 : 0.25,
              shadowRadius: 16,
              elevation: 5,
            }}
          >
            <ShieldCheck size={26} color="#FFFFFF" />
          </LinearGradient>
          <Text
            style={{
              fontFamily: 'Outfit_800ExtraBold',
              fontSize: 25,
              color: colors.textPrimary,
              marginBottom: 8,
              textAlign: 'center',
            }}
          >
            Nueva contraseña
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 14,
              color: colors.textMuted,
              textAlign: 'center',
              lineHeight: 20,
            }}
          >
            Ingresá el código que te enviamos por email y elegí tu nueva
            contraseña.
          </Text>
        </View>

        <View
          style={{
            backgroundColor: colors.bgCard,
            borderRadius: 22,
            padding: 20,
            borderWidth: 1,
            borderColor: colors.borderSubtle,
            gap: 14,
          }}
        >
          {!!errorMsg && (
            <View
              style={{
                backgroundColor: isDark ? '#450A0A' : '#FFF1F2',
                borderWidth: 1,
                borderColor: isDark ? '#991B1B' : '#FECDD3',
                borderRadius: 12,
                paddingHorizontal: 14,
                paddingVertical: 11,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 13,
                  color: isDark ? '#FECACA' : '#BE123C',
                  textAlign: 'center',
                }}
              >
                {errorMsg}
              </Text>
            </View>
          )}

          <View>
            <Text style={labelStyle}>Email</Text>
            <View style={getFieldBox('email')}>
              <TextInput
                value={email}
                onChangeText={setEmail}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField(null)}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading}
                style={{
                  flex: 1,
                  fontSize: 15,
                  fontFamily: 'Inter_400Regular',
                  color: colors.textPrimary,
                  paddingVertical: 12,
                }}
              />
            </View>
          </View>

          <View>
            <Text style={labelStyle}>Código de 6 dígitos</Text>
            <View style={getFieldBox('code')}>
              <TextInput
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                onFocus={() => setFocusedField('code')}
                onBlur={() => setFocusedField(null)}
                keyboardType="number-pad"
                maxLength={6}
                editable={!loading}
                style={{
                  flex: 1,
                  textAlign: 'center',
                  fontSize: 22,
                  letterSpacing: 8,
                  fontFamily: 'Outfit_700Bold',
                  color: colors.textPrimary,
                  paddingVertical: 10,
                }}
              />
            </View>
          </View>

          <View>
            <Text style={labelStyle}>Nueva contraseña</Text>
            <View style={getFieldBox('password')}>
              <TextInput
                value={newPassword}
                onChangeText={setNewPassword}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField(null)}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                editable={!loading}
                style={{
                  flex: 1,
                  fontSize: 15,
                  fontFamily: 'Inter_400Regular',
                  color: colors.textPrimary,
                  paddingVertical: 12,
                  paddingRight: 8,
                }}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((prev) => !prev)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                {showPassword ? (
                  <EyeOff size={19} color={colors.textMuted} />
                ) : (
                  <Eye size={19} color={colors.textMuted} />
                )}
              </TouchableOpacity>
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                marginTop: 7,
              }}
            >
              {passwordValidLength ? (
                <CheckCircle2 size={14} color={colors.income} />
              ) : (
                <Circle size={14} color={colors.textMuted} />
              )}
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 12,
                  color: passwordValidLength ? colors.income : colors.textMuted,
                }}
              >
                Mínimo 8 caracteres
              </Text>
            </View>
          </View>

          <View>
            <Text style={labelStyle}>Confirmar contraseña</Text>
            <View style={getFieldBox('confirm')}>
              <TextInput
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                onFocus={() => setFocusedField('confirm')}
                onBlur={() => setFocusedField(null)}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                editable={!loading}
                style={{
                  flex: 1,
                  fontSize: 15,
                  fontFamily: 'Inter_400Regular',
                  color: colors.textPrimary,
                  paddingVertical: 12,
                }}
              />
            </View>
          </View>

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={loading}
            activeOpacity={0.85}
            style={{
              marginTop: 6,
              backgroundColor: colors.brand,
              borderRadius: 14,
              height: 52,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: colors.brand,
              shadowOffset: { width: 0, height: 6 },
              shadowOpacity: isDark ? 0.35 : 0.25,
              shadowRadius: 14,
              elevation: 4,
              opacity: loading ? 0.7 : 1,
            }}
          >
            {loading ? (
              <Spinner size={18} color="#FFFFFF" />
            ) : (
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 15,
                  color: '#FFFFFF',
                }}
              >
                Restablecer contraseña
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};
