import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ArrowLeft, Check, Coins, Lock } from 'lucide-react-native';
import apiClient from '../../api/client';
import { CurrencyCode, useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { Spinner } from '../../components/Spinner';
import {
  FREE_MAX_VISIBLE_CURRENCIES,
  SUPPORTED_CURRENCIES,
} from '../../utils/exchangeRates';

export const VisibleCurrenciesScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user, setUserData } = useAuth();
  const { colors, isDark } = useTheme();
  const { showAlert, toast } = useDialog();

  const initialList: CurrencyCode[] =
    user?.visibleCurrencies && user.visibleCurrencies.length > 0
      ? user.visibleCurrencies
      : ['ARS', 'USD', 'EUR'];

  const [selected, setSelected] = useState<CurrencyCode[]>(initialList);
  const [saving, setSaving] = useState(false);

  // Preparado para Bloque 2 (SubscriptionContext.isPro)
  const isPro = false;
  const maxAllowed = isPro ? SUPPORTED_CURRENCIES.length : FREE_MAX_VISIBLE_CURRENCIES;

  const toggleCurrency = async (code: CurrencyCode) => {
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
      await showAlert({
        title: 'Límite del Plan Gratis',
        message: `En el plan Gratis podés elegir hasta ${FREE_MAX_VISIBLE_CURRENCIES} monedas visibles al mismo tiempo. Desactivá una moneda para habilitar ${code}, o activá todas con Pro o Plan Viaje.`,
        icon: <Lock size={22} color={colors.brand} />,
      });
      return;
    }

    setSelected((prev) => [...prev, code]);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const response = await apiClient.patch('/users/me', {
        visibleCurrencies: selected,
      });
      await setUserData(response.data);
      toast('Monedas visibles actualizadas');
      navigation.goBack();
    } catch (e: any) {
      const msg = e.response?.data?.message || 'Error al guardar las monedas visibles.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 52, paddingBottom: 16, gap: 12 }}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            backgroundColor: colors.bgCard,
            borderWidth: 1,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ArrowLeft size={18} color={colors.textSecondary} />
        </TouchableOpacity>
        <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 20, color: colors.textPrimary, flex: 1 }}>
          Monedas visibles
        </Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
        {/* Plan info card */}
        <View
          style={{
            backgroundColor: colors.bgCard,
            borderRadius: 16,
            padding: 16,
            borderWidth: 1,
            borderColor: `${colors.brand}30`,
            marginBottom: 16,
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
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.textPrimary, marginBottom: 2 }}>
              {selected.length} de {maxAllowed} monedas activas {!isPro ? '(Plan Gratis)' : '(Plan Pro)'}
            </Text>
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted, lineHeight: 17 }}>
              Elegí qué monedas querés ver al cargar gastos personales y grupales. Con Pro o Plan Viaje podrás activar todas a la vez.
            </Text>
          </View>
        </View>

        {/* Currency list */}
        <View
          style={{
            backgroundColor: colors.bgCard,
            borderRadius: 18,
            overflow: 'hidden',
            marginBottom: 20,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: isDark ? 0.2 : 0.04,
            shadowRadius: 16,
            elevation: 2,
          }}
        >
          {SUPPORTED_CURRENCIES.map((currency, idx) => {
            const isActive = selected.includes(currency.code);
            const isLockedByLimit = !isActive && !isPro && selected.length >= maxAllowed;

            return (
              <TouchableOpacity
                key={currency.code}
                activeOpacity={0.75}
                onPress={() => toggleCurrency(currency.code)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 15,
                  paddingHorizontal: 16,
                  borderBottomWidth: idx < SUPPORTED_CURRENCIES.length - 1 ? 1 : 0,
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
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 14, color: colors.textPrimary }}>
                    {currency.name}
                  </Text>
                  <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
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
          })}
        </View>

        <TouchableOpacity
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.8}
          style={{
            backgroundColor: colors.brand,
            borderRadius: 14,
            paddingVertical: 16,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 8,
            opacity: saving ? 0.8 : 1,
          }}
        >
          {saving ? (
            <Spinner size={18} color="#fff" />
          ) : (
            <>
              <Check size={18} color="#fff" />
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: '#fff' }}>
                Guardar monedas
              </Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};
