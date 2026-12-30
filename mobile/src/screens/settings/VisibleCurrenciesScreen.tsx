import React, { useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ArrowLeft, Check, Coins, Lock } from 'lucide-react-native';
import apiClient from '../../api/client';
import { CurrencyCode, useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import { Spinner } from '../../components/Spinner';
import { extractPlanLimitFeature } from '../../utils/billingErrors';
import {
  CurrencyOptionMeta,
  FREE_MAX_VISIBLE_CURRENCIES,
  SUPPORTED_CURRENCIES,
} from '../../utils/exchangeRates';

const normalizeSelectionKey = (codes: CurrencyCode[]) =>
  Array.from(new Set(codes)).sort().join(',');

export const VisibleCurrenciesScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user, setUserData } = useAuth();
  const { colors, isDark } = useTheme();
  const { showAlert, toast } = useDialog();
  const { isPro, openPaywall, refreshStatus } = useSubscription();
  const insets = useSafeInsetsSafe();

  const initialList: CurrencyCode[] = useMemo(
    () =>
      user?.visibleCurrencies && user.visibleCurrencies.length > 0
        ? user.visibleCurrencies
        : ['ARS', 'USD', 'EUR'],
    [user?.visibleCurrencies],
  );

  const sortedCurrencies = useMemo(
    () =>
      [...SUPPORTED_CURRENCIES].sort((a, b) => a.code.localeCompare(b.code)),
    [],
  );

  const [selected, setSelected] = useState<CurrencyCode[]>(initialList);
  const [saving, setSaving] = useState(false);

  const maxAllowed = isPro
    ? SUPPORTED_CURRENCIES.length
    : FREE_MAX_VISIBLE_CURRENCIES;

  const hasChanges = useMemo(
    () => normalizeSelectionKey(selected) !== normalizeSelectionKey(initialList),
    [selected, initialList],
  );

  const activeCurrencies = useMemo(
    () => sortedCurrencies.filter((c) => initialList.includes(c.code)),
    [sortedCurrencies, initialList],
  );

  const availableCurrencies = useMemo(
    () => sortedCurrencies.filter((c) => !initialList.includes(c.code)),
    [sortedCurrencies, initialList],
  );

  const toggleCurrency = (code: CurrencyCode) => {
    if (saving) return;
    const isActive = selected.includes(code);
    if (isActive) {
      if (selected.length <= 1) {
        toast('Debés mantener al menos una moneda visible');
        return;
      }
      setSelected((prev) => prev.filter((c) => c !== code));
      return;
    }

    if (!isPro && selected.length >= maxAllowed) {
      openPaywall('currencies');
      return;
    }

    setSelected((prev) => [...prev, code]);
  };

  const handleSave = async () => {
    if (saving || !hasChanges) return;
    setSaving(true);
    try {
      const response = await apiClient.patch('/users/me', {
        visibleCurrencies: selected,
      });
      await setUserData(response.data);
      void refreshStatus();
      toast('Monedas visibles actualizadas');
      navigation.goBack();
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        openPaywall(limitFeature);
        return;
      }
      const msg =
        e.response?.data?.message || 'Error al guardar las monedas visibles.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setSaving(false);
    }
  };

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 18,
    overflow: 'hidden' as const,
    marginBottom: 18,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0.2 : 0.04,
    shadowRadius: 16,
    elevation: 2,
  };

  const renderCurrencyRow = (
    currency: CurrencyOptionMeta,
    idx: number,
    total: number,
  ) => {
    const isActive = selected.includes(currency.code);
    const isLockedByLimit =
      !isActive && !isPro && selected.length >= maxAllowed;

    return (
      <TouchableOpacity
        key={currency.code}
        testID={`currency-row-${currency.code}`}
        activeOpacity={0.75}
        disabled={saving}
        onPress={() => toggleCurrency(currency.code)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: 15,
          paddingHorizontal: 16,
          borderBottomWidth: idx < total - 1 ? 1 : 0,
          borderBottomColor: colors.borderSubtle,
          gap: 12,
          opacity: isLockedByLimit ? 0.72 : 1,
        }}
      >
        <View
          style={{
            width: 44,
            height: 36,
            borderRadius: 10,
            backgroundColor: isActive ? colors.brandLight : colors.bgInput,
            borderWidth: 1,
            borderColor: isActive ? `${colors.brand}40` : colors.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            style={{
              fontFamily: 'Outfit_700Bold',
              fontSize: 12,
              color: isActive ? colors.brand : colors.textSecondary,
            }}
          >
            {currency.code}
          </Text>
        </View>

        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontFamily: 'Inter_600SemiBold',
              fontSize: 14,
              color: colors.textPrimary,
            }}
          >
            {currency.name}
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              color: colors.textMuted,
              marginTop: 2,
            }}
          >
            {currency.description}
          </Text>
        </View>

        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: 8,
            backgroundColor: isActive ? colors.brand : colors.bgInput,
            borderWidth: isActive ? 0 : 1.5,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {isActive ? (
            <Check size={14} color="#fff" />
          ) : isLockedByLimit ? (
            <Lock size={12} color={colors.textMuted} />
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: Math.max(insets.top + 10, 44),
          paddingBottom: 16,
          gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          disabled={saving}
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            backgroundColor: colors.bgCard,
            borderWidth: 1,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: saving ? 0.5 : 1,
          }}
        >
          <ArrowLeft size={18} color={colors.textSecondary} />
        </TouchableOpacity>
        <Text
          style={{
            fontFamily: 'Outfit_700Bold',
            fontSize: 20,
            color: colors.textPrimary,
            flex: 1,
          }}
        >
          Monedas visibles
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: hasChanges ? 112 : 40,
        }}
      >
        {/* Plan info card */}
        <View
          style={{
            backgroundColor: colors.bgCard,
            borderRadius: 16,
            padding: 16,
            borderWidth: 1,
            borderColor: `${colors.brand}30`,
            marginBottom: 18,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              backgroundColor: colors.brandLight,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Coins size={19} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 13,
                color: colors.textPrimary,
                marginBottom: 2,
              }}
            >
              {selected.length} de {maxAllowed} monedas activas{' '}
              {!isPro ? '(Plan Gratis)' : '(Plan Pro)'}
            </Text>
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 12,
                color: colors.textMuted,
                lineHeight: 17,
              }}
            >
              Elegí qué monedas querés ver al cargar gastos personales y
              grupales. Con Pro o Plan Viaje podrás activar todas a la vez.
            </Text>
          </View>
        </View>

        {/* Sección 1: Monedas activas (ordenadas alfabéticamente) */}
        <Text
          style={{
            fontFamily: 'Inter_600SemiBold',
            fontSize: 11,
            color: colors.textMuted,
            textTransform: 'uppercase',
            letterSpacing: 0.8,
            marginBottom: 8,
            paddingHorizontal: 4,
          }}
        >
          Monedas activas
        </Text>
        <View testID="active-currencies-section" style={cardStyle}>
          {activeCurrencies.map((currency, idx) =>
            renderCurrencyRow(currency, idx, activeCurrencies.length),
          )}
        </View>

        {/* Sección 2: Monedas para elegir (ordenadas alfabéticamente) */}
        {availableCurrencies.length > 0 && (
          <>
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.8,
                marginBottom: 8,
                paddingHorizontal: 4,
              }}
            >
              Monedas para elegir
            </Text>
            <View testID="available-currencies-section" style={cardStyle}>
              {availableCurrencies.map((currency, idx) =>
                renderCurrencyRow(currency, idx, availableCurrencies.length),
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Botón flotante inferior que aparece apenas hay cambios */}
      {hasChanges && (
        <View
          testID="visible-currencies-save-popup"
          style={{
            position: 'absolute',
            left: 36,
            right: 36,
            bottom: Platform.OS === 'ios' ? 28 : 18,
          }}
        >
          <TouchableOpacity
            testID="save-visible-currencies-button"
            onPress={() => void handleSave()}
            disabled={saving}
            activeOpacity={0.85}
            style={{
              backgroundColor: colors.brand,
              borderRadius: 14,
              paddingVertical: 13,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 7,
              opacity: saving ? 0.85 : 1,
              shadowColor: colors.brand,
              shadowOffset: { width: 0, height: 6 },
              shadowOpacity: isDark ? 0.45 : 0.35,
              shadowRadius: 14,
              elevation: 8,
            }}
          >
            {saving ? (
              <Spinner size={16} color="#fff" />
            ) : (
              <>
                <Check size={16} color="#fff" />
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 14,
                    color: '#fff',
                  }}
                >
                  Guardar cambios
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};
