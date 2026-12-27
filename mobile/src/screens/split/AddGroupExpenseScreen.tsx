import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Users,
  Check,
  X,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useDialog } from '../../context/DialogContext';
import { useCategories } from '../../context/CategoriesContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { extractPlanLimitFeature } from '../../utils/billingErrors';
import { formatCurrency } from '../../utils/currency';
import { Spinner } from '../../components/Spinner';
import { CurrencyAmountHero } from '../../components/CurrencyAmountHero';
import {
  DraftExpenseItem,
  ExpenseItemsEditor,
  serializeDraftItems,
} from '../../components/ExpenseItemsEditor';
import { awaitGroupDetailRefresh } from '../../utils/syncEvents';
import { getCategoryColor } from '../../utils/categoryColors';
import {
  formatAmountInput,
  parseAmountInput,
  formatNumberToAmountInput,
} from '../../utils/amountInput';
import {
  RateOptionCode,
  ExchangeRateItem,
  fetchExchangeRates,
  getRateMeta,
  getVisibleRateOptions,
} from '../../utils/exchangeRates';
import { formatShortDateChip } from '../../utils/transactionDisplay';

interface Member {
  user: { id: string; name: string; email: string };
  role: string;
}

interface ParticipantSplit {
  userId: string;
  name: string;
  included: boolean;
  amount: string;
}

export const AddGroupExpenseScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { groupId } = route.params || {};
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const { showAlert } = useDialog();
  const { openPaywall } = useSubscription();

  const visibleRateOptions = useMemo(
    () => getVisibleRateOptions(user?.visibleCurrencies, user?.regionCode),
    [user?.visibleCurrencies, user?.regionCode],
  );

  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [rateOption, setRateOption] = useState<RateOptionCode>(
    visibleRateOptions.some((opt) => opt.code === 'ARS')
      ? 'ARS'
      : visibleRateOptions[0].code,
  );
  const [inputInArs, setInputInArs] = useState<boolean>(false);
  const [ratesMap, setRatesMap] = useState<Record<string, ExchangeRateItem>>({});
  const [loadingRates, setLoadingRates] = useState(false);
  const [customRate, setCustomRate] = useState('');
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [maxPickerDate] = useState(() => new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const { categories: allCategories } = useCategories();
  const categories = allCategories.filter(
    (c) => c.type === 'EXPENSE' && !c.isHidden,
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(true);

  const [splitEqual, setSplitEqual] = useState(true);
  const [participants, setParticipants] = useState<ParticipantSplit[]>([]);
  const [items, setItems] = useState<DraftExpenseItem[]>([]);

  const formattedDate = formatShortDateChip(selectedDate);
  const formattedTime = selectedDate.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const loadRates = async (selectedCode: RateOptionCode = rateOption) => {
    setLoadingRates(true);
    try {
      const map = await fetchExchangeRates();
      setRatesMap(map);
      if (selectedCode !== 'ARS' && map[selectedCode]?.sell) {
        setCustomRate(formatNumberToAmountInput(map[selectedCode].sell));
      }
    } finally {
      setLoadingRates(false);
    }
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [membersRes, fetchedRates] = await Promise.all([
          apiClient.get(`/groups/${groupId}`),
          fetchExchangeRates(),
        ]);
        setRatesMap(fetchedRates);

        const members: Member[] = membersRes.data.members || [];
        setParticipants(
          members.map((m) => ({
            userId: m.user.id,
            name: m.user.name,
            included: true,
            amount: '',
          })),
        );
      } catch (e) {
        console.error('Error loading members:', e);
      } finally {
        setLoadingMembers(false);
      }
    };
    fetchData();
  }, [groupId]);

  useEffect(() => {
    if (!selectedCategoryId && categories.length > 0) {
      const otros = categories.find((c) => c.name === 'Otros');
      setSelectedCategoryId(otros ? otros.id : categories[0].id);
    }
  }, [categories, selectedCategoryId]);

  const handleSelectRateOption = (code: RateOptionCode) => {
    setRateOption(code);
    if (code === 'ARS') {
      setCustomRate('');
      setInputInArs(false);
      return;
    }
    const liveRate = ratesMap[code]?.sell;
    if (liveRate) {
      setCustomRate(formatNumberToAmountInput(liveRate));
    } else {
      loadRates(code).then(() => {});
    }
  };

  const activeRateMeta =
    visibleRateOptions.find((o) => o.code === rateOption) ??
    getRateMeta(rateOption);
  const includedParticipants = participants.filter((p) => p.included);
  const includedCount = includedParticipants.length;
  const parsedInputAmount = parseAmountInput(amount);
  const parsedExchangeRate = parseAmountInput(customRate);
  const totalParsed =
    rateOption === 'ARS'
      ? parsedInputAmount
      : inputInArs
        ? parsedInputAmount
        : +(parsedInputAmount * parsedExchangeRate).toFixed(2);
  const convertedForeignAmount =
    rateOption === 'ARS'
      ? 0
      : inputInArs
        ? parsedExchangeRate > 0
          ? +(parsedInputAmount / parsedExchangeRate).toFixed(2)
          : 0
        : parsedInputAmount;

  const getEqualShare = (idx: number) => {
    if (includedCount === 0 || totalParsed === 0) return '0.00';
    const base = Math.floor((totalParsed / includedCount) * 100) / 100;
    const remainder = +(totalParsed - base * includedCount).toFixed(2);
    return (idx === 0 ? base + remainder : base).toFixed(2);
  };

  const toggleParticipant = (userId: string) => {
    setParticipants((prev) =>
      prev.map((p) =>
        p.userId === userId ? { ...p, included: !p.included } : p,
      ),
    );
  };

  const updateCustomAmount = (userId: string, val: string) => {
    const formatted = formatAmountInput(val);
    setParticipants((prev) =>
      prev.map((p) => (p.userId === userId ? { ...p, amount: formatted } : p)),
    );
  };

  const customSum = includedParticipants.reduce(
    (acc, p) => acc + parseAmountInput(p.amount),
    0,
  );
  const customSumOk = !splitEqual
    ? Math.abs(customSum - totalParsed) <= 0.02
    : true;

  const handleSubmit = async () => {
    if (!description.trim()) {
      await showAlert({
        title: 'Campo requerido',
        message: 'Ingresá un nombre o concepto para el gasto.',
      });
      return;
    }
    if (!amount || isNaN(parsedInputAmount) || parsedInputAmount <= 0) {
      await showAlert({
        title: 'Monto inválido',
        message: 'Ingresá un monto mayor a cero.',
      });
      return;
    }
    if (
      rateOption !== 'ARS' &&
      (isNaN(parsedExchangeRate) || parsedExchangeRate <= 0)
    ) {
      await showAlert({
        title: 'Cotización inválida',
        message: 'Ingresá una cotización válida mayor a cero.',
      });
      return;
    }
    if (includedCount === 0) {
      await showAlert({
        title: 'Sin participantes',
        message: 'Seleccioná al menos un participante.',
      });
      return;
    }
    if (!splitEqual && !customSumOk) {
      await showAlert({
        title: 'Montos incorrectos',
        message: `La suma (${formatCurrency(customSum)}) debe ser igual al total en pesos (${formatCurrency(totalParsed)}).`,
      });
      return;
    }
    if (
      !splitEqual &&
      includedParticipants.some((p) => parseAmountInput(p.amount) <= 0)
    ) {
      await showAlert({
        title: 'Monto inválido',
        message:
          'Todos los participantes seleccionados en la división personalizada deben tener un monto mayor a $0 (desmarcá a quienes no participen).',
      });
      return;
    }

    const serializedItems = serializeDraftItems(items);
    if (items.length > 0 && serializedItems.length !== items.length) {
      await showAlert({
        title: 'Ítems incompletos',
        message:
          'Completá el concepto y un monto mayor a cero o eliminá las filas vacías.',
      });
      return;
    }

    setLoading(true);
    try {
      const includedList = participants.filter((p) => p.included);
      const splits = splitEqual
        ? includedList.map((p, i) => ({
            userId: p.userId,
            amount: getEqualShare(i),
          }))
        : includedList.map((p) => ({
            userId: p.userId,
            amount: parseAmountInput(p.amount).toFixed(2),
          }));

      await apiClient.post(`/groups/${groupId}/expenses`, {
        description: description.trim(),
        amount: totalParsed.toFixed(2),
        currency: activeRateMeta.currency,
        originalAmount:
          rateOption === 'ARS' ? null : convertedForeignAmount.toFixed(2),
        exchangeRate:
          rateOption === 'ARS' ? null : parsedExchangeRate.toFixed(2),
        rateType: rateOption === 'ARS' ? null : rateOption,
        date: selectedDate.toISOString(),
        categoryId: selectedCategoryId || undefined,
        splits,
        ...(serializedItems.length > 0 ? { items: serializedItems } : {}),
      });
      await awaitGroupDetailRefresh(groupId);
      navigation.goBack();
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        openPaywall(limitFeature);
        return;
      }
      const msg =
        e.response?.data?.message || 'Error al agregar el gasto al grupo';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setLoading(false);
    }
  };

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 20,
    marginHorizontal: 20,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0.2 : 0.035,
    shadowRadius: 12,
    elevation: 2,
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Header matching AddTransactionScreen */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: 52,
          paddingBottom: 14,
          gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          accessibilityLabel="Volver"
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
        <Text
          style={{
            fontFamily: 'Outfit_700Bold',
            fontSize: 20,
            color: colors.textPrimary,
          }}
        >
          Nuevo gasto grupal
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 28 }}
      >
        {/* Hero Amount + Compact Currency Selector (shared with AddTransactionScreen) */}
        <CurrencyAmountHero
          amount={amount}
          onChangeAmount={setAmount}
          rateOption={rateOption}
          activeRateMeta={activeRateMeta}
          visibleRateOptions={visibleRateOptions}
          ratesMap={ratesMap}
          loadingRates={loadingRates}
          onSelectRateOption={handleSelectRateOption}
          onRefreshRate={() => loadRates(rateOption)}
          inputInArs={inputInArs}
          onChangeInputInArs={setInputInArs}
          customRate={customRate}
          onChangeCustomRate={setCustomRate}
          convertedArsAmount={totalParsed}
          convertedForeignAmount={convertedForeignAmount}
          equivalentArsLabel="Total a dividir en Pesos (ARS)"
          autoFocusAmount
          containerStyle={{ marginHorizontal: 20, marginBottom: 14 }}
        />

        {/* Primary Details Card: Concept + Compact Date & Time */}
        <View style={{ ...cardStyle, overflow: 'hidden' }}>
          <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14 }}>
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
                marginBottom: 8,
              }}
            >
              Nombre o concepto
            </Text>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                backgroundColor: colors.bgInput,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 12,
                paddingHorizontal: 14,
                minHeight: 46,
                overflow: 'hidden',
              }}
            >
              <TextInput
                testID="group-expense-title-input"
                value={description}
                onChangeText={setDescription}
                returnKeyType="done"
                style={{
                  flex: 1,
                  fontFamily: 'Inter_500Medium',
                  fontSize: 15,
                  color: colors.textPrimary,
                  paddingVertical: 10,
                }}
              />
              {description.length > 0 && (
                <TouchableOpacity
                  onPress={() => setDescription('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={16} color={colors.textMuted} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          <View
            style={{
              height: 1,
              backgroundColor: colors.borderSubtle,
              marginHorizontal: 16,
            }}
          />

          {/* Compact inline Date & Time */}
          <View style={{ paddingHorizontal: 16, paddingVertical: 11 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 13,
                  color: colors.textSecondary,
                }}
              >
                Fecha
              </Text>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TouchableOpacity
                  onPress={() => {
                    setShowTimePicker(false);
                    setShowDatePicker((prev) => !prev);
                  }}
                  activeOpacity={0.75}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: colors.bgInput,
                    borderWidth: 1,
                    borderColor: showDatePicker ? colors.brand : colors.border,
                    borderRadius: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                  }}
                >
                  <Calendar size={14} color={colors.brand} />
                  <Text
                    style={{
                      fontFamily: 'Inter_500Medium',
                      fontSize: 13,
                      color: colors.textPrimary,
                    }}
                    numberOfLines={1}
                  >
                    {formattedDate}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    setShowDatePicker(false);
                    setShowTimePicker((prev) => !prev);
                  }}
                  activeOpacity={0.75}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    backgroundColor: colors.bgInput,
                    borderWidth: 1,
                    borderColor: showTimePicker ? colors.brand : colors.border,
                    borderRadius: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                  }}
                >
                  <Clock size={14} color={colors.brand} />
                  <Text
                    style={{
                      fontFamily: 'Inter_500Medium',
                      fontVariant: ['tabular-nums'],
                      fontSize: 13,
                      color: colors.textPrimary,
                    }}
                  >
                    {formattedTime}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {showDatePicker && (
              <View style={{ marginTop: 8 }}>
                <DateTimePicker
                  value={selectedDate}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  maximumDate={maxPickerDate}
                  themeVariant={isDark ? 'dark' : 'light'}
                  onChange={(_, date) => {
                    if (Platform.OS !== 'ios') setShowDatePicker(false);
                    if (date) {
                      const m = new Date(date);
                      m.setHours(
                        selectedDate.getHours(),
                        selectedDate.getMinutes(),
                      );
                      setSelectedDate(m);
                    }
                  }}
                />
                {Platform.OS === 'ios' && (
                  <TouchableOpacity
                    onPress={() => setShowDatePicker(false)}
                    style={{
                      alignSelf: 'flex-end',
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor: colors.brandLight,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 12,
                        color: colors.brand,
                      }}
                    >
                      Listo
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {showTimePicker && (
              <View style={{ marginTop: 8 }}>
                <DateTimePicker
                  value={selectedDate}
                  mode="time"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  is24Hour
                  themeVariant={isDark ? 'dark' : 'light'}
                  onChange={(_, time) => {
                    if (Platform.OS !== 'ios') setShowTimePicker(false);
                    if (time) {
                      const m = new Date(selectedDate);
                      m.setHours(time.getHours(), time.getMinutes());
                      setSelectedDate(m);
                    }
                  }}
                />
                {Platform.OS === 'ios' && (
                  <TouchableOpacity
                    onPress={() => setShowTimePicker(false)}
                    style={{
                      alignSelf: 'flex-end',
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor: colors.brandLight,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 12,
                        color: colors.brand,
                      }}
                    >
                      Listo
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        </View>

        {/* Category Selector matching AddTransactionScreen */}
        {categories.length > 0 && (
          <View style={{ ...cardStyle, padding: 16 }}>
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
                marginBottom: 12,
              }}
            >
              Categoría
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {categories.map((cat) => {
                const catColor = getCategoryColor(cat.icon, cat.name);
                const isSelected = selectedCategoryId === cat.id;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    onPress={() => setSelectedCategoryId(cat.id)}
                    activeOpacity={0.75}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 11,
                      borderWidth: 1.5,
                      borderColor: isSelected ? catColor : colors.border,
                      backgroundColor: isSelected
                        ? `${catColor}18`
                        : colors.bgInput,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 7,
                    }}
                  >
                    <View
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: catColor,
                      }}
                    />
                    <Text
                      style={{
                        fontFamily: isSelected
                          ? 'Inter_600SemiBold'
                          : 'Inter_500Medium',
                        fontSize: 13,
                        color: isSelected ? catColor : colors.textSecondary,
                      }}
                    >
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* Participants & Split */}
        <View style={{ ...cardStyle, padding: 16 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 14,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Users size={15} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                }}
              >
                Participantes ({includedCount})
              </Text>
            </View>

            <View
              style={{
                flexDirection: 'row',
                backgroundColor: colors.bgInput,
                padding: 3,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
              }}
            >
              <TouchableOpacity
                onPress={() => setSplitEqual(true)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 7,
                  backgroundColor: splitEqual ? colors.brand : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: splitEqual ? '#fff' : colors.textMuted,
                  }}
                >
                  Por igual
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setSplitEqual(false)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 7,
                  backgroundColor: !splitEqual ? colors.brand : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: !splitEqual ? '#fff' : colors.textMuted,
                  }}
                >
                  Personalizado
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {loadingMembers ? (
            <View style={{ alignItems: 'center', paddingVertical: 14 }}>
              <Spinner size={22} color={colors.brand} />
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {participants.map((p) => {
                const equalShare =
                  splitEqual && p.included
                    ? getEqualShare(includedParticipants.indexOf(p))
                    : null;
                return (
                  <View
                    key={p.userId}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 11,
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => toggleParticipant(p.userId)}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 8,
                        backgroundColor: p.included
                          ? colors.brand
                          : colors.bgInput,
                        borderWidth: p.included ? 0 : 1.5,
                        borderColor: colors.border,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {p.included && <Check size={13} color="#fff" />}
                    </TouchableOpacity>

                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 10,
                        backgroundColor: p.included
                          ? colors.brandLight
                          : colors.bgInput,
                        borderWidth: 1,
                        borderColor: p.included
                          ? `${colors.brand}35`
                          : colors.borderSubtle,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: 'Outfit_700Bold',
                          fontSize: 13,
                          color: p.included ? colors.brand : colors.textMuted,
                        }}
                      >
                        {(p.name?.trim()?.[0] ?? '?').toUpperCase()}
                      </Text>
                    </View>

                    <Text
                      style={{
                        fontFamily: 'Inter_500Medium',
                        fontSize: 14,
                        color: p.included
                          ? colors.textPrimary
                          : colors.textMuted,
                        flex: 1,
                      }}
                      numberOfLines={1}
                    >
                      {p.name}
                    </Text>

                    {p.included &&
                      (splitEqual ? (
                        <View
                          style={{
                            backgroundColor: colors.bgInput,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: colors.borderSubtle,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontVariant: ['tabular-nums'],
                              fontSize: 13,
                              color: colors.brand,
                            }}
                          >
                            ${equalShare}
                          </Text>
                        </View>
                      ) : (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            borderWidth: 1,
                            borderColor: colors.border,
                            borderRadius: 10,
                            paddingHorizontal: 9,
                            paddingVertical: 5,
                            backgroundColor: colors.bgInput,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: 'Inter_500Medium',
                              fontSize: 12,
                              color: colors.textMuted,
                              marginRight: 2,
                            }}
                          >
                            $
                          </Text>
                          <TextInput
                            value={p.amount}
                            onChangeText={(v) =>
                              updateCustomAmount(p.userId, v)
                            }
                            keyboardType="decimal-pad"
                            placeholder="0"
                            placeholderTextColor={colors.textMuted}
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontVariant: ['tabular-nums'],
                              fontSize: 13,
                              color: colors.textPrimary,
                              minWidth: 54,
                              textAlign: 'right',
                              padding: 0,
                            }}
                          />
                        </View>
                      ))}
                  </View>
                );
              })}
            </View>
          )}

          {!splitEqual && totalParsed > 0 && (
            <View
              style={{
                marginTop: 14,
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: colors.borderSubtle,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 12,
                  color: colors.textMuted,
                }}
              >
                Suma distribuida
              </Text>
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontVariant: ['tabular-nums'],
                  fontSize: 14,
                  color: customSumOk ? colors.income : colors.expense,
                }}
              >
                {formatCurrency(customSum)} / {formatCurrency(totalParsed)}
              </Text>
            </View>
          )}
        </View>

        {/* Optional Items Breakdown matching AddTransactionScreen */}
        <ExpenseItemsEditor
          items={items}
          onChange={setItems}
          currencySymbol={rateOption === 'ARS' ? '$' : activeRateMeta.symbol}
          expenseTotal={
            rateOption === 'ARS' ? totalParsed : convertedForeignAmount
          }
          onSyncTotal={(itemsSum) => {
            setInputInArs(false);
            setAmount(formatNumberToAmountInput(itemsSum));
          }}
          containerStyle={{ ...cardStyle, padding: 16 }}
        />
      </ScrollView>

      {/* Bottom Sticky Save Bar matching AddTransactionScreen */}
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: Platform.OS === 'ios' ? 30 : 18,
          backgroundColor: colors.bg,
          borderTopWidth: 1,
          borderTopColor: colors.borderSubtle,
        }}
      >
        <TouchableOpacity
          testID="save-group-expense-button"
          onPress={handleSubmit}
          disabled={loading}
          activeOpacity={0.85}
          style={{
            width: '100%',
            backgroundColor: colors.brand,
            opacity: loading ? 0.8 : 1,
            borderRadius: 15,
            paddingVertical: 16,
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: colors.brand,
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3,
            shadowRadius: 14,
            elevation: 4,
          }}
        >
          {loading ? (
            <>
              <Spinner size={18} color="#fff" />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 16,
                  color: '#fff',
                }}
              >
                Guardando gasto...
              </Text>
            </>
          ) : (
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 16,
                color: '#fff',
              }}
            >
              Guardar gasto grupal
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};
