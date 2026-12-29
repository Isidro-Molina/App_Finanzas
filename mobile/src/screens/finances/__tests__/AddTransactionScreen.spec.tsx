import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react-native';
import { AddTransactionScreen } from '../AddTransactionScreen';
import apiClient from '../../../api/client';

const mockGoBack = jest.fn();
const mockNavigate = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
const mockShowConfirm = jest.fn().mockResolvedValue(true);
const mockToast = jest.fn();
const mockOpenPaywall = jest.fn();
const mockRefreshStatus = jest.fn().mockResolvedValue(undefined);
let mockRouteParams: Record<string, any> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack, navigate: mockNavigate }),
  useRoute: () => ({ params: mockRouteParams }),
  useFocusEffect: (cb: () => void) => {
    const ReactLib = require('react');
    ReactLib.useEffect(() => {
      cb();
    }, []);
  },
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    post: jest.fn().mockResolvedValue({ data: { id: 'tx-new' } }),
    patch: jest.fn().mockResolvedValue({ data: { id: 'tx-1' } }),
    delete: jest.fn().mockResolvedValue({ data: {} }),
  },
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

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  useAudioRecorder: () => ({
    isRecording: false,
    uri: null,
    prepareToRecordAsync: jest.fn().mockResolvedValue(undefined),
    record: jest.fn(),
    stop: jest.fn().mockResolvedValue(undefined),
  }),
  requestRecordingPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ granted: true }),
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@react-native-community/datetimepicker', () => () => null);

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

jest.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u-1',
      regionCode: 'AR',
      visibleCurrencies: ['ARS', 'USD', 'EUR'],
    },
  }),
}));

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({
    showAlert: mockShowAlert,
    showConfirm: mockShowConfirm,
    toast: mockToast,
  }),
}));

jest.mock('../../../context/CategoriesContext', () => ({
  useCategories: () => ({
    loading: false,
    categories: [
      { id: 'cat-comida', name: 'Comida', icon: '#2563EB', type: 'EXPENSE' },
      { id: 'cat-salidas', name: 'Salidas', icon: '#10B981', type: 'EXPENSE' },
      { id: 'cat-sueldo', name: 'Sueldo', icon: '#059669', type: 'INCOME' },
    ],
  }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: false,
    limits: { scansUsed: 1, scansMax: 3 },
    openPaywall: mockOpenPaywall,
    refreshStatus: mockRefreshStatus,
  }),
}));

jest.mock('../../../utils/syncEvents', () => ({
  awaitDashboardRefresh: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../utils/exchangeRates', () => {
  const actual = jest.requireActual('../../../utils/exchangeRates');
  return {
    ...actual,
    fetchExchangeRates: jest.fn().mockResolvedValue({
      TARJETA: {
        rateType: 'TARJETA',
        label: 'Dólar Tarjeta',
        currency: 'USD',
        buy: 1400,
        sell: 1450,
        updatedAt: '2026-12-27T12:00:00Z',
      },
    }),
  };
});

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Calendar: () => null,
  Clock: () => null,
  Trash2: () => null,
  RefreshCw: () => null,
  Camera: () => null,
  Image: () => null,
  ScanLine: () => null,
  Store: () => null,
  Briefcase: () => null,
  AlignLeft: () => null,
  Plus: () => null,
  X: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
  Check: () => null,
  List: () => null,
  Users: () => null,
  Mic: () => null,
  Square: () => null,
  Send: () => null,
  Volume2: () => null,
}));

describe('AddTransactionScreen (rediseño)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = {};
  });

  it('separa título del gasto, categoría y notas opcionales (colapsadas por defecto) y oculta la grilla de monedas en ARS', async () => {
    await render(<AddTransactionScreen />);

    expect(screen.getByText('Nuevo gasto')).toBeTruthy();
    expect(screen.getByTestId('amount-hero-input')).toBeTruthy();
    expect(screen.getByTestId('currency-selector-trigger')).toBeTruthy();
    expect(screen.queryByTestId('foreign-currency-conversion-box')).toBeNull();
    const titleInput = screen.getByTestId('transaction-title-input');
    expect(titleInput).toBeTruthy();
    expect(titleInput.props.placeholder).toBeUndefined();
    expect(screen.getByTestId('transaction-notes-toggle')).toBeTruthy();
    expect(screen.queryByTestId('transaction-notes-input')).toBeNull();

    // Completa monto, nombre del comercio, categoría y abre notas opcionales
    await fireEvent.changeText(screen.getByTestId('amount-hero-input'), '18500');
    await fireEvent.changeText(
      screen.getByTestId('transaction-title-input'),
      'Café Martínez',
    );
    await fireEvent.press(screen.getByTestId('category-pill-cat-salidas'));
    await fireEvent.press(screen.getByTestId('transaction-notes-toggle'));
    const notesInput = screen.getByTestId('transaction-notes-input');
    expect(notesInput.props.placeholder).toBeUndefined();
    expect(screen.getByText('Notas')).toBeTruthy();
    await fireEvent.changeText(notesInput, 'Merienda con el equipo');
    await fireEvent.press(screen.getByTestId('save-transaction-button'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        '/transactions',
        expect.objectContaining({
          amount: '18500.00',
          currency: 'ARS',
          type: 'EXPENSE',
          categoryId: 'cat-salidas',
          description: 'Café Martínez',
          notes: 'Merienda con el equipo',
        }),
      );
    });
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('permite seleccionar moneda extranjera desde el selector compacto y muestra la conversión en ARS', async () => {
    await render(<AddTransactionScreen />);

    await fireEvent.press(screen.getByTestId('currency-selector-trigger'));
    await fireEvent.press(screen.getByTestId('currency-option-TARJETA'));

    expect(screen.getByTestId('foreign-currency-conversion-box')).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId('amount-hero-input'), '20');
    await fireEvent.changeText(
      screen.getByTestId('transaction-title-input'),
      'Spotify',
    );
    await fireEvent.press(screen.getByTestId('save-transaction-button'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        '/transactions',
        expect.objectContaining({
          amount: '29000.00',
          currency: 'USD',
          originalAmount: '20.00',
          exchangeRate: '1450.00',
          rateType: 'TARJETA',
          description: 'Spotify',
        }),
      );
    });
  });

  it('abre el menú compacto de escaneo de ticket con cámara, galería y prueba DEV', async () => {
    (apiClient.post as jest.Mock).mockResolvedValueOnce({
      data: {
        merchant: 'Supermercado Ejemplo',
        description: 'Supermercado Ejemplo',
        amount: '12450.00',
        currency: 'ARS',
        date: '2026-12-27T12:00:00.000Z',
        suggestedCategoryId: 'cat-comida',
        items: [{ name: 'Café', quantity: 1, unitPrice: '12450.00' }],
        isFallback: false,
      },
    });

    await render(<AddTransactionScreen />);

    await fireEvent.press(screen.getByTestId('scan-receipt-open-button'));
    expect(screen.getByTestId('scan-receipt-camera-button')).toBeTruthy();
    expect(screen.getByTestId('scan-receipt-gallery-button')).toBeTruthy();
    expect(screen.getByTestId('scan-receipt-sample-button')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('scan-receipt-sample-button'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        '/transactions/scan-receipt/sample',
        {},
        { timeout: 30000 },
      );
    });
    expect(screen.getByTestId('transaction-title-input').props.value).toBe(
      'Supermercado Ejemplo',
    );
  });

  it('deshabilita inputs y evita doble envío mientras se está guardando', async () => {
    let resolvePost!: () => void;
    (apiClient.post as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePost = () => resolve({ data: { id: 'tx-slow' } });
        }),
    );

    await render(<AddTransactionScreen />);

    await fireEvent.changeText(screen.getByTestId('amount-hero-input'), '5000');
    await fireEvent.changeText(
      screen.getByTestId('transaction-title-input'),
      'Almuerzo',
    );

    void fireEvent.press(screen.getByTestId('save-transaction-button'));

    await waitFor(() => {
      expect(screen.getByTestId('transaction-title-input').props.editable).toBe(
        false,
      );
      expect(screen.getByTestId('amount-hero-input').props.editable).toBe(
        false,
      );
    });

    // Segundo toque mientras guarda no dispara otro POST
    void fireEvent.press(screen.getByTestId('save-transaction-button'));
    expect(apiClient.post).toHaveBeenCalledTimes(1);

    resolvePost();
    await waitFor(() => {
      expect(mockGoBack).toHaveBeenCalled();
    });
  });
});
