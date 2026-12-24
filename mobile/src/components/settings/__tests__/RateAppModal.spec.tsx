import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as StoreReview from 'expo-store-review';
import { RateAppModal } from '../RateAppModal';
import apiClient from '../../../api/client';

jest.mock('../../../api/client', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

jest.mock('expo-store-review', () => ({
  hasAction: jest.fn().mockResolvedValue(true),
  requestReview: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));

const mockToast = jest.fn();
const mockShowAlert = jest.fn().mockResolvedValue(undefined);

jest.mock('../../../context/DialogContext', () => ({
  useDialog: () => ({
    toast: mockToast,
    showAlert: mockShowAlert,
  }),
}));

jest.mock('../../../context/ThemeContext', () => ({
  useTheme: () => ({
    isDark: false,
    colors: {
      bgCard: '#FFFFFF',
      bgInput: '#F8FAFC',
      brand: '#2563EB',
      brandLight: '#EFF6FF',
      border: '#E2E8F0',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
    },
  }),
}));

jest.mock('lucide-react-native', () => ({
  Star: () => null,
  MessageSquare: () => null,
  X: () => null,
  Send: () => null,
}));

jest.mock('../../Spinner', () => ({
  Spinner: () => null,
}));

describe('RateAppModal - Sentiment Gate neutro', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (apiClient.post as jest.Mock).mockResolvedValue({ data: { id: 'fb-1', status: 'received' } });
  });

  it('muestra copy neutro sin pedir 5 estrellas y permite enviar sugerencia a /users/me/feedback', async () => {
    const onClose = jest.fn();
    await render(<RateAppModal visible onClose={onClose} />);

    expect(screen.getByText('¿Te está sirviendo la app o necesitás ayuda?')).toBeTruthy();
    expect(screen.queryByText(/5 estrellas/i)).toBeNull();

    await fireEvent.press(screen.getByTestId('rate-modal-feedback'));
    expect(screen.getByText('¿Qué podemos mejorar?')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId('rate-modal-input'),
      'Sería útil exportar también por categoría',
    );
    await fireEvent.press(screen.getByTestId('rate-modal-submit'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith(
        '/users/me/feedback',
        expect.objectContaining({
          message: 'Sería útil exportar también por categoría',
        }),
      );
      expect(onClose).toHaveBeenCalled();
      expect(mockToast).toHaveBeenCalled();
    });
  });

  it('dispara StoreReview.requestReview cuando el usuario elige Me sirve, calificar', async () => {
    const onClose = jest.fn();
    await render(<RateAppModal visible onClose={onClose} />);

    await fireEvent.press(screen.getByTestId('rate-modal-positive'));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
      expect(StoreReview.requestReview).toHaveBeenCalledTimes(1);
    });
  });
});
