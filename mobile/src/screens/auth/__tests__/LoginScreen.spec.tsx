import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react-native';
import { LoginScreen } from '../LoginScreen';
import apiClient from '../../../api/client';
import * as AppleAuthentication from 'expo-apple-authentication';

const mockLogin = jest.fn().mockResolvedValue(undefined);
const mockRegister = jest.fn().mockResolvedValue(undefined);
const mockLoginWithToken = jest.fn().mockResolvedValue(undefined);
const mockNavigate = jest.fn();

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 54, bottom: 34, left: 0, right: 0 }),
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));

jest.mock('expo-linear-gradient', () => {
  const { View } = require('react-native');
  return {
    LinearGradient: ({ children, style }: any) => (
      <View style={style}>{children}</View>
    ),
  };
});

jest.mock('expo-web-browser', () => ({
  maybeCompleteAuthSession: jest.fn(),
  openBrowserAsync: jest.fn(),
}));

jest.mock('expo-auth-session', () => ({
  makeRedirectUri: jest.fn(() => 'finova://oauthredirect'),
}));

jest.mock('expo-auth-session/providers/google', () => ({
  useAuthRequest: jest.fn(() => [{ url: 'https://google' }, null, jest.fn()]),
}));

jest.mock('expo-apple-authentication', () => {
  const { TouchableOpacity, Text } = require('react-native');
  return {
    isAvailableAsync: jest.fn().mockResolvedValue(true),
    signInAsync: jest.fn().mockResolvedValue({
      identityToken: 'apple-id-token-123',
      authorizationCode: 'apple-auth-code-123',
      email: 'relay@privaterelay.appleid.com',
      fullName: { givenName: 'Sofía', familyName: 'Pérez' },
    }),
    AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
    AppleAuthenticationButtonType: { SIGN_IN: 0, SIGN_UP: 1 },
    AppleAuthenticationButtonStyle: { BLACK: 0, WHITE: 1 },
    AppleAuthenticationButton: ({ onPress }: any) => (
      <TouchableOpacity testID="apple-signin-button" onPress={onPress}>
        <Text>Continuar con Apple</Text>
      </TouchableOpacity>
    ),
  };
});

jest.mock('react-native-svg', () => {
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: View,
    Path: View,
    Circle: View,
  };
});

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    register: mockRegister,
    loginWithToken: mockLoginWithToken,
  }),
}));

jest.mock('../../../context/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      bg: '#F8FAFC',
      bgCard: '#FFFFFF',
      bgInput: '#F8FAFC',
      bgSubtle: '#EFF6FF',
      brand: '#2563EB',
      brandLight: '#EFF6FF',
      border: '#E2E8F0',
      borderSubtle: '#F1F5F9',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
      income: '#059669',
      expense: '#EF4444',
    },
  }),
}));

jest.mock('../../../utils/analytics', () => ({
  captureEvent: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Eye: () => null,
  EyeOff: () => null,
  CheckCircle2: () => null,
  Circle: () => null,
  X: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
  Mail: () => null,
  ShieldCheck: () => null,
  HelpCircle: () => null,
  ExternalLink: () => null,
}));

describe('LoginScreen (rediseño + Google & Apple Sign-In)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('muestra saludo contextual, alterna entre Iniciar Sesión y Crear Cuenta, valida mínimo 8 caracteres y ofrece links legales', async () => {
    await render(<LoginScreen />);

    expect(screen.getByText('Bienvenido de nuevo')).toBeTruthy();
    expect(screen.getByTestId('auth-terms-link')).toBeTruthy();
    expect(screen.getByTestId('auth-privacy-link')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('auth-mode-register'));
    expect(screen.getByText('Creá tu cuenta')).toBeTruthy();
    expect(screen.getByText('Mínimo 8 caracteres')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('auth-name-input'), 'Ana');
    await fireEvent.changeText(
      screen.getByTestId('auth-email-input'),
      'ana@test.com',
    );
    await fireEvent.changeText(
      screen.getByTestId('auth-password-input'),
      '1234',
    );
    await fireEvent.press(screen.getByTestId('auth-submit-button'));

    expect(
      screen.getByText('La contraseña debe tener al menos 8 caracteres.'),
    ).toBeTruthy();
    expect(mockRegister).not.toHaveBeenCalled();

    // Toggle mostrar/ocultar contraseña
    await fireEvent.press(screen.getByTestId('auth-toggle-password'));
    expect(screen.getByTestId('auth-password-input').props.secureTextEntry).toBe(
      false,
    );
  });

  it('autentica con Sign in with Apple en iOS enviando identityToken al backend', async () => {
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: {
        accessToken: 'jwt-apple',
        user: { id: 'u-apple', name: 'Sofía Pérez', email: 'relay@privaterelay.appleid.com' },
      },
    });

    await render(<LoginScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('apple-signin-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('apple-signin-button'));

    await waitFor(() => {
      expect(AppleAuthentication.signInAsync).toHaveBeenCalled();
      expect(apiClient.post).toHaveBeenCalledWith(
        '/auth/apple',
        expect.objectContaining({
          identityToken: 'apple-id-token-123',
          authorizationCode: 'apple-auth-code-123',
        }),
      );
      expect(mockLoginWithToken).toHaveBeenCalledWith(
        'jwt-apple',
        expect.objectContaining({ id: 'u-apple' }),
      );
    });
  });
});
