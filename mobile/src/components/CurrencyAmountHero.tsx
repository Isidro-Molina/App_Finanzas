import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
  Pressable,
  ScrollView,
} from 'react-native';
import { Check, ChevronDown, RefreshCw, X } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { formatAmountInput } from '../utils/amountInput';
import { formatCurrency } from '../utils/currency';
import {
  ExchangeRateItem,
  RateOptionCode,
  RateOptionMeta,
  formatForeignAmount,
} from '../utils/exchangeRates';

interface CurrencyAmountHeroProps {
  amount: string;
  onChangeAmount: (value: string) => void;
  rateOption: RateOptionCode;
  activeRateMeta: RateOptionMeta;
  visibleRateOptions: RateOptionMeta[];
  ratesMap: Record<string, ExchangeRateItem>;
  loadingRates: boolean;
  onSelectRateOption: (code: RateOptionCode) => void;
  onRefreshRate: () => void;
  inputInArs: boolean;
  onChangeInputInArs: (inArs: boolean) => void;
  customRate: string;
  onChangeCustomRate: (value: string) => void;
  convertedArsAmount: number;
  convertedForeignAmount: number;
  equivalentArsLabel?: string;
  amountColor?: string;
  autoFocusAmount?: boolean;
  disabled?: boolean;
  topSlot?: React.ReactNode;
  containerStyle?: object;
}

export const CurrencyAmountHero: React.FC<CurrencyAmountHeroProps> = ({
  amount,
  onChangeAmount,
  rateOption,
  activeRateMeta,
  visibleRateOptions,
  ratesMap,
  loadingRates,
  onSelectRateOption,
  onRefreshRate,
  inputInArs,
  onChangeInputInArs,
  customRate,
  onChangeCustomRate,
  convertedArsAmount,
  convertedForeignAmount,
  equivalentArsLabel = 'Equivalente en Pesos (ARS)',
  amountColor,
  autoFocusAmount = false,
  disabled = false,
  topSlot,
  containerStyle,
}) => {
  const { colors, isDark } = useTheme();
  const [pickerOpen, setPickerOpen] = useState(false);

  const isForeign = rateOption !== 'ARS';
  const canSwitchCurrency = visibleRateOptions.length > 1;
  const displayPrefix = isForeign && !inputInArs ? activeRateMeta.symbol : '$';
  const pillLabel = isForeign
    ? `${activeRateMeta.currency} · ${activeRateMeta.shortLabel}`
    : 'ARS · Pesos';

  return (
    <View
      style={[
        {
          backgroundColor: colors.bgCard,
          borderRadius: 22,
          paddingHorizontal: 18,
          paddingTop: 16,
          paddingBottom: 18,
          borderWidth: 1,
          borderColor: colors.borderSubtle,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: isDark ? 0.22 : 0.04,
          shadowRadius: 16,
          elevation: 2,
        },
        containerStyle,
      ]}
    >
      {topSlot ? <View style={{ marginBottom: 14 }}>{topSlot}</View> : null}

      {/* Compact currency pill centered above hero amount */}
      <View style={{ alignItems: 'center', marginBottom: 8 }}>
        <TouchableOpacity
          testID="currency-selector-trigger"
          disabled={!canSwitchCurrency || disabled}
          onPress={() => setPickerOpen(true)}
          activeOpacity={0.75}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: 999,
            backgroundColor: isForeign ? colors.brandLight : colors.bgInput,
            borderWidth: 1,
            borderColor: isForeign ? `${colors.brand}45` : colors.border,
          }}
        >
          <Text
            style={{
              fontFamily: 'Inter_600SemiBold',
              fontSize: 12,
              color: isForeign ? colors.brand : colors.textSecondary,
            }}
          >
            {pillLabel}
          </Text>
          {canSwitchCurrency && (
            <ChevronDown
              size={14}
              color={isForeign ? colors.brand : colors.textMuted}
            />
          )}
        </TouchableOpacity>
      </View>

      {/* Large clean hero amount input */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.bgInput,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 16,
          paddingHorizontal: 16,
          height: 62,
          overflow: 'hidden',
        }}
      >
        <Text
          style={{
            fontFamily: 'Outfit_700Bold',
            fontSize: displayPrefix.length > 1 ? 18 : 24,
            color: colors.textMuted,
            marginRight: 10,
          }}
        >
          {displayPrefix}
        </Text>
        <TextInput
          testID="amount-hero-input"
          value={amount}
          onChangeText={(text) => onChangeAmount(formatAmountInput(text))}
          editable={!disabled}
          placeholder="0,00"
          placeholderTextColor={colors.textMuted}
          keyboardType="decimal-pad"
          autoFocus={autoFocusAmount}
          style={{
            flex: 1,
            fontFamily: 'Outfit_800ExtraBold',
            fontVariant: ['tabular-nums'],
            fontSize: 34,
            letterSpacing: -0.6,
            color: amountColor || colors.textPrimary,
            textAlign: 'right',
            paddingVertical: 0,
            paddingHorizontal: 0,
          }}
        />
      </View>

      {/* Compact exchange-rate strip ONLY when foreign currency is active */}
      {isForeign && (
        <View
          testID="foreign-currency-conversion-box"
          style={{
            marginTop: 14,
            padding: 12,
            borderRadius: 14,
            backgroundColor: colors.bgInput,
            borderWidth: 1,
            borderColor: `${colors.brand}28`,
            gap: 10,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            {/* Input mode switch: foreign vs ARS */}
            <View
              style={{
                flexDirection: 'row',
                backgroundColor: colors.bgCard,
                borderRadius: 9,
                padding: 2,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <TouchableOpacity
                testID="input-mode-foreign"
                disabled={disabled}
                onPress={() => onChangeInputInArs(false)}
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 7,
                  backgroundColor: !inputInArs ? colors.brand : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: !inputInArs ? '#fff' : colors.textMuted,
                  }}
                >
                  En {activeRateMeta.currency}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="input-mode-ars"
                disabled={disabled}
                onPress={() => onChangeInputInArs(true)}
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 7,
                  backgroundColor: inputInArs ? colors.brand : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: inputInArs ? '#fff' : colors.textMuted,
                  }}
                >
                  En ARS
                </Text>
              </TouchableOpacity>
            </View>

            {/* Editable exchange rate */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 11,
                  color: colors.textMuted,
                }}
              >
                TC
              </Text>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: colors.bgCard,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: 8,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 12,
                    color: colors.textMuted,
                    marginRight: 2,
                  }}
                >
                  $
                </Text>
                <TextInput
                  testID="exchange-rate-input"
                  value={customRate}
                  onChangeText={(text) =>
                    onChangeCustomRate(formatAmountInput(text))
                  }
                  editable={!disabled}
                  keyboardType="decimal-pad"
                  placeholder={loadingRates ? '...' : '0'}
                  placeholderTextColor={colors.textMuted}
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontVariant: ['tabular-nums'],
                    fontSize: 12,
                    color: colors.textPrimary,
                    minWidth: 50,
                    textAlign: 'right',
                    padding: 0,
                  }}
                />
              </View>
              <TouchableOpacity
                disabled={disabled}
                onPress={onRefreshRate}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Actualizar cotización"
              >
                <RefreshCw size={13} color={colors.brand} />
              </TouchableOpacity>
            </View>
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: colors.borderSubtle,
            }}
          >
            <Text
              style={{
                fontFamily: 'Inter_500Medium',
                fontSize: 12,
                color: colors.textMuted,
              }}
            >
              {inputInArs
                ? `Equivalente en ${activeRateMeta.currency}`
                : equivalentArsLabel}
            </Text>
            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontVariant: ['tabular-nums'],
                fontSize: 14,
                color: colors.brand,
              }}
            >
              {inputInArs
                ? formatForeignAmount(
                    convertedForeignAmount,
                    activeRateMeta.currency,
                  )
                : formatCurrency(convertedArsAmount)}
            </Text>
          </View>
        </View>
      )}

      {/* Currency / Exchange rate picker modal */}
      <Modal
        visible={pickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerOpen(false)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            justifyContent: 'flex-end',
          }}
          onPress={() => setPickerOpen(false)}
        >
          <Pressable
            onPress={() => {}}
            style={{
              backgroundColor: colors.bgCard,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingTop: 18,
              paddingHorizontal: 20,
              paddingBottom: 34,
              maxHeight: '72%',
            }}
          >
            <View
              style={{
                width: 36,
                height: 4,
                borderRadius: 99,
                backgroundColor: colors.border,
                alignSelf: 'center',
                marginBottom: 14,
              }}
            />

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <View>
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 18,
                    color: colors.textPrimary,
                  }}
                >
                  Moneda y cotización
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 12,
                    color: colors.textMuted,
                    marginTop: 2,
                  }}
                >
                  Los totales del mes se consolidan en pesos (ARS)
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setPickerOpen(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  backgroundColor: colors.bgInput,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ gap: 8 }}>
                {visibleRateOptions.map((opt) => {
                  const isSelected = opt.code === rateOption;
                  const liveQuote =
                    opt.code !== 'ARS' ? ratesMap[opt.code]?.sell : null;

                  return (
                    <TouchableOpacity
                      key={opt.code}
                      testID={`currency-option-${opt.code}`}
                      onPress={() => {
                        onSelectRateOption(opt.code);
                        setPickerOpen(false);
                      }}
                      activeOpacity={0.75}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 14,
                        paddingVertical: 12,
                        borderRadius: 14,
                        borderWidth: 1.5,
                        borderColor: isSelected ? colors.brand : colors.border,
                        backgroundColor: isSelected
                          ? colors.brandLight
                          : colors.bgInput,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                        <View
                          style={{
                            minWidth: 46,
                            paddingHorizontal: 8,
                            paddingVertical: 5,
                            borderRadius: 9,
                            backgroundColor: isSelected
                              ? colors.brand
                              : colors.bgCard,
                            borderWidth: 1,
                            borderColor: isSelected
                              ? colors.brand
                              : colors.border,
                            alignItems: 'center',
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: 'Outfit_700Bold',
                              fontSize: 12,
                              color: isSelected ? '#fff' : colors.textPrimary,
                            }}
                          >
                            {opt.currency}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 14,
                              color: isSelected
                                ? colors.brand
                                : colors.textPrimary,
                            }}
                            numberOfLines={1}
                          >
                            {opt.shortLabel}
                          </Text>
                          <Text
                            style={{
                              fontFamily: 'Inter_400Regular',
                              fontSize: 11,
                              color: colors.textMuted,
                            }}
                            numberOfLines={1}
                          >
                            {opt.code === 'ARS'
                              ? 'Moneda local sin conversión'
                              : liveQuote
                                ? `Cotización actual: $${Math.round(liveQuote).toLocaleString('es-AR')}`
                                : opt.label}
                          </Text>
                        </View>
                      </View>

                      {isSelected && <Check size={18} color={colors.brand} />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};
