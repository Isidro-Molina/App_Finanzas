import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import * as AuthSession from 'expo-auth-session';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Eye, EyeOff, CheckCircle2, Circle } from 'lucide-react-native';
import apiClient from '../../api/client';
import { Spinner } from '../../components/Spinner';
import { GoogleLogo } from '../../components/auth/GoogleLogo';
import { TermsPrivacyModal } from '../../components/settings/SupportSheets';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { getPrivacyPolicyUrl, getTermsOfUseUrl } from '../../utils/legalLinks';
import { captureEvent } from '../../utils/analytics';

WebBrowser.maybeCompleteAuthSession();

const isRealClientId = (value?: string) => {
  const trimmed = (value || '').trim();
  return (
    trimmed.length > 0 &&
    !trimmed.startsWith('tu-') &&
    !trimmed.includes('placeholder')
  );
};

const GOOGLE_IOS_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || ''
).trim();
const GOOGLE_ANDROID_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || ''
).trim();
const GOOGLE_WEB_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || ''
).trim();

function buildGoogleRedirectUri(): string {
  // Para iOS/Android nativo con Google OAuth, si hay Client ID nativo usamos su reversed scheme;
  // si no, caemos al scheme de la app (finova://).
  const nativeId =
    Platform.OS === 'ios'
      ? GOOGLE_IOS_CLIENT_ID
      : Platform.OS === 'android'
        ? GOOGLE_ANDROID_CLIENT_ID
        : '';

  if (
    isRealClientId(nativeId) &&
    nativeId.endsWith('.apps.googleusercontent.com')
  ) {
    const prefix = nativeId.replace('.apps.googleusercontent.com', '');
    return `com.googleusercontent.apps.${prefix}:/oauthredirect`;
  }

  return AuthSession.makeRedirectUri({ scheme: 'finova' });
}

type FocusedField = 'name' | 'email' | 'password' | null;

interface GoogleSignInButtonProps {
  iosClientId: string;
  androidClientId: string;
  webClientId: string;
  redirectUri: string;
  isRegisterMode: boolean;
  isDark: boolean;
  brandColor: string;
  disabled: boolean;
  loading: boolean;
  onIdToken: (idToken: string) => void;
  onError: (message: string) => void;
}

const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  iosClientId,
  androidClientId,
  webClientId,
  redirectUri,
  isRegisterMode,
  isDark,
  brandColor,
  disabled,
  loading,
  onIdToken,
  onError,
}) => {
  const [request, response, promptAsync] = Google.useAuthRequest({
    iosClientId,
    androidClientId,
    webClientId,
    clientId: Platform.select({
      ios: iosClientId,
      android: androidClientId,
      default: webClientId,
    }),
    redirectUri,
  });

  useEffect(() => {
    if (!response) return;
    if (response.type === 'success') {
      const idToken =
        response.params?.id_token || response.authentication?.idToken;
      if (idToken) {
        onIdToken(idToken);
      } else {
        onError(
          'Google no devolvió un token de identidad válido. Intentá nuevamente.',
        );
      }
    } else if (response.type === 'error') {
      onError(
        'No se pudo completar el inicio de sesión con Google. Intentá nuevamente.',
      );
    }
  }, [response]);

  const handlePress = async () => {
    if (disabled) return;
    onError('');
    if (!request) {
      onError(
        'El inicio de sesión con Google todavía se está inicializando. Intentá de nuevo.',
      );
      return;
    }
    try {
      await promptAsync();
    } catch {
      onError('No se pudo abrir la ventana de Google. Intentá nuevamente.');
    }
  };

  return (
    <TouchableOpacity
      testID="google-signin-button"
      onPress={handlePress}
      disabled={disabled}
      activeOpacity={0.8}
      style={{
        width: '100%',
        height: 50,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        backgroundColor: isDark ? '#131314' : '#FFFFFF',
        borderWidth: 1,
        borderColor: isDark ? '#8E918F' : '#DADCE0',
        borderRadius: 14,
        opacity: disabled && !loading ? 0.6 : 1,
      }}
    >
      {loading ? (
        <Spinner size={18} color={brandColor} />
      ) : (
        <>
          <GoogleLogo size={20} />
          <Text
            style={{
              fontFamily: 'Inter_600SemiBold',
              fontSize: 15,
              color: isDark ? '#E3E3E3' : '#1F1F1F',
            }}
          >
            {isRegisterMode
              ? 'Registrarse con Google'
              : 'Continuar con Google'}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
};

export const LoginScreen = () => {
  const { login, register, loginWithToken } = useAuth();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();

  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<FocusedField>(null);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState(Platform.OS === 'ios');
  const [errorMsg, setErrorMsg] = useState('');
  const [termsModalVisible, setTermsModalVisible] = useState(false);

  const validIosClientId = isRealClientId(GOOGLE_IOS_CLIENT_ID)
    ? GOOGLE_IOS_CLIENT_ID
    : '';
  const validAndroidClientId = isRealClientId(GOOGLE_ANDROID_CLIENT_ID)
    ? GOOGLE_ANDROID_CLIENT_ID
    : '';
  const validWebClientId = isRealClientId(GOOGLE_WEB_CLIENT_ID)
    ? GOOGLE_WEB_CLIENT_ID
    : '';

  const effectiveGoogleClientId = Platform.select({
    ios: validIosClientId || validWebClientId,
    android: validAndroidClientId || validWebClientId,
    default: validWebClientId,
  });

  const googleEnabled = Boolean(effectiveGoogleClientId);
  const redirectUri = buildGoogleRedirectUri();

  useEffect(() => {
    if (Platform.OS !== 'ios') {
      setAppleAvailable(false);
      return;
    }
    let mounted = true;
    AppleAuthentication.isAvailableAsync()
      .then((available) => {
        if (mounted) setAppleAvailable(available);
      })
      .catch(() => {
        if (mounted) setAppleAvailable(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const anySocialBusy = googleLoading || appleLoading;
  const anyBusy = loading || anySocialBusy;

  const handleGoogleToken = async (idToken: string) => {
    setGoogleLoading(true);
    setErrorMsg('');
    try {
      const res = await apiClient.post('/auth/google', { idToken });
      const { accessToken, user: userData } = res.data;
      captureEvent(isRegisterMode ? 'signup_completed' : 'login_completed', {
        method: 'google',
      });
      await loginWithToken(accessToken, userData);
    } catch (err: any) {
      const msg =
        err.response?.data?.message || 'Error al autenticar con Google.';
      setErrorMsg(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleApplePress = async () => {
    if (anyBusy) return;
    setErrorMsg('');
    setAppleLoading(true);
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });

      if (!credential.identityToken) {
        setErrorMsg(
          'Apple no devolvió un token de identidad válido. Intentá nuevamente.',
        );
        return;
      }

      const res = await apiClient.post('/auth/apple', {
        identityToken: credential.identityToken,
        authorizationCode: credential.authorizationCode ?? undefined,
        email: credential.email ?? undefined,
        fullName: credential.fullName
          ? {
              givenName: credential.fullName.givenName ?? undefined,
              familyName: credential.fullName.familyName ?? undefined,
            }
          : undefined,
      });

      const { accessToken, user: userData } = res.data;
      captureEvent(isRegisterMode ? 'signup_completed' : 'login_completed', {
        method: 'apple',
      });
      await loginWithToken(accessToken, userData);
    } catch (err: any) {
      if (err?.code === 'ERR_REQUEST_CANCELED') {
        return;
      }
      const msg =
        err?.response?.data?.message ||
        'No se pudo iniciar sesión con Apple. Intentá nuevamente.';
      setErrorMsg(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setAppleLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (anyBusy) return;
    setErrorMsg('');
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();

    if (!trimmedEmail || !password || (isRegisterMode && !trimmedName)) {
      setErrorMsg('Completá todos los campos obligatorios.');
      return;
    }
    if (isRegisterMode && password.length < 8) {
      setErrorMsg('La contraseña debe tener al menos 8 caracteres.');
      return;
    }

    setLoading(true);
    try {
      if (isRegisterMode) {
        await register(trimmedName, trimmedEmail, password);
        captureEvent('signup_completed', { method: 'email' });
      } else {
        await login(trimmedEmail, password);
        captureEvent('login_completed', { method: 'email' });
      }
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        'No se pudo procesar la solicitud. Verificá tus datos o conexión.';
      setErrorMsg(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (registerMode: boolean) => {
    if (registerMode === isRegisterMode || anyBusy) return;
    setErrorMsg('');
    setFocusedField(null);
    setIsRegisterMode(registerMode);
  };

  const openLegalLink = (kind: 'terms' | 'privacy') => {
    const url =
      kind === 'privacy' ? getPrivacyPolicyUrl() : getTermsOfUseUrl();
    if (kind === 'privacy' && !url) {
      setTermsModalVisible(true);
      return;
    }
    if (url) {
      Linking.openURL(url).catch(() => {
        setTermsModalVisible(true);
      });
    } else {
      setTermsModalVisible(true);
    }
  };

  const getInputContainerStyle = (field: FocusedField) => {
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

  const passwordValidLength = password.length >= 8;
  const showSocialBlock = googleEnabled || appleAvailable;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1, backgroundColor: colors.bg }}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: 24,
          paddingTop: Math.max(insets.top + 20, 44),
          paddingBottom: Math.max(insets.bottom + 24, 32),
          justifyContent: 'space-between',
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View>
          {/* Header contextual */}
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
                marginBottom: 14,
                shadowColor: '#2563EB',
                shadowOffset: { width: 0, height: 8 },
                shadowOpacity: isDark ? 0.4 : 0.25,
                shadowRadius: 18,
                elevation: 6,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Outfit_800ExtraBold',
                  fontSize: 26,
                  color: '#FFFFFF',
                }}
              >
                F
              </Text>
            </LinearGradient>

            <Text
              style={{
                fontFamily: 'Outfit_800ExtraBold',
                fontSize: 27,
                color: colors.textPrimary,
                textAlign: 'center',
                letterSpacing: -0.4,
                marginBottom: 6,
              }}
            >
              {isRegisterMode ? 'Creá tu cuenta' : 'Bienvenido de nuevo'}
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
              {isRegisterMode
                ? 'Organizá tus gastos personales y grupales en Finova.'
                : 'Ingresá para seguir tus finanzas y grupos al día.'}
            </Text>
          </View>

          {/* Selector limpio entre Iniciar Sesión y Crear Cuenta */}
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: isDark ? '#1E293B' : '#EEF2F7',
              borderRadius: 14,
              padding: 4,
              marginBottom: 20,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
            }}
          >
            <TouchableOpacity
              testID="auth-mode-login"
              onPress={() => switchMode(false)}
              activeOpacity={0.85}
              style={{
                flex: 1,
                paddingVertical: 10,
                borderRadius: 11,
                alignItems: 'center',
                backgroundColor: !isRegisterMode
                  ? colors.bgCard
                  : 'transparent',
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 1 },
                shadowOpacity: !isRegisterMode ? (isDark ? 0.25 : 0.08) : 0,
                shadowRadius: 4,
                elevation: !isRegisterMode ? 2 : 0,
              }}
            >
              <Text
                style={{
                  fontFamily: !isRegisterMode
                    ? 'Inter_600SemiBold'
                    : 'Inter_500Medium',
                  fontSize: 14,
                  color: !isRegisterMode
                    ? colors.textPrimary
                    : colors.textMuted,
                }}
              >
                Iniciar Sesión
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="auth-mode-register"
              onPress={() => switchMode(true)}
              activeOpacity={0.85}
              style={{
                flex: 1,
                paddingVertical: 10,
                borderRadius: 11,
                alignItems: 'center',
                backgroundColor: isRegisterMode ? colors.bgCard : 'transparent',
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 1 },
                shadowOpacity: isRegisterMode ? (isDark ? 0.25 : 0.08) : 0,
                shadowRadius: 4,
                elevation: isRegisterMode ? 2 : 0,
              }}
            >
              <Text
                style={{
                  fontFamily: isRegisterMode
                    ? 'Inter_600SemiBold'
                    : 'Inter_500Medium',
                  fontSize: 14,
                  color: isRegisterMode
                    ? colors.textPrimary
                    : colors.textMuted,
                }}
              >
                Crear Cuenta
              </Text>
            </TouchableOpacity>
          </View>

          {/* Tarjeta principal de autenticación */}
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 22,
              padding: 20,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: isDark ? 0.22 : 0.04,
              shadowRadius: 14,
              elevation: 2,
            }}
          >
            {!!errorMsg && (
              <View
                testID="auth-error-banner"
                style={{
                  backgroundColor: isDark ? '#450A0A' : '#FFF1F2',
                  borderWidth: 1,
                  borderColor: isDark ? '#991B1B' : '#FECDD3',
                  borderRadius: 12,
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  marginBottom: 16,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_500Medium',
                    fontSize: 13,
                    color: isDark ? '#FECACA' : '#BE123C',
                    textAlign: 'center',
                    lineHeight: 18,
                  }}
                >
                  {errorMsg}
                </Text>
              </View>
            )}

            {/* Social Auth: Google + Apple con idéntica jerarquía y medidas (Guideline 4.8) */}
            {showSocialBlock && (
              <View style={{ gap: 10, marginBottom: 18 }}>
                {appleAvailable && (
                  <View
                    testID="apple-signin-container"
                    style={{
                      width: '100%',
                      height: 50,
                      borderRadius: 14,
                      overflow: 'hidden',
                      opacity: anyBusy && !appleLoading ? 0.6 : 1,
                    }}
                  >
                    {appleLoading ? (
                      <View
                        style={{
                          flex: 1,
                          backgroundColor: isDark ? '#FFFFFF' : '#000000',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: 14,
                        }}
                      >
                        <Spinner
                          size={18}
                          color={isDark ? '#000000' : '#FFFFFF'}
                        />
                      </View>
                    ) : (
                      <AppleAuthentication.AppleAuthenticationButton
                        buttonType={
                          isRegisterMode
                            ? AppleAuthentication.AppleAuthenticationButtonType
                                .SIGN_UP
                            : AppleAuthentication.AppleAuthenticationButtonType
                                .SIGN_IN
                        }
                        buttonStyle={
                          isDark
                            ? AppleAuthentication.AppleAuthenticationButtonStyle
                                .WHITE
                            : AppleAuthentication.AppleAuthenticationButtonStyle
                                .BLACK
                        }
                        cornerRadius={14}
                        style={{ width: '100%', height: 50 }}
                        onPress={handleApplePress}
                      />
                    )}
                  </View>
                )}

                {googleEnabled && (
                  <GoogleSignInButton
                    iosClientId={validIosClientId || validWebClientId}
                    androidClientId={validAndroidClientId || validWebClientId}
                    webClientId={
                      validWebClientId ||
                      validIosClientId ||
                      validAndroidClientId
                    }
                    redirectUri={redirectUri}
                    isRegisterMode={isRegisterMode}
                    isDark={isDark}
                    brandColor={colors.brand}
                    disabled={anyBusy}
                    loading={googleLoading}
                    onIdToken={(idToken) => {
                      void handleGoogleToken(idToken);
                    }}
                    onError={setErrorMsg}
                  />
                )}

                {/* Separador */}
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    marginTop: 6,
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      flex: 1,
                      height: 1,
                      backgroundColor: colors.border,
                    }}
                  />
                  <Text
                    style={{
                      fontFamily: 'Inter_500Medium',
                      fontSize: 12,
                      color: colors.textMuted,
                    }}
                  >
                    o con email
                  </Text>
                  <View
                    style={{
                      flex: 1,
                      height: 1,
                      backgroundColor: colors.border,
                    }}
                  />
                </View>
              </View>
            )}

            {/* Formulario */}
            <View style={{ gap: 14 }}>
              {isRegisterMode && (
                <View>
                  <Text style={labelStyle}>Nombre completo</Text>
                  <View style={getInputContainerStyle('name')}>
                    <TextInput
                      testID="auth-name-input"
                      value={name}
                      onChangeText={setName}
                      onFocus={() => setFocusedField('name')}
                      onBlur={() => setFocusedField(null)}
                      autoCapitalize="words"
                      autoComplete="name"
                      textContentType="name"
                      editable={!anyBusy}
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
              )}

              <View>
                <Text style={labelStyle}>Email</Text>
                <View style={getInputContainerStyle('email')}>
                  <TextInput
                    testID="auth-email-input"
                    value={email}
                    onChangeText={setEmail}
                    onFocus={() => setFocusedField('email')}
                    onBlur={() => setFocusedField(null)}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    textContentType="emailAddress"
                    editable={!anyBusy}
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
                <Text style={labelStyle}>Contraseña</Text>
                <View style={getInputContainerStyle('password')}>
                  <TextInput
                    testID="auth-password-input"
                    value={password}
                    onChangeText={setPassword}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField(null)}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoComplete={
                      isRegisterMode ? 'new-password' : 'current-password'
                    }
                    textContentType={
                      isRegisterMode ? 'newPassword' : 'password'
                    }
                    editable={!anyBusy}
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
                    testID="auth-toggle-password"
                    onPress={() => setShowPassword((prev) => !prev)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityLabel={
                      showPassword
                        ? 'Ocultar contraseña'
                        : 'Mostrar contraseña'
                    }
                  >
                    {showPassword ? (
                      <EyeOff size={19} color={colors.textMuted} />
                    ) : (
                      <Eye size={19} color={colors.textMuted} />
                    )}
                  </TouchableOpacity>
                </View>

                {isRegisterMode && (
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
                        color: passwordValidLength
                          ? colors.income
                          : colors.textMuted,
                      }}
                    >
                      Mínimo 8 caracteres
                    </Text>
                  </View>
                )}
              </View>

              {!isRegisterMode && (
                <TouchableOpacity
                  onPress={() => navigation.navigate('ForgotPassword')}
                  disabled={anyBusy}
                  style={{ alignSelf: 'flex-end', marginTop: -2 }}
                >
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 13,
                      color: colors.brand,
                    }}
                  >
                    ¿Olvidaste tu contraseña?
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                testID="auth-submit-button"
                onPress={handleSubmit}
                disabled={anyBusy}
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
                  shadowOpacity: isDark ? 0.35 : 0.28,
                  shadowRadius: 14,
                  elevation: 4,
                  opacity: anyBusy ? 0.7 : 1,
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
                    {isRegisterMode ? 'Crear cuenta' : 'Iniciar sesión'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Pie discreto con links legales */}
        <View style={{ marginTop: 24, alignItems: 'center', paddingHorizontal: 12 }}>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              color: colors.textMuted,
              textAlign: 'center',
              lineHeight: 18,
            }}
          >
            Al continuar aceptás nuestros{' '}
            <Text
              testID="auth-terms-link"
              onPress={() => openLegalLink('terms')}
              style={{
                fontFamily: 'Inter_600SemiBold',
                color: colors.textSecondary,
                textDecorationLine: 'underline',
              }}
            >
              Términos de Uso
            </Text>{' '}
            y{' '}
            <Text
              testID="auth-privacy-link"
              onPress={() => openLegalLink('privacy')}
              style={{
                fontFamily: 'Inter_600SemiBold',
                color: colors.textSecondary,
                textDecorationLine: 'underline',
              }}
            >
              Política de Privacidad
            </Text>
            .
          </Text>
        </View>
      </ScrollView>

      <TermsPrivacyModal
        visible={termsModalVisible}
        onClose={() => setTermsModalVisible(false)}
      />
    </KeyboardAvoidingView>
  );
};
