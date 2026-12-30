import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react-native';
import { VoiceExpenseModal } from '../VoiceExpenseModal';
import apiClient from '../../api/client';

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  useAudioRecorder: () => ({
    isRecording: false,
    uri: 'file:///tmp/test.m4a',
    prepareToRecordAsync: jest.fn().mockResolvedValue(undefined),
    record: jest.fn(),
    stop: jest.fn().mockResolvedValue(undefined),
  }),
  requestRecordingPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ granted: true }),
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../api/client', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

jest.mock('../../context/ThemeContext', () => ({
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

jest.mock('../../utils/analytics', () => ({
  captureEvent: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Mic: () => null,
  Square: () => null,
  X: () => null,
  Send: () => null,
  Volume2: () => null,
}));

describe('VoiceExpenseModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('envía una frase dictada al endpoint /transactions/parse-voice y devuelve el borrador', async () => {
    const mockParsed = {
      transcript: 'Gasté 15000 en supermercado',
      description: 'Supermercado',
      amount: '15000.00',
      currency: 'ARS',
      type: 'EXPENSE',
      date: '2026-12-28T15:00:00.000Z',
      suggestedCategoryId: 'cat-super',
      suggestedCategoryName: 'Supermercado',
      provider: 'local-parser',
      isFallback: false,
    };
    (apiClient.post as jest.Mock).mockResolvedValueOnce({ data: mockParsed });

    const onParsed = jest.fn();
    const onClose = jest.fn();

    await render(
      <VoiceExpenseModal visible onClose={onClose} onParsed={onParsed} />,
    );

    await fireEvent.press(screen.getByTestId('voice-open-text-fallback'));
    await fireEvent.changeText(
      screen.getByTestId('voice-text-input'),
      'Gasté 15000 en supermercado',
    );
    await fireEvent.press(screen.getByTestId('voice-text-submit'));

    await waitFor(() => {
      expect(apiClient.post).toHaveBeenCalledWith('/transactions/parse-voice', {
        transcript: 'Gasté 15000 en supermercado',
      });
      expect(onParsed).toHaveBeenCalledWith(mockParsed);
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('dispara onQuotaExceeded cuando el backend responde 403 PLAN_LIMIT_VOICE_ENTRIES', async () => {
    (apiClient.post as jest.Mock).mockRejectedValueOnce({
      response: {
        status: 403,
        data: { code: 'PLAN_LIMIT_VOICE_ENTRIES' },
      },
    });

    const onParsed = jest.fn();
    const onClose = jest.fn();
    const onQuotaExceeded = jest.fn();

    await render(
      <VoiceExpenseModal
        visible
        onClose={onClose}
        onParsed={onParsed}
        remainingFreeUses={0}
        onQuotaExceeded={onQuotaExceeded}
      />,
    );

    await fireEvent.press(screen.getByTestId('voice-open-text-fallback'));
    await fireEvent.changeText(
      screen.getByTestId('voice-text-input'),
      'Café 3000',
    );
    await fireEvent.press(screen.getByTestId('voice-text-submit'));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
      expect(onQuotaExceeded).toHaveBeenCalled();
      expect(onParsed).not.toHaveBeenCalled();
    });
  });
});
