import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  ArrowLeft,
  Globe,
  Landmark,
  ShieldCheck,
  Check,
  Plus,
  Trash2,
  Star,
  Pencil,
  X,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { RegionCode, useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import { Spinner } from '../../components/Spinner';
import { REGION_OPTIONS } from '../onboarding/OnboardingScreen';
import {
  getUserPaymentMethods,
  PaymentMethod,
  PaymentMethodCurrency,
} from '../../utils/paymentApps';

const MAX_PAYMENT_METHODS = 5;

const EXTRA_AR_BANKS = [
  'Mercado Pago',
  'Galicia',
  'Santander',
  'BBVA',
  'Brubank',
  'Ualá',
  'MODO',
  'Naranja X',
  'Personal Pay',
  'Otro',
];

const ACCOUNT_CURRENCIES: Array<{ code: PaymentMethodCurrency; label: string }> = [
  { code: 'ALL', label: 'Cualquiera' },
  { code: 'ARS', label: 'ARS' },
  { code: 'USD', label: 'USD' },
  { code: 'EUR', label: 'EUR' },
  { code: 'BRL', label: 'BRL' },
];

export const PaymentSettingsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user, setUserData } = useAuth();
  const { colors, isDark } = useTheme();
  const { showAlert, toast } = useDialog();
  const insets = useSafeInsetsSafe();

  const initialRegion: RegionCode = user?.regionCode ?? 'AR';
  const initialMethods = getUserPaymentMethods(user);

  const [regionCode, setRegionCode] = useState<RegionCode>(initialRegion);
  const [methods, setMethods] = useState<PaymentMethod[]>(initialMethods);

  // Formulario para agregar o editar una cuenta
  const [formOpen, setFormOpen] = useState<boolean>(initialMethods.length === 0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedBank, setSelectedBank] = useState<string>('');
  const [customBank, setCustomBank] = useState<string>('');
  const [aliasInput, setAliasInput] = useState<string>('');
  const [accountCurrency, setAccountCurrency] = useState<PaymentMethodCurrency>('ALL');

  const [saving, setSaving] = useState(false);

  const regionConfig =
    REGION_OPTIONS.find((r) => r.code === regionCode) ?? REGION_OPTIONS[0];
  const bankChips = regionCode === 'AR' ? EXTRA_AR_BANKS : regionConfig.banks;

  const resolvedBank =
    selectedBank === 'Otro' ? customBank.trim() : selectedBank.trim();

  const resetForm = () => {
    setEditingId(null);
    setSelectedBank('');
    setCustomBank('');
    setAliasInput('');
    setAccountCurrency('ALL');
  };

  const openAddForm = () => {
    resetForm();
    setFormOpen(true);
  };

  const openEditForm = (item: PaymentMethod) => {
    setEditingId(item.id);
    if (bankChips.includes(item.bank)) {
      setSelectedBank(item.bank);
      setCustomBank('');
    } else if (item.bank) {
      setSelectedBank('Otro');
      setCustomBank(item.bank);
    } else {
      setSelectedBank('');
      setCustomBank('');
    }
    setAliasInput(item.alias);
    setAccountCurrency(item.currency ?? 'ALL');
    setFormOpen(true);
  };

  const handleConfirmAccount = async () => {
    const cleanAlias = aliasInput.trim();
    if (!resolvedBank) {
      await showAlert({
        title: 'Banco o billetera requerido',
        message: 'Elegí un banco o billetera para esta cuenta.',
      });
      return;
    }
    if (!cleanAlias) {
      await showAlert({
        title: 'Alias o CVU requerido',
        message: 'Ingresá el Alias, CVU, CBU o cuenta para recibir transferencias.',
      });
      return;
    }

    if (editingId) {
      setMethods((prev) =>
        prev.map((m) =>
          m.id === editingId
            ? { ...m, bank: resolvedBank, alias: cleanAlias, currency: accountCurrency }
            : m,
        ),
      );
    } else {
      if (methods.length >= MAX_PAYMENT_METHODS) {
        await showAlert({
          title: 'Límite alcanzado',
          message: `Podés guardar hasta ${MAX_PAYMENT_METHODS} cuentas de cobro.`,
        });
        return;
      }
      const nextItem: PaymentMethod = {
        id: `local-${Date.now()}`,
        bank: resolvedBank,
        alias: cleanAlias,
        currency: accountCurrency,
        isDefault: methods.length === 0,
      };
      setMethods((prev) => [...prev, nextItem]);
    }

    resetForm();
    setFormOpen(false);
  };

  const handleSetDefault = (id: string) => {
    setMethods((prev) =>
      prev.map((m) => ({ ...m, isDefault: m.id === id })),
    );
  };

  const handleDeleteAccount = (id: string) => {
    setMethods((prev) => {
      const remaining = prev.filter((m) => m.id !== id);
      if (remaining.length > 0 && !remaining.some((m) => m.isDefault)) {
        remaining[0] = { ...remaining[0], isDefault: true };
      }
      return remaining;
    });
    if (editingId === id) {
      resetForm();
      setFormOpen(false);
    }
  };

  const handleSaveAll = async () => {
    // Si el usuario completo el formulario y toco directo Guardar cambios sin tocar "Agregar cuenta"
    let finalMethods = methods;
    if (formOpen && resolvedBank && aliasInput.trim()) {
      if (editingId) {
        finalMethods = methods.map((m) =>
          m.id === editingId
            ? {
                ...m,
                bank: resolvedBank,
                alias: aliasInput.trim(),
                currency: accountCurrency,
              }
            : m,
        );
      } else if (methods.length < MAX_PAYMENT_METHODS) {
        finalMethods = [
          ...methods,
          {
            id: `local-${Date.now()}`,
            bank: resolvedBank,
            alias: aliasInput.trim(),
            currency: accountCurrency,
            isDefault: methods.length === 0,
          },
        ];
      }
    }

    setSaving(true);
    try {
      const response = await apiClient.patch('/users/me', {
        regionCode,
        paymentMethods: finalMethods.map((m) => ({
          ...(m.id.startsWith('local-') ? {} : { id: m.id }),
          bank: m.bank,
          alias: m.alias,
          currency: m.currency ?? 'ALL',
          isDefault: Boolean(m.isDefault),
        })),
      });
      await setUserData(response.data);
      toast('Datos de cobro y región actualizados');
      navigation.goBack();
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'Error al guardar los datos de cobro.';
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
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0.2 : 0.04,
    shadowRadius: 16,
    elevation: 2,
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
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
        <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 20, color: colors.textPrimary, flex: 1 }}>
          Datos de cobro y región
        </Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>
        {/* Region */}
        <View style={cardStyle}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Globe size={16} color={colors.brand} />
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Región
            </Text>
          </View>
          <View style={{ gap: 8 }}>
            {REGION_OPTIONS.map((opt) => {
              const selected = regionCode === opt.code;
              return (
                <TouchableOpacity
                  key={opt.code}
                  onPress={() => setRegionCode(opt.code)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    borderRadius: 12,
                    borderWidth: 1.5,
                    borderColor: selected ? colors.brand : colors.border,
                    backgroundColor: selected ? colors.brandLight : colors.bgInput,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: selected ? 'Inter_600SemiBold' : 'Inter_500Medium',
                      fontSize: 14,
                      color: selected ? colors.brand : colors.textPrimary,
                    }}
                  >
                    {opt.title}
                  </Text>
                  {selected && <Check size={16} color={colors.brand} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Saved payment accounts */}
        <View style={cardStyle}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Landmark size={16} color={colors.brand} />
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Tus cuentas ({methods.length}/{MAX_PAYMENT_METHODS})
              </Text>
            </View>
            {!formOpen && methods.length < MAX_PAYMENT_METHODS && (
              <TouchableOpacity
                onPress={openAddForm}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: colors.brandLight,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                }}
              >
                <Plus size={13} color={colors.brand} />
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.brand }}>
                  Agregar
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {methods.length === 0 ? (
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textMuted, lineHeight: 19 }}>
              Todavía no agregaste ninguna cuenta. Tu cuenta principal también se usa para abrir tu billetera o banco al saldar deudas.
            </Text>
          ) : (
            <View style={{ gap: 10 }}>
              {methods.map((item) => (
                <View
                  key={item.id}
                  style={{
                    backgroundColor: colors.bgInput,
                    borderRadius: 14,
                    padding: 13,
                    borderWidth: 1.5,
                    borderColor: item.isDefault ? colors.brand : colors.border,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flex: 1 }}>
                      <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 14, color: colors.textPrimary }}>
                        {item.bank || 'Sin entidad'}
                      </Text>
                      {item.isDefault && (
                        <View style={{ backgroundColor: colors.brandLight, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 10, color: colors.brand }}>
                            Principal
                          </Text>
                        </View>
                      )}
                      {item.currency && item.currency !== 'ALL' && (
                        <View style={{ backgroundColor: colors.bgCard, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 10, color: colors.textSecondary }}>
                            {item.currency}
                          </Text>
                        </View>
                      )}
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      {!item.isDefault && (
                        <TouchableOpacity
                          onPress={() => handleSetDefault(item.id)}
                          accessibilityLabel="Marcar como principal"
                          style={{ padding: 6, borderRadius: 8, backgroundColor: colors.bgCard }}
                        >
                          <Star size={14} color={colors.textMuted} />
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        onPress={() => openEditForm(item)}
                        accessibilityLabel="Editar cuenta"
                        style={{ padding: 6, borderRadius: 8, backgroundColor: colors.bgCard }}
                      >
                        <Pencil size={14} color={colors.brand} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleDeleteAccount(item.id)}
                        accessibilityLabel="Eliminar cuenta"
                        style={{ padding: 6, borderRadius: 8, backgroundColor: isDark ? '#EF444420' : '#FEF2F2' }}
                      >
                        <Trash2 size={14} color="#EF4444" />
                      </TouchableOpacity>
                    </View>
                  </View>

                  <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 13, color: colors.textSecondary }} selectable>
                    {item.alias}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Add / Edit account form */}
        {formOpen && (
          <View style={cardStyle}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 15, color: colors.textPrimary }}>
                {editingId ? 'Editar cuenta' : 'Nueva cuenta de cobro'}
              </Text>
              {methods.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    resetForm();
                    setFormOpen(false);
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 9,
                    backgroundColor: colors.bgInput,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={16} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
              Banco o billetera
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              {bankChips.map((bank) => {
                const selected = selectedBank === bank;
                return (
                  <TouchableOpacity
                    key={bank}
                    onPress={() => setSelectedBank(selected ? '' : bank)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 10,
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
                      {bank}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {selectedBank === 'Otro' && (
              <View style={{ marginBottom: 12 }}>
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 }}>
                  Nombre del banco o billetera
                </Text>
                <TextInput
                  value={customBank}
                  onChangeText={setCustomBank}
                  maxLength={60}
                  style={{
                    borderWidth: 1.5,
                    borderColor: colors.border,
                    borderRadius: 12,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    fontFamily: 'Inter_400Regular',
                    fontSize: 14,
                    color: colors.textPrimary,
                    backgroundColor: colors.bgInput,
                  }}
                />
              </View>
            )}

            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
              {regionConfig.aliasLabel.replace(' (opcional)', '')}
            </Text>
            <TextInput
              value={aliasInput}
              onChangeText={setAliasInput}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={80}
              style={{
                marginBottom: 14,
                borderWidth: 1.5,
                borderColor: colors.border,
                borderRadius: 12,
                paddingHorizontal: 14,
                paddingVertical: 11,
                fontFamily: 'Inter_500Medium',
                fontSize: 14,
                color: colors.textPrimary,
                backgroundColor: colors.bgInput,
              }}
            />

            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
              Moneda de esta cuenta
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {ACCOUNT_CURRENCIES.map((cur) => {
                const selected = accountCurrency === cur.code;
                return (
                  <TouchableOpacity
                    key={cur.code}
                    onPress={() => setAccountCurrency(cur.code)}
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
                      {cur.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              onPress={handleConfirmAccount}
              style={{
                backgroundColor: colors.brandLight,
                borderWidth: 1,
                borderColor: `${colors.brand}40`,
                borderRadius: 12,
                paddingVertical: 12,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.brand }}>
                {editingId ? 'Aplicar cambios a la cuenta' : 'Agregar cuenta a la lista'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Privacy note */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 10,
            backgroundColor: colors.bgCard,
            borderRadius: 14,
            padding: 14,
            borderWidth: 1,
            borderColor: colors.borderSubtle,
            marginBottom: 20,
          }}
        >
          <ShieldCheck size={18} color={colors.brand} style={{ marginTop: 1 }} />
          <Text style={{ flex: 1, fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted, lineHeight: 18 }}>
            Tus cuentas solo se muestran a los miembros activos de tus grupos cuando tienen que transferirte. Tu cuenta principal define qué banco o billetera se abre al saldar tus deudas.
          </Text>
        </View>

        <TouchableOpacity
          onPress={handleSaveAll}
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
                Guardar cambios
              </Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};
