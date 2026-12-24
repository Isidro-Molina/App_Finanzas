import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import {
  ExpenseItemsEditor,
  DraftExpenseItem,
  calculateItemsSum,
  serializeDraftItems,
} from '../ExpenseItemsEditor';

jest.mock('../../context/ThemeContext', () => ({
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

jest.mock('lucide-react-native', () => ({
  ChevronDown: () => null,
  ChevronUp: () => null,
  List: () => null,
  Plus: () => null,
  Trash2: () => null,
  Check: () => null,
}));

describe('ExpenseItemsEditor', () => {
  it('calcula correctamente la suma de ítems con cantidad y precio unitario', () => {
    const draft: DraftExpenseItem[] = [
      { id: '1', name: 'Café', quantity: '2', unitPrice: '1.500,50' },
      { id: '2', name: 'Tostado', quantity: '1', unitPrice: '3.200' },
    ];

    expect(calculateItemsSum(draft)).toBe(6201);
    expect(serializeDraftItems(draft)).toEqual([
      { name: 'Café', quantity: 2, unitPrice: '1500.50' },
      { name: 'Tostado', quantity: 1, unitPrice: '3200.00' },
    ]);
  });

  it('permite expandir, agregar un ítem y sincronizar el total del gasto', async () => {
    const onChange = jest.fn();
    const onSyncTotal = jest.fn();
    const items: DraftExpenseItem[] = [
      { id: '1', name: 'Pizza', quantity: '1', unitPrice: '12.000' },
    ];

    await render(
      <ExpenseItemsEditor
        items={items}
        onChange={onChange}
        currencySymbol="$"
        expenseTotal={10000}
        onSyncTotal={onSyncTotal}
      />,
    );

    expect(screen.getByText('Desglose de ítems (1)')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('expense-items-sync-total'));
    expect(onSyncTotal).toHaveBeenCalledWith(12000);

    await fireEvent.press(screen.getByTestId('expense-items-add-button'));
    expect(onChange).toHaveBeenCalledWith(
      expect.arrayContaining([
        items[0],
        expect.objectContaining({ name: '', quantity: '1', unitPrice: '' }),
      ]),
    );
  });
});
