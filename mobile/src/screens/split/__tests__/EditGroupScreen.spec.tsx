import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react-native';
import { EditGroupScreen } from '../EditGroupScreen';
import apiClient from '../../../api/client';

const mockGoBack = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockToast = jest.fn();

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 20, left: 0, right: 0 }),
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
  useRoute: () => ({
    params: {
      groupId: 'group-1',
      group: {
        id: 'group-1',
        name: 'Casa',
        description: 'Gastos compartidos',
        icon: null,
        strictPayments: false,
        defaultSplitConfig: null,
        members: [
          { userId: 'u1', user: { id: 'u1', name: 'Ana' } },
          { userId: 'u2', user: { id: 'u2', name: 'Luis' } },
        ],
      },
    },
  }),
}));

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: 'granted' }),
  requestMediaLibraryPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: 'granted' }),
  launchCameraAsync: jest.fn().mockResolvedValue({ canceled: true }),
  launchImageLibraryAsync: jest.fn().mockResolvedValue({ canceled: true }),
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    patch: jest.fn().mockResolvedValue({ data: { id: 'group-1' } }),
  },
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

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({ showAlert: mockShowAlert, toast: mockToast }),
}));

jest.mock('../../../utils/syncEvents', () => ({
  awaitGroupDetailRefresh: jest.fn().mockResolvedValue(undefined),
  awaitGroupsListRefresh: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  AlignLeft: () => null,
  ArrowLeft: () => null,
  Camera: () => null,
  Check: () => null,
  ImagePlus: () => null,
  RotateCcw: () => null,
  Trash2: () => null,
  Users: () => null,
  X: () => null,
}));

describe('EditGroupScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('usa foto con la misma UX de Editar Perfil y guarda división por porcentajes sin opción redundante de partes iguales', async () => {
    await render(<EditGroupScreen />);

    expect(screen.getByTestId('edit-group-avatar-button')).toBeTruthy();
    expect(screen.queryByText('Agregar foto')).toBeNull();
    expect(screen.queryByText('Subir foto del celular')).toBeNull();
    expect(screen.getByText('División por porcentajes')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('default-split-toggle'));
    expect(screen.queryByText('Partes iguales')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('default-split-pct-u1'), '60');
    await fireEvent.changeText(screen.getByTestId('default-split-pct-u2'), '40');
    await fireEvent.press(screen.getByTestId('edit-group-save-button'));

    await waitFor(() => {
      expect(apiClient.patch).toHaveBeenCalledWith(
        '/groups/group-1',
        expect.objectContaining({
          name: 'Casa',
          defaultSplitConfig: {
            mode: 'PERCENTAGE',
            participants: [
              { userId: 'u1', included: true, percentage: 60 },
              { userId: 'u2', included: true, percentage: 40 },
            ],
          },
        }),
      );
      expect(mockGoBack).toHaveBeenCalled();
    });
  });
});
