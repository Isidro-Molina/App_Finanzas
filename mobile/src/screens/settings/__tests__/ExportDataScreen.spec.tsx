import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { ExportDataScreen } from '../ExportDataScreen';
import apiClient from '../../../api/client';

const mockGoBack = jest.fn();
const mockOpenPaywall = jest.fn();
const mockToast = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);
let mockIsPro = false;

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
}));

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

jest.mock('expo-file-system', () => ({
  Paths: { document: '/tmp' },
  File: jest.fn().mockImplementation(() => ({
    exists: false,
    uri: 'file:///tmp/finova.csv',
    create: jest.fn(),
    write: jest.fn(),
    delete: jest.fn(),
  })),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(true),
  shareAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@react-native-community/datetimepicker', () => () => null);

jest.mock('../../../context/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      bg: '#F8FAFC',
      bgCard: '#FFFFFF',
      bgInput: '#F8FAFC',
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

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: mockIsPro,
    openPaywall: mockOpenPaywall,
  }),
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Calendar: () => null,
  Download: () => null,
  Lock: () => null,
}));

describe('ExportDataScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPro = false;
    (apiClient.get as jest.Mock).mockResolvedValue({
      data: { count: 4, csv: 'Fecha,Monto\n2026-12-20,1000' },
    });
  });

  it('muestra la pantalla completa Exportar datos y abre Paywall al elegir rangos historicos en Gratis', async () => {
    await render(<ExportDataScreen />);

    expect(screen.getByText('Exportar datos')).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('Se exportarán 4 movimientos')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('export-preset-LAST_MONTH'));
    expect(mockOpenPaywall).toHaveBeenCalledWith('csv_range');
  });
});
