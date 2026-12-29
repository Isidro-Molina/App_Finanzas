import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { ManageCategoriesScreen } from '../ManageCategoriesScreen';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockOpenPaywall = jest.fn();
const mockRefreshCategories = jest.fn().mockResolvedValue([]);

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
    useFocusEffect: (cb: () => void) => {
      ReactLib.useEffect(() => {
        cb();
      }, [cb]);
    },
  };
});

jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    delete: jest.fn(),
    patch: jest.fn(),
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
    },
  }),
}));

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({
    toast: jest.fn(),
    showAlert: jest.fn().mockResolvedValue(undefined),
    showConfirm: jest.fn().mockResolvedValue(true),
  }),
}));

jest.mock('../../../context/CategoriesContext', () => ({
  useCategories: () => ({
    categories: [
      {
        id: 'cat-custom-1',
        name: 'Mascotas',
        icon: '#10B981',
        type: 'EXPENSE',
        userId: 'user-1',
        isHidden: false,
      },
    ],
    loading: false,
    refreshCategories: mockRefreshCategories,
    updateCategoriesCache: jest.fn(),
  }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: true,
    limits: { categoriesMax: null },
    openPaywall: mockOpenPaywall,
    refreshStatus: jest.fn().mockResolvedValue(undefined),
  }),
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Plus: () => null,
  Pencil: () => null,
  Trash2: () => null,
  Eye: () => null,
  EyeOff: () => null,
  Lock: () => null,
}));

describe('ManageCategoriesScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('navega a AddCategory al crear o editar una categoria para unificar la UI con Nuevo Gasto', async () => {
    await render(<ManageCategoriesScreen />);

    await fireEvent.press(screen.getByTestId('manage-categories-add-button'));
    expect(mockNavigate).toHaveBeenCalledWith('AddCategory', {
      defaultType: 'EXPENSE',
    });

    await fireEvent.press(
      screen.getByTestId('manage-categories-edit-cat-custom-1'),
    );
    expect(mockNavigate).toHaveBeenCalledWith('AddCategory', {
      category: {
        id: 'cat-custom-1',
        name: 'Mascotas',
        icon: '#10B981',
        type: 'EXPENSE',
      },
    });
  });
});
