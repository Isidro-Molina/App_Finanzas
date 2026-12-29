import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { EditProfileScreen } from '../EditProfileScreen';
import apiClient from '../../../api/client';

const mockGoBack = jest.fn();
const mockSetUserData = jest.fn().mockResolvedValue(undefined);
const mockRefreshProfile = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockToast = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  requestCameraPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  launchImageLibraryAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    patch: jest.fn(),
  },
}));

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      name: 'Isidro Molina',
      email: 'isidro@finova.app',
      avatarUrl: null,
    },
    setUserData: mockSetUserData,
    refreshProfile: mockRefreshProfile,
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
    },
  }),
}));

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({
    showAlert: mockShowAlert,
    toast: mockToast,
  }),
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Camera: () => null,
  Check: () => null,
  ImagePlus: () => null,
  Mail: () => null,
  Trash2: () => null,
  User: () => null,
  X: () => null,
}));

describe('EditProfileScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('no tiene placeholder innecesario en nombre y permite seleccionar foto y guardar cambios', async () => {
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ base64: 'CCCCDDDD' }],
    });
    (apiClient.patch as jest.Mock).mockResolvedValueOnce({
      data: {
        id: 'user-1',
        name: 'Isidro M.',
        email: 'isidro@finova.app',
        avatarUrl: 'data:image/jpeg;base64,CCCCDDDD',
      },
    });

    await render(<EditProfileScreen />);

    const nameInput = screen.getByTestId('edit-profile-name-input');
    expect(nameInput.props.placeholder).toBeUndefined();

    await fireEvent.changeText(nameInput, 'Isidro M.');
    await fireEvent.press(screen.getByTestId('edit-profile-change-photo-button'));
    await fireEvent.press(screen.getByTestId('avatar-option-library'));

    await waitFor(() => {
      expect(screen.getByTestId('edit-profile-save-button')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('edit-profile-save-button'));

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith('/users/me', {
        name: 'Isidro M.',
        avatarUrl: 'data:image/jpeg;base64,CCCCDDDD',
      });
      expect(mockSetUserData).toHaveBeenCalled();
      expect(mockGoBack).toHaveBeenCalled();
    });
  });
});
