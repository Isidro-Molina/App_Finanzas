import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {
  Globe,
  MapPin,
  Landmark,
  Check,
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  Coins,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { RegionCode, CurrencyCode, useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { Spinner } from '../../components/Spinner';

interface RegionOption {
  code: RegionCode;
  title: string;
  subtitle: string;
  defaultCurrencies: CurrencyCode[];
  banks: string[];
  aliasLabel: string;
  aliasPlaceholder: string;
}

export const REGION_OPTIONS: RegionOption[] = [
  {
    code: 'AR',
    title: 'Argentina',
    subtitle: 'Billeteras locales (Mercado Pago, bancos), Alias/CVU y cotizaciones del dólar',
    defaultCurrencies: ['ARS', 'USD', 'EUR'],
    banks: ['Mercado Pago', 'Galicia', 'Santander', 'BBVA', 'Brubank', 'Ualá', 'MODO', 'Otro'],
    aliasLabel: 'Alias, CVU o CBU (opcional)',
    aliasPlaceholder: 'Ej: mi.alias.mp o 00000031000...',
  },
  {
    code: 'LATAM',
    title: 'Otro país de Latinoamérica',
    subtitle: 'Monedas regionales y cobros simplificados en grupos compartidos',
    defaultCurrencies: ['ARS', 'USD', 'BRL'],
    banks: ['Mercado Pago', 'Nubank', 'Banco local', 'Otro'],
    aliasLabel: 'Alias, cuenta o Pix (opcional)',
    aliasPlaceholder: 'Ej: tu cuenta o alias para transferencias',
  },
  {
    code: 'GLOBAL',
    title: 'Estados Unidos / Europa',
    subtitle: 'Vista internacional enfocada en USD y EUR sin cotizaciones locales argentinas',
    defaultCurrencies: ['USD', 'EUR', 'ARS'],
    banks: ['Revolut', 'Wise', 'Zelle', 'Banco local', 'Otro'],
    aliasLabel: 'IBAN, usuario o cuenta (opcional)',
    aliasPlaceholder: 'Ej: @usuario o IBAN para recibir pagos',
  },
];

export const OnboardingScreen: React.FC = () => {
  const { user, setUserData } = useAuth();
  const { colors, isDark } = useTheme();
  const { showAlert } = useDialog();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [regionCode, setRegionCode] = useState<RegionCode>(user?.regionCode ?? 'AR');
  const [selectedBank, setSelectedBank] = useState<string>(user?.paymentBank ?? '');
  const [customBank, setCustomBank] = useState<string>('');
  const [paymentAlias, setPaymentAlias] = useState<string>(user?.paymentAlias ?? '');
  const [saving, setSaving] = useState(false);

  const regionConfig =
    REGION_OPTIONS.find((r) => r.code === regionCode) ?? REGION_OPTIONS[0];

  const resolvedBank =
    selectedBank === 'Otro' ? customBank.trim() : selectedBank.trim();

  const handleSelectRegion = (code: RegionCode) => {
    setRegionCode(code);
    const nextConfig = REGION_OPTIONS.find((r) => r.code === code);
    if (selectedBank && nextConfig && !nextConfig.banks.includes(selectedBank)) {
      setSelectedBank('');
      setCustomBank('');
    }
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      const response = await apiClient.patch('/users/me/onboarding', {
        regionCode,
        paymentBank: resolvedBank || null,
        paymentAlias: paymentAlias.trim() || null,
        visibleCurrencies: regionConfig.defaultCurrencies,
      });
      await setUserData(response.data);
    } catch (e: any) {
      const msg = e.response?.data?.message || 'No pudimos guardar tu configuración inicial.';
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
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0.2 : 0.04,
    shadowRadius: 12,
    elevation: 2,
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Top progress header */}
      <View style={{ paddingHorizontal: 20, paddingTop: 60, paddingBottom: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          {step > 1 ? (
            <TouchableOpacity
              onPress={() => setStep((s) => (s === 3 ? 2 : 1))}
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: colors.bgCard,
                borderWidth: 1,
                borderColor: colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ArrowLeft size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 36, height: 36 }} />
          )}

          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.textMuted }}>
            Paso {step} de 3
          </Text>
          <View style={{ width: 36 }} />
        </View>

        {/* Progress bars */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[1, 2, 3].map((idx) => (
            <View
              key={idx}
              style={{
                flex: 1,
                height: 5,
                borderRadius: 99,
                backgroundColor: idx <= step ? colors.brand : colors.borderSubtle,
              }}
            />
          ))}
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, flexGrow: 1 }}
      >
        {step === 1 && (
          <View style={{ gap: 14 }}>
            <View style={{ marginBottom: 6 }}>
              <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 24, color: colors.textPrimary, marginBottom: 6 }}>
                Hola{user?.name ? `, ${user.name.split(' ')[0]}` : ''}
              </Text>
              <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>
                Elegí tu región para adaptar las monedas visibles, cotizaciones y opciones de cobro en grupos.
              </Text>
            </View>

            {REGION_OPTIONS.map((opt) => {
              const selected = regionCode === opt.code;
              const Icon = opt.code === 'AR' ? MapPin : Globe;
              return (
                <TouchableOpacity
                  key={opt.code}
                  activeOpacity={0.75}
                  onPress={() => handleSelectRegion(opt.code)}
                  style={{
                    ...cardStyle,
                    borderWidth: 1.5,
                    borderColor: selected ? colors.brand : colors.border,
                    backgroundColor: selected ? colors.brandLight : colors.bgCard,
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      backgroundColor: selected ? colors.brand : colors.bgSubtle,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginTop: 2,
                    }}
                  >
                    <Icon size={20} color={selected ? '#fff' : colors.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 16, color: colors.textPrimary, marginBottom: 4 }}>
                      {opt.title}
                    </Text>
                    <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textSecondary, lineHeight: 18 }}>
                      {opt.subtitle}
                    </Text>
                  </View>
                  {selected && (
                    <View
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        backgroundColor: colors.brand,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Check size={14} color="#fff" />
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              onPress={() => setStep(2)}
              activeOpacity={0.8}
              style={{
                marginTop: 12,
                backgroundColor: colors.brand,
                borderRadius: 14,
                paddingVertical: 16,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: '#fff' }}>
                Continuar
              </Text>
              <ArrowRight size={17} color="#fff" />
            </TouchableOpacity>
          </View>
        )}

        {step === 2 && (
          <View style={{ gap: 16 }}>
            <View>
              <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 22, color: colors.textPrimary, marginBottom: 6 }}>
                Tus datos para cobrar en grupos
              </Text>
              <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>
                Si cargás tu billetera o alias, tus amigos van a poder copiártelo con un toque cuando te deban plata.
              </Text>
            </View>

            {/* Bank / Wallet chips */}
            <View style={cardStyle}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Landmark size={16} color={colors.brand} />
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Banco o billetera principal
                </Text>
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {regionConfig.banks.map((bank) => {
                  const selected = selectedBank === bank;
                  return (
                    <TouchableOpacity
                      key={bank}
                      onPress={() => setSelectedBank(selected ? '' : bank)}
                      style={{
                        paddingHorizontal: 13,
                        paddingVertical: 8,
                        borderRadius: 10,
                        borderWidth: 1.5,
                        borderColor: selected ? colors.brand : colors.border,
                        backgroundColor: selected ? colors.brandLight : colors.bgInput,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: selected ? 'Inter_600SemiBold' : 'Inter_400Regular',
                          fontSize: 13,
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
                <TextInput
                  value={customBank}
                  onChangeText={setCustomBank}
                  placeholder="Nombre del banco o billetera"
                  placeholderTextColor={colors.textMuted}
                  maxLength={60}
                  style={{
                    marginTop: 12,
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
              )}
            </View>

            {/* Alias / CVU input */}
            <View style={cardStyle}>
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
                {regionConfig.aliasLabel}
              </Text>
              <TextInput
                value={paymentAlias}
                onChangeText={setPaymentAlias}
                placeholder={regionConfig.aliasPlaceholder}
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={80}
                style={{
                  borderWidth: 1.5,
                  borderColor: colors.border,
                  borderRadius: 12,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  fontFamily: 'Inter_500Medium',
                  fontSize: 15,
                  color: colors.textPrimary,
                  backgroundColor: colors.bgInput,
                }}
              />
            </View>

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
              }}
            >
              <ShieldCheck size={18} color={colors.brand} style={{ marginTop: 1 }} />
              <Text style={{ flex: 1, fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted, lineHeight: 18 }}>
                Solo los miembros activos de tus grupos pueden ver tu alias o entidad al saldar una deuda. Podés editarlo o borrarlo en cualquier momento desde Ajustes.
              </Text>
            </View>

            <View style={{ gap: 10, marginTop: 4 }}>
              <TouchableOpacity
                onPress={() => setStep(3)}
                activeOpacity={0.8}
                style={{
                  backgroundColor: colors.brand,
                  borderRadius: 14,
                  paddingVertical: 16,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: '#fff' }}>
                  Continuar
                </Text>
                <ArrowRight size={17} color="#fff" />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setSelectedBank('');
                  setCustomBank('');
                  setPaymentAlias('');
                  setStep(3);
                }}
                style={{
                  paddingVertical: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 14, color: colors.textMuted }}>
                  Omitir por ahora
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {step === 3 && (
          <View style={{ gap: 16 }}>
            <View>
              <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 22, color: colors.textPrimary, marginBottom: 6 }}>
                Todo listo para empezar
              </Text>
              <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>
                Revisá tu configuración inicial. Vas a poder modificar cualquiera de estas opciones desde Ajustes.
              </Text>
            </View>

            <View style={{ ...cardStyle, gap: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.brandLight, alignItems: 'center', justifyContent: 'center' }}>
                  <Globe size={18} color={colors.brand} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted }}>
                    Región
                  </Text>
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: colors.textPrimary }}>
                    {regionConfig.title}
                  </Text>
                </View>
              </View>

              <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.brandLight, alignItems: 'center', justifyContent: 'center' }}>
                  <Coins size={18} color={colors.brand} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted }}>
                    Monedas visibles iniciales
                  </Text>
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: colors.textPrimary }}>
                    {regionConfig.defaultCurrencies.join(' · ')}
                  </Text>
                </View>
              </View>

              <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.brandLight, alignItems: 'center', justifyContent: 'center' }}>
                  <Landmark size={18} color={colors.brand} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted }}>
                    Datos de cobro
                  </Text>
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: colors.textPrimary }}>
                    {resolvedBank || paymentAlias.trim()
                      ? [resolvedBank, paymentAlias.trim()].filter(Boolean).join(' · ')
                      : 'Sin configurar por ahora'}
                  </Text>
                </View>
              </View>
            </View>

            <TouchableOpacity
              onPress={handleFinish}
              disabled={saving}
              activeOpacity={0.8}
              style={{
                marginTop: 8,
                backgroundColor: colors.brand,
                borderRadius: 14,
                paddingVertical: 16,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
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
                    Comenzar
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};
