import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Linking,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import * as Clipboard from 'expo-clipboard';
import {
  ArrowLeft,
  Copy,
  ExternalLink,
  CheckCircle2,
  Landmark,
  AlertCircle,
  Lock,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { Spinner } from '../../components/Spinner';
import { formatCurrency } from '../../utils/currency';
import { CurrencyCode, formatForeignAmount, getRateMeta } from '../../utils/exchangeRates';
import { awaitGroupDetailRefresh } from '../../utils/syncEvents';
import {
  getDebtorBankOptions,
  getUserPaymentMethods,
  PaymentMethod,
} from '../../utils/paymentApps';

export interface SettleSplitRef {
  expenseId: string;
  splitId: string;
  description: string;
  amountOwed: number;
  currency?: CurrencyCode;
  exchangeRate?: number | null;
  rateType?: string | null;
}

export interface SettleDebtParams {
  groupId: string;
  groupName?: string;
  strictPayments?: boolean;
  creditor: {
    id: string;
    name: string;
    paymentAlias?: string | null;
    paymentBank?: string | null;
    paymentMethods?: PaymentMethod[];
  };
  amountArs: number;
  splits: SettleSplitRef[];
}

export const MP_REDIRECT_DELAY_MS = 800;

export const SettleDebtScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const params = route.params as SettleDebtParams;
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const { showAlert, toast } = useDialog();
  const insets = useSafeInsetsSafe();
  const submittingPaidRef = useRef(false);

  const { groupId, groupName, strictPayments = false, creditor, amountArs, splits = [] } = params;

  const singleSplit = splits.length === 1 ? splits[0] : null;
  const expCurrency = (singleSplit?.currency || 'ARS') as CurrencyCode;
  const expRate = Number(singleSplit?.exchangeRate) || 0;
  const isForeignSingle = Boolean(singleSplit && expCurrency !== 'ARS' && expRate > 0);
  const foreignAmount = isForeignSingle ? Number((amountArs / expRate).toFixed(2)) : 0;

  const [payCurrency, setPayCurrency] = useState<CurrencyCode>(
    isForeignSingle ? expCurrency : 'ARS',
  );

  // Cuentas del acreedor (puede tener 0, 1 o varias)
  const creditorAccounts = useMemo(
    () =>
      getUserPaymentMethods(creditor).filter((m) => m.alias.trim().length > 0),
    [creditor],
  );

  const pickInitialCreditorAccountId = () => {
    if (creditorAccounts.length === 0) return null;
    const currencyMatch = creditorAccounts.find((m) => m.currency === payCurrency);
    if (currencyMatch) return currencyMatch.id;
    const defaultAcc = creditorAccounts.find((m) => m.isDefault);
    return (defaultAcc ?? creditorAccounts[0]).id;
  };

  const [selectedCreditorAccountId, setSelectedCreditorAccountId] = useState<string | null>(
    pickInitialCreditorAccountId,
  );

  // Si cambia la moneda elegida (ej. ARS vs USD), priorizar la cuenta del acreedor para esa moneda
  useEffect(() => {
    if (creditorAccounts.length <= 1) return;
    const exactMatch = creditorAccounts.find((m) => m.currency === payCurrency);
    if (exactMatch) {
      setSelectedCreditorAccountId(exactMatch.id);
    }
  }, [payCurrency, creditorAccounts]);

  const activeCreditorAccount =
    creditorAccounts.find((m) => m.id === selectedCreditorAccountId) ??
    creditorAccounts[0] ??
    null;

  // Banco/billetera del usuario actual (deudor) para abrir su app habitual
  const debtorBankOptions = useMemo(() => getDebtorBankOptions(user), [user]);
  const [selectedDebtorBankIdx, setSelectedDebtorBankIdx] = useState(0);
  const activeDebtorBank =
    debtorBankOptions[selectedDebtorBankIdx] ?? debtorBankOptions[0] ?? null;

  const [openingBankApp, setOpeningBankApp] = useState(false);
  const [markingPaid, setMarkingPaid] = useState(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const hasAlias = Boolean(activeCreditorAccount && activeCreditorAccount.alias.trim().length > 0);
  const cleanAlias = activeCreditorAccount?.alias.trim() ?? '';

  const isPayingForeign = isForeignSingle && payCurrency !== 'ARS';
  const displayedAmount = isPayingForeign
    ? formatForeignAmount(foreignAmount, payCurrency)
    : formatCurrency(amountArs);
  const numericAmountToCopy = isPayingForeign
    ? foreignAmount.toFixed(2)
    : Number(amountArs).toFixed(2);

  const handleCopyAliasOnly = async () => {
    if (!hasAlias) return;
    await Clipboard.setStringAsync(cleanAlias);
    toast('Alias copiado al portapapeles');
  };

  const handleCopyAmount = async () => {
    await Clipboard.setStringAsync(numericAmountToCopy);
    toast('Monto copiado al portapapeles');
  };

  const handleCopyAliasAndOpenBankApp = async () => {
    if (!hasAlias || openingBankApp) return;

    if (!activeDebtorBank?.schemeUrl) {
      await Clipboard.setStringAsync(cleanAlias);
      toast(
        activeDebtorBank?.label
          ? `Alias copiado — abrilo desde ${activeDebtorBank.label} para transferir`
          : 'Alias copiado al portapapeles',
        { durationMs: 2400 },
      );
      return;
    }

    const bankLabel = activeDebtorBank.label;
    const schemeUrl = activeDebtorBank.schemeUrl;

    setOpeningBankApp(true);
    try {
      await Clipboard.setStringAsync(cleanAlias);
      toast(`Alias copiado — redirigiendo a ${bankLabel}...`, { durationMs: 2400 });

      redirectTimerRef.current = setTimeout(async () => {
        redirectTimerRef.current = null;
        try {
          await Linking.openURL(schemeUrl);
        } catch {
          await showAlert({
            title: `No se pudo abrir ${bankLabel}`,
            message:
              'El alias quedó copiado en tu portapapeles para que puedas transferir desde tu banco o billetera habitual.',
          });
        } finally {
          setOpeningBankApp(false);
        }
      }, MP_REDIRECT_DELAY_MS);
    } catch {
      setOpeningBankApp(false);
      await showAlert({
        title: 'No se pudo copiar el alias',
        message: 'Intentá copiarlo manualmente desde la tarjeta de datos de cobro.',
      });
    }
  };

  const handleMarkAsPaid = async () => {
    if (splits.length === 0 || strictPayments || submittingPaidRef.current) return;
    submittingPaidRef.current = true;
    setMarkingPaid(true);
    let anyMarked = false;
    try {
      for (const split of splits) {
        const splitIsForeign =
          split.currency && split.currency !== 'ARS' && Number(split.exchangeRate) > 0;
        const chosenCurrency =
          splits.length === 1 && splitIsForeign
            ? payCurrency
            : splitIsForeign
              ? split.currency
              : 'ARS';
        await apiClient.patch(
          `/groups/${groupId}/expenses/${split.expenseId}/splits/${split.splitId}/toggle-paid`,
          { paidCurrency: chosenCurrency },
        );
        anyMarked = true;
      }
      await awaitGroupDetailRefresh(groupId);
      toast('Pago registrado correctamente');
      navigation.goBack();
    } catch (e: any) {
      if (anyMarked) {
        await awaitGroupDetailRefresh(groupId).catch(() => {});
      }
      const msg = e.response?.data?.message || 'No se pudo marcar el pago.';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      submittingPaidRef.current = false;
      setMarkingPaid(false);
    }
  };

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0.2 : 0.04,
    shadowRadius: 16,
    elevation: 2,
  };

  const primaryTransferLabel = activeDebtorBank?.schemeUrl
    ? `Copiar Alias y abrir ${activeDebtorBank.label}`
    : activeDebtorBank?.label
      ? `Copiar Alias para ${activeDebtorBank.label}`
      : 'Copiar Alias';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: Math.max(insets.top + 10, 44), paddingBottom: 16, gap: 12 }}>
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
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 20, color: colors.textPrimary }}>
            Saldar deuda
          </Text>
          {groupName ? (
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted }}>
              {groupName}
            </Text>
          ) : null}
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
        {/* Amount & Creditor summary */}
        <View style={cardStyle}>
          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 }}>
            Le transferís a
          </Text>
          <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 20, color: colors.textPrimary, marginBottom: 4 }}>
            {creditor.name}
          </Text>
          <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textSecondary, marginBottom: 16 }}>
            {singleSplit
              ? singleSplit.description
              : splits.length > 1
                ? `${splits.length} gastos pendientes en este grupo`
                : 'Transferencia sugerida para saldar el grupo'}
          </Text>

          {isForeignSingle && (
            <View style={{ marginBottom: 14 }}>
              <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 12, color: colors.textMuted, marginBottom: 8 }}>
                Moneda del pago ({getRateMeta(singleSplit?.rateType, expCurrency).badge} · TC ${Math.round(expRate).toLocaleString('es-AR')})
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  onPress={() => setPayCurrency('ARS')}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 10,
                    borderWidth: 1.5,
                    borderColor: payCurrency === 'ARS' ? colors.brand : colors.border,
                    backgroundColor: payCurrency === 'ARS' ? colors.brandLight : colors.bgInput,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: payCurrency === 'ARS' ? colors.brand : colors.textSecondary }}>
                    En ARS ({formatCurrency(amountArs)})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setPayCurrency(expCurrency)}
                  style={{
                    flex: 1,
                    paddingVertical: 10,
                    borderRadius: 10,
                    borderWidth: 1.5,
                    borderColor: payCurrency === expCurrency ? colors.brand : colors.border,
                    backgroundColor: payCurrency === expCurrency ? colors.brandLight : colors.bgInput,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: payCurrency === expCurrency ? colors.brand : colors.textSecondary }}>
                    En {expCurrency} ({formatForeignAmount(foreignAmount, expCurrency)})
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          <View
            style={{
              backgroundColor: colors.bgInput,
              borderRadius: 14,
              padding: 16,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              alignItems: 'center',
            }}
          >
            <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 12, color: colors.textMuted, marginBottom: 4 }}>
              Monto exacto a transferir
            </Text>
            <Text style={{ fontFamily: 'Outfit_800ExtraBold', fontSize: 32, color: colors.brand }}>
              {displayedAmount}
            </Text>
          </View>
        </View>

        {/* Creditor alias / bank info (supports multiple accounts) */}
        <View style={cardStyle}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Landmark size={16} color={colors.brand} />
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Datos de cobro de {creditor.name}
            </Text>
          </View>

          {hasAlias && activeCreditorAccount ? (
            <View style={{ gap: 10 }}>
              {/* Selector si el acreedor tiene mas de una cuenta */}
              {creditorAccounts.length > 1 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {creditorAccounts.map((acc) => {
                    const selected = acc.id === activeCreditorAccount.id;
                    const suffix =
                      acc.currency && acc.currency !== 'ALL'
                        ? ` (${acc.currency})`
                        : '';
                    return (
                      <TouchableOpacity
                        key={acc.id}
                        onPress={() => setSelectedCreditorAccountId(acc.id)}
                        style={{
                          paddingHorizontal: 11,
                          paddingVertical: 6,
                          borderRadius: 9,
                          borderWidth: 1.5,
                          borderColor: selected ? colors.brand : colors.border,
                          backgroundColor: selected ? colors.brandLight : colors.bgInput,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: selected ? 'Inter_600SemiBold' : 'Inter_400Regular',
                            fontSize: 12,
                            color: selected ? colors.brand : colors.textSecondary,
                          }}
                        >
                          {(acc.bank || 'Cuenta') + suffix}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {creditorAccounts.length === 1 && activeCreditorAccount.bank ? (
                <View style={{ alignSelf: 'flex-start', backgroundColor: colors.brandLight, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 }}>
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.brand }}>
                    {activeCreditorAccount.bank}
                    {activeCreditorAccount.currency && activeCreditorAccount.currency !== 'ALL'
                      ? ` · ${activeCreditorAccount.currency}`
                      : ''}
                  </Text>
                </View>
              ) : null}

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: colors.bgInput,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.border,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  gap: 10,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 11, color: colors.textMuted, marginBottom: 2 }}>
                    Alias / CVU / CBU
                  </Text>
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: colors.textPrimary }} selectable>
                    {cleanAlias}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={handleCopyAliasOnly}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    borderRadius: 9,
                    backgroundColor: colors.brandLight,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Copy size={13} color={colors.brand} />
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.brand }}>
                    Copiar
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 10,
                backgroundColor: colors.bgInput,
                borderRadius: 12,
                padding: 14,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
              }}
            >
              <AlertCircle size={18} color="#D97706" style={{ marginTop: 1 }} />
              <Text style={{ flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textSecondary, lineHeight: 19 }}>
                {creditor.name} todavía no cargó su Alias o CVU en la app. Podés pedirle sus datos para transferir y marcar el pago manualmente abajo.
              </Text>
            </View>
          )}
        </View>

        {/* Transfer action buttons (dynamic based on debtor's configured bank/wallet) */}
        <View style={{ gap: 10, marginBottom: 16 }}>
          {hasAlias && debtorBankOptions.length > 1 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 12, color: colors.textMuted, marginRight: 2 }}>
                Transferir desde:
              </Text>
              {debtorBankOptions.map((bankOpt, idx) => {
                const selected = idx === selectedDebtorBankIdx;
                return (
                  <TouchableOpacity
                    key={`${bankOpt.label}-${idx}`}
                    onPress={() => setSelectedDebtorBankIdx(idx)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: selected ? colors.brand : colors.border,
                      backgroundColor: selected ? colors.brandLight : colors.bgCard,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: selected ? 'Inter_600SemiBold' : 'Inter_400Regular',
                        fontSize: 12,
                        color: selected ? colors.brand : colors.textSecondary,
                      }}
                    >
                      {bankOpt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {hasAlias && (
            <TouchableOpacity
              onPress={handleCopyAliasAndOpenBankApp}
              disabled={openingBankApp}
              activeOpacity={0.8}
              style={{
                backgroundColor: colors.brand,
                borderRadius: 14,
                paddingVertical: 16,
                paddingHorizontal: 16,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                opacity: openingBankApp ? 0.8 : 1,
              }}
            >
              {openingBankApp ? (
                <Spinner size={18} color="#fff" />
              ) : (
                <>
                  <ExternalLink size={17} color="#fff" />
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: '#fff' }}>
                    {primaryTransferLabel}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={handleCopyAmount}
            activeOpacity={0.75}
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 14,
              paddingVertical: 14,
              borderWidth: 1.5,
              borderColor: colors.border,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            <Copy size={16} color={colors.textPrimary} />
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 14, color: colors.textPrimary }}>
              Copiar monto
            </Text>
          </TouchableOpacity>
        </View>

        {/* Confirm payment */}
        {strictPayments ? (
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 16,
              padding: 16,
              borderWidth: 1,
              borderColor: colors.border,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <Lock size={17} color={colors.textMuted} style={{ marginTop: 1 }} />
              <Text style={{ flex: 1, fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textSecondary, lineHeight: 19 }}>
                Este grupo tiene el modo estricto activado: una vez que transfieras, {creditor.name} confirmará el cobro desde el gasto.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={{
                backgroundColor: colors.bgInput,
                borderRadius: 12,
                paddingVertical: 12,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 14, color: colors.textPrimary }}>
                Volver al grupo
              </Text>
            </TouchableOpacity>
          </View>
        ) : splits.length > 0 ? (
          <TouchableOpacity
            onPress={handleMarkAsPaid}
            disabled={markingPaid}
            activeOpacity={0.8}
            style={{
              backgroundColor: '#059669',
              borderRadius: 14,
              paddingVertical: 16,
              paddingHorizontal: 16,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              opacity: markingPaid ? 0.8 : 1,
            }}
          >
            {markingPaid ? (
              <Spinner size={18} color="#fff" />
            ) : (
              <>
                <CheckCircle2 size={18} color="#fff" />
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: '#fff' }}>
                  Ya transferí — Marcar como pagado
                </Text>
              </>
            )}
          </TouchableOpacity>
        ) : (
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 16,
              padding: 16,
              borderWidth: 1,
              borderColor: colors.border,
              gap: 10,
            }}
          >
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textSecondary, lineHeight: 19 }}>
              Esta transferencia surge de la simplificación de varios gastos del grupo. Una vez transferido, marcá tus gastos pendientes en la pestaña Gastos.
            </Text>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={{
                backgroundColor: colors.brandLight,
                borderRadius: 12,
                paddingVertical: 12,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 14, color: colors.brand }}>
                Volver al grupo
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
};
