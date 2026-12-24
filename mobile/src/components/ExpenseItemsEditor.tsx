import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { ChevronDown, ChevronUp, List, Plus, Trash2 } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import {
  formatAmountInput,
  parseAmountInput,
  formatNumberToAmountInput,
} from '../utils/amountInput';

export interface DraftExpenseItem {
  id: string;
  name: string;
  quantity: string;
  unitPrice: string;
}

export interface SerializedExpenseItem {
  name: string;
  quantity: number;
  unitPrice: string;
}

export function calculateItemsSum(items: DraftExpenseItem[]): number {
  const sum = items.reduce((acc, item) => {
    const qty = parseAmountInput(item.quantity || '1');
    const unit = parseAmountInput(item.unitPrice || '0');
    if (qty > 0 && unit > 0) {
      return acc + qty * unit;
    }
    return acc;
  }, 0);
  return +sum.toFixed(2);
}

export function serializeDraftItems(
  items: DraftExpenseItem[],
): SerializedExpenseItem[] {
  return items
    .map((item) => {
      const name = item.name.trim();
      const qty = parseAmountInput(item.quantity || '1');
      const unit = parseAmountInput(item.unitPrice || '0');
      return {
        name,
        quantity: qty > 0 ? +qty.toFixed(2) : 1,
        unitPrice: unit.toFixed(2),
        _unitNum: unit,
      };
    })
    .filter((item) => item.name.length > 0 && item._unitNum > 0)
    .map(({ name, quantity, unitPrice }) => ({ name, quantity, unitPrice }));
}

export function mapApiItemsToDraft(
  rawItems?: Array<{
    id?: string;
    name: string;
    quantity?: string | number;
    unitPrice: string | number;
  }>,
): DraftExpenseItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];
  return rawItems.map((it, idx) => {
    const qty = Number(it.quantity ?? 1);
    const unit = Number(it.unitPrice ?? 0);
    const total = qty > 1 ? +(qty * unit).toFixed(2) : unit;
    return {
      id: it.id || `item-${idx + 1}-${Date.now()}`,
      name: qty > 1 ? `${qty}x ${it.name || ''}`.trim() : it.name || '',
      quantity: '1',
      unitPrice: formatNumberToAmountInput(total),
    };
  });
}

interface ExpenseItemsEditorProps {
  items: DraftExpenseItem[];
  onChange: (items: DraftExpenseItem[]) => void;
  currencySymbol: string;
  expenseTotal: number;
  onSyncTotal: (itemsSum: number) => void;
  containerStyle?: object;
}

export const ExpenseItemsEditor: React.FC<ExpenseItemsEditorProps> = ({
  items,
  onChange,
  currencySymbol,
  expenseTotal,
  onSyncTotal,
  containerStyle,
}) => {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(items.length > 0);

  const itemsSum = calculateItemsSum(items);
  const hasItems = items.length > 0;
  const hasExpenseTotal = expenseTotal > 0;
  const diff = +(expenseTotal - itemsSum).toFixed(2);

  const handleAddItem = () => {
    setExpanded(true);
    onChange([
      ...items,
      {
        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        quantity: '1',
        unitPrice: '',
      },
    ]);
  };

  const handleUpdate = (
    id: string,
    field: 'name' | 'unitPrice',
    value: string,
  ) => {
    const nextValue = field === 'name' ? value : formatAmountInput(value);
    const nextItems = items.map((it) =>
      it.id === id ? { ...it, [field]: nextValue, quantity: '1' } : it,
    );
    onChange(nextItems);

    // Solo autocompletar el monto principal si todavía estaba vacío (nunca pisar un monto ya ingresado)
    if (field === 'unitPrice' && !hasExpenseTotal) {
      const nextSum = calculateItemsSum(nextItems);
      if (nextSum > 0) {
        onSyncTotal(nextSum);
      }
    }
  };

  const handleRemove = (id: string) => {
    onChange(items.filter((it) => it.id !== id));
  };

  return (
    <View style={containerStyle}>
      <TouchableOpacity
        testID="expense-items-toggle"
        activeOpacity={0.75}
        onPress={() => setExpanded((prev) => !prev)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <List size={16} color={colors.brand} />
          <View>
            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontSize: 14,
                color: colors.textPrimary,
              }}
            >
              {hasItems ? `Desglose de ítems · ${items.length}` : 'Desglose de ítems'}
            </Text>
            {!expanded && (
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 11,
                  color: colors.textMuted,
                }}
              >
                Detallá qué incluía este gasto
              </Text>
            )}
          </View>
        </View>
        {expanded ? (
          <ChevronUp size={18} color={colors.textMuted} />
        ) : (
          <ChevronDown size={18} color={colors.textMuted} />
        )}
      </TouchableOpacity>

      {expanded && (
        <View style={{ marginTop: 12, gap: 8 }}>
          {items.map((item, idx) => (
            <View
              key={item.id}
              testID={`expense-item-row-${idx}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
            >
              <TextInput
                testID={`expense-item-name-${idx}`}
                value={item.name}
                onChangeText={(text) => handleUpdate(item.id, 'name', text)}
                placeholder={`Ítem ${idx + 1}`}
                placeholderTextColor={colors.textMuted}
                maxLength={120}
                style={{
                  flex: 1,
                  fontFamily: 'Inter_500Medium',
                  fontSize: 13,
                  color: colors.textPrimary,
                  backgroundColor: colors.bgInput,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 9,
                }}
              />

              <View
                style={{
                  width: 112,
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: colors.bgInput,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 9,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_500Medium',
                    fontSize: 12,
                    color: colors.textMuted,
                    marginRight: 4,
                  }}
                >
                  {currencySymbol}
                </Text>
                <TextInput
                  testID={`expense-item-price-${idx}`}
                  value={item.unitPrice}
                  onChangeText={(text) =>
                    handleUpdate(item.id, 'unitPrice', text)
                  }
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  style={{
                    flex: 1,
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 13,
                    color: colors.textPrimary,
                    textAlign: 'right',
                    padding: 0,
                  }}
                />
              </View>

              <TouchableOpacity
                testID={`expense-item-remove-${idx}`}
                onPress={() => handleRemove(item.id)}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                style={{
                  width: 30,
                  height: 36,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Trash2 size={15} color="#EF4444" />
              </TouchableOpacity>
            </View>
          ))}

          <TouchableOpacity
            testID="expense-items-add-button"
            onPress={handleAddItem}
            activeOpacity={0.8}
            style={{
              marginTop: 2,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 9,
              borderRadius: 10,
              borderWidth: 1.5,
              borderStyle: 'dashed',
              borderColor: `${colors.brand}55`,
              backgroundColor: colors.brandLight,
            }}
          >
            <Plus size={14} color={colors.brand} />
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 12,
                color: colors.brand,
              }}
            >
              Agregar ítem
            </Text>
          </TouchableOpacity>

          {hasItems && itemsSum > 0 && hasExpenseTotal && (
            <View
              style={{
                marginTop: 2,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 4,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 11,
                  color: Math.abs(diff) <= 0.05 ? '#059669' : colors.textMuted,
                }}
              >
                {Math.abs(diff) <= 0.05
                  ? 'Desglose completo'
                  : diff > 0
                    ? `Detallado: ${currencySymbol} ${formatNumberToAmountInput(itemsSum)} · Sin detallar: ${currencySymbol} ${formatNumberToAmountInput(diff)}`
                    : `Los ítems suman ${currencySymbol} ${formatNumberToAmountInput(itemsSum)}`}
              </Text>

              {diff < -0.05 && (
                <TouchableOpacity
                  testID="expense-items-sync-total"
                  onPress={() => onSyncTotal(itemsSum)}
                >
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 11,
                      color: colors.brand,
                    }}
                  >
                    Usar como total
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
};
