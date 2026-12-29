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
import { useNavigation } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowLeft, KeyRound } from 'lucide-react-native';
import { Spinner } from '../../components/Spinner';
import { useTheme } from '../../context/ThemeContext';
import apiClient from '../../api/client';

export const ForgotPasswordScreen = () => {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();

  const [email, setEmail] = useState('');
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async () => {
    setErrorMsg('');
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      setErrorMsg('Ingresá tu email para continuar.');
      return;
    }
    setLoading(true);
    try {
      await apiClient.post('/auth/forgot-password', { email: trimmed });
      navigation.navigate('ResetPassword', { email: trimmed });
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        'No se pudo enviar el código. Verificá tu conexión.';
      setErrorMsg(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setLoading(false);
    }
  };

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

        <View style={{ alignItems: 'center', marginBottom: 28 }}>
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
            <KeyRound size={25} color="#FFFFFF" />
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
            Recuperá tu acceso
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 14,
              color: colors.textMuted,
              textAlign: 'center',
              lineHeight: 20,
              paddingHorizontal: 8,
            }}
          >
            Ingresá tu email y te enviaremos un código de 6 dígitos para crear
            una nueva contraseña.
          </Text>
        </View>

        <View
          style={{
            backgroundColor: colors.bgCard,
            borderRadius: 22,
            padding: 20,
            borderWidth: 1,
            borderColor: colors.borderSubtle,
            gap: 16,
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
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 12,
                color: colors.textSecondary,
                marginBottom: 6,
              }}
            >
              Email
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              editable={!loading}
              style={{
                width: '100%',
                paddingHorizontal: 16,
                paddingVertical: 14,
                borderRadius: 14,
                borderWidth: 1.5,
                borderColor: focused ? colors.brand : colors.border,
                backgroundColor: focused
                  ? isDark
                    ? '#0B162C'
                    : '#FFFFFF'
                  : colors.bgInput,
                fontSize: 15,
                fontFamily: 'Inter_400Regular',
                color: colors.textPrimary,
              }}
            />
          </View>

          <TouchableOpacity
            onPress={handleSubmit}
            disabled={loading}
            activeOpacity={0.85}
            style={{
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
                Enviar código
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          onPress={() =>
            navigation.navigate('ResetPassword', {
              email: email.trim().toLowerCase(),
            })
          }
          style={{ alignItems: 'center', marginTop: 20 }}
        >
          <Text
            style={{
              fontFamily: 'Inter_600SemiBold',
              fontSize: 14,
              color: colors.brand,
            }}
          >
            Ya tengo un código
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};
