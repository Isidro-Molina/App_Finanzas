import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { ChevronDown, ChevronUp, List, Plus, Trash2, Check } from 'lucide-react-native';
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
  return rawItems.map((it, idx) => ({
    id: it.id || `item-${idx + 1}-${Date.now()}`,
    name: it.name || '',
    quantity: formatNumberToAmountInput(Number(it.quantity ?? 1)),
    unitPrice: formatNumberToAmountInput(Number(it.unitPrice ?? 0)),
  }));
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
  const sumMatches = !hasItems || Math.abs(itemsSum - expenseTotal) <= 0.05;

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
    field: 'name' | 'quantity' | 'unitPrice',
    value: string,
  ) => {
    const nextValue =
      field === 'name' ? value : formatAmountInput(value);
    onChange(
      items.map((it) => (it.id === id ? { ...it, [field]: nextValue } : it)),
    );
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
              Desglose de ítems {hasItems ? `(${items.length})` : '(opcional)'}
            </Text>
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 11,
                color: colors.textMuted,
              }}
            >
              {hasItems
                ? `Subtotal desglosado: ${currencySymbol} ${formatNumberToAmountInput(itemsSum)}`
                : 'Detallá productos o conceptos individuales'}
            </Text>
          </View>
        </View>
        {expanded ? (
          <ChevronUp size={18} color={colors.textMuted} />
        ) : (
          <ChevronDown size={18} color={colors.textMuted} />
        )}
      </TouchableOpacity>

      {expanded && (
        <View style={{ marginTop: 14, gap: 10 }}>
          {items.map((item, idx) => {
            const qty = parseAmountInput(item.quantity || '1');
            const unit = parseAmountInput(item.unitPrice || '0');
            const rowTotal = qty > 0 && unit > 0 ? +(qty * unit).toFixed(2) : 0;

            return (
              <View
                key={item.id}
                testID={`expense-item-row-${idx}`}
                style={{
                  backgroundColor: colors.bgInput,
                  borderRadius: 12,
                  padding: 10,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput
                    testID={`expense-item-name-${idx}`}
                    value={item.name}
                    onChangeText={(text) => handleUpdate(item.id, 'name', text)}
                    placeholder={`Ítem #${idx + 1} (ej: Café, Pan, Gaseosa)`}
                    placeholderTextColor={colors.textMuted}
                    maxLength={120}
                    style={{
                      flex: 1,
                      fontFamily: 'Inter_500Medium',
                      fontSize: 13,
                      color: colors.textPrimary,
                      backgroundColor: colors.bgCard,
                      borderWidth: 1,
                      borderColor: colors.border,
                      borderRadius: 9,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                    }}
                  />
                  <TouchableOpacity
                    testID={`expense-item-remove-${idx}`}
                    onPress={() => handleRemove(item.id)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 9,
                      backgroundColor: '#FEF2F2',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Trash2 size={15} color="#EF4444" />
                  </TouchableOpacity>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ width: 72 }}>
                    <Text
                      style={{
                        fontFamily: 'Inter_500Medium',
                        fontSize: 10,
                        color: colors.textMuted,
                        marginBottom: 3,
                      }}
                    >
                      Cant.
                    </Text>
                    <TextInput
                      testID={`expense-item-qty-${idx}`}
                      value={item.quantity}
                      onChangeText={(text) =>
                        handleUpdate(item.id, 'quantity', text)
                      }
                      keyboardType="decimal-pad"
                      placeholder="1"
                      placeholderTextColor={colors.textMuted}
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 13,
                        color: colors.textPrimary,
                        backgroundColor: colors.bgCard,
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: 9,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        textAlign: 'center',
                      }}
                    />
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: 'Inter_500Medium',
                        fontSize: 10,
                        color: colors.textMuted,
                        marginBottom: 3,
                      }}
                    >
                      Precio unitario ({currencySymbol})
                    </Text>
                    <TextInput
                      testID={`expense-item-price-${idx}`}
                      value={item.unitPrice}
                      onChangeText={(text) =>
                        handleUpdate(item.id, 'unitPrice', text)
                      }
                      keyboardType="decimal-pad"
                      placeholder="0,00"
                      placeholderTextColor={colors.textMuted}
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 13,
                        color: colors.textPrimary,
                        backgroundColor: colors.bgCard,
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: 9,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        textAlign: 'right',
                      }}
                    />
                  </View>

                  <View style={{ alignItems: 'flex-end', minWidth: 74 }}>
                    <Text
                      style={{
                        fontFamily: 'Inter_500Medium',
                        fontSize: 10,
                        color: colors.textMuted,
                        marginBottom: 3,
                      }}
                    >
                      Subtotal
                    </Text>
                    <Text
                      style={{
                        fontFamily: 'Outfit_700Bold',
                        fontSize: 13,
                        color: colors.brand,
                      }}
                    >
                      {currencySymbol} {formatNumberToAmountInput(rowTotal)}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}

          <TouchableOpacity
            testID="expense-items-add-button"
            onPress={handleAddItem}
            activeOpacity={0.8}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 10,
              borderRadius: 10,
              borderWidth: 1.5,
              borderStyle: 'dashed',
              borderColor: `${colors.brand}60`,
              backgroundColor: colors.brandLight,
            }}
          >
            <Plus size={15} color={colors.brand} />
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

          {hasItems && (
            <View
              style={{
                marginTop: 2,
                padding: 10,
                borderRadius: 10,
                backgroundColor: sumMatches ? '#ECFDF5' : '#FEF3C7',
                borderWidth: 1,
                borderColor: sumMatches ? '#A7F3D0' : '#FCD34D',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 12,
                    color: sumMatches ? '#065F46' : '#92400E',
                  }}
                >
                  {sumMatches
                    ? 'El desglose coincide con el total'
                    : `Suma ítems: ${currencySymbol} ${formatNumberToAmountInput(itemsSum)}`}
                </Text>
                {!sumMatches && (
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 11,
                      color: '#92400E',
                    }}
                  >
                    El total del gasto debe coincidir con los ítems.
                  </Text>
                )}
              </View>

              {sumMatches ? (
                <Check size={16} color="#059669" />
              ) : (
                itemsSum > 0 && (
                  <TouchableOpacity
                    testID="expense-items-sync-total"
                    onPress={() => onSyncTotal(itemsSum)}
                    style={{
                      backgroundColor: '#D97706',
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 11,
                        color: '#FFFFFF',
                      }}
                    >
                      Usar total
                    </Text>
                  </TouchableOpacity>
                )
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
};
