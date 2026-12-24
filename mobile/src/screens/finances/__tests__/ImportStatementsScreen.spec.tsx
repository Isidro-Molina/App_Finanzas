import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import { ImportStatementsScreen } from '../ImportStatementsScreen';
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
    post: jest.fn(),
  },
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('../../../context/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      bg: '#F8FAFC',
      bgCard: '#FFFFFF',
      bgInput: '#F8FAFC',
      bgSubtle: '#F1F5F9',
      brand: '#2563EB',
      brandLight: '#EFF6FF',
      border: '#E2E8F0',
      borderSubtle: '#F1F5F9',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
      income: '#059669',
      expense: '#DC2626',
    },
  }),
}));

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({
    showAlert: mockShowAlert,
    toast: mockToast,
  }),
}));

jest.mock('../../../context/CategoriesContext', () => ({
  useCategories: () => ({
    categories: [
      { id: 'cat-comida', name: 'Comida', icon: '#2563EB', type: 'EXPENSE' },
      { id: 'cat-servicios', name: 'Servicios', icon: '#10B981', type: 'EXPENSE' },
    ],
  }),
}));

jest.mock('../../../context/SubscriptionContext', () => ({
  useSubscription: () => ({
    isPro: mockIsPro,
    openPaywall: mockOpenPaywall,
  }),
}));

jest.mock('../../../utils/syncEvents', () => ({
  awaitDashboardRefresh: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../../components/Spinner', () => ({
  Spinner: () => null,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Upload: () => null,
  FileText: () => null,
  Check: () => null,
  AlertTriangle: () => null,
  Crown: () => null,
  Tag: () => null,
  X: () => null,
}));

describe('ImportStatementsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsPro = false;
  });

  it('muestra gate Pro y abre el Paywall en plan Gratis', async () => {
    await render(<ImportStatementsScreen />);

    expect(screen.getByTestId('import-pro-gate')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('import-open-paywall-button'));

    expect(mockOpenPaywall).toHaveBeenCalledWith('pdf_import');
  });

  it('en Pro permite subir archivo, desmarca duplicados por defecto e importa los seleccionados', async () => {
    mockIsPro = true;

    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///tmp/resumen.csv',
          name: 'resumen.csv',
          mimeType: 'text/csv',
          size: 1024,
        },
      ],
    });

    (apiClient.post as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          format: 'CSV',
          fileName: 'resumen.csv',
          totalDetected: 2,
          duplicatesCount: 1,
          items: [
            {
              tempId: 'imp-1',
              date: '2026-08-15T12:00:00.000Z',
              description: 'CARREFOUR',
              amount: '15000.00',
              currency: 'ARS',
              type: 'EXPENSE',
              suggestedCategoryId: 'cat-comida',
              suggestedCategoryName: 'Comida',
              isDuplicate: false,
              duplicateReason: null,
            },
            {
              tempId: 'imp-2',
              date: '2026-08-16T12:00:00.000Z',
              description: 'SPOTIFY',
              amount: '4999.00',
              currency: 'ARS',
              type: 'EXPENSE',
              suggestedCategoryId: 'cat-servicios',
              suggestedCategoryName: 'Servicios',
              isDuplicate: true,
              duplicateReason: 'Ya existe',
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        data: { importedCount: 1, transactions: [] },
      });

    await render(<ImportStatementsScreen />);

    await fireEvent.press(screen.getByTestId('import-pick-file-button'));

    await waitFor(() => {
      expect(screen.getByText('CARREFOUR')).toBeTruthy();
      expect(screen.getByText('Posible duplicado')).toBeTruthy();
      expect(screen.getByText('Importar 1 movimiento')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId('import-confirm-button'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        '/transactions/import/confirm',
        {
          items: [
            expect.objectContaining({
              description: 'CARREFOUR',
              amount: '15000.00',
              categoryId: 'cat-comida',
            }),
          ],
        },
      );
      expect(mockGoBack).toHaveBeenCalled();
    });
  });
});
