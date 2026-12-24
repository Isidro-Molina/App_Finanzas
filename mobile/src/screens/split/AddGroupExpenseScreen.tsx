import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import apiClient from '../../api/client';
import { ArrowLeft, Calendar, Clock, Users, Check, RefreshCw } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useDialog } from '../../context/DialogContext';
import { useCategories } from '../../context/CategoriesContext';
import { useSubscription } from '../../context/SubscriptionContext';
import DateTimePicker from '@react-native-community/datetimepicker';
import { extractPlanLimitFeature } from '../../utils/billingErrors';
import { formatCurrency } from '../../utils/currency';
import { Spinner } from '../../components/Spinner';
import {
  DraftExpenseItem,
  ExpenseItemsEditor,
  calculateItemsSum,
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
  formatForeignAmount,
} from '../../utils/exchangeRates';

interface Member {
  user: { id: string; name: string; email: string };
  role: string;
}

interface Category {
  id: string;
  name: string;
  icon: string | null;
  type: 'INCOME' | 'EXPENSE';
  isHidden?: boolean;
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
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const { categories: allCategories } = useCategories();
  const categories = allCategories.filter((c) => c.type === 'EXPENSE' && !c.isHidden);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(true);

  const [splitEqual, setSplitEqual] = useState(true);
  const [participants, setParticipants] = useState<ParticipantSplit[]>([]);
  const [items, setItems] = useState<DraftExpenseItem[]>([]);

  const formattedDate = selectedDate.toLocaleDateString('es-AR', { day: '2-digit', month: 'long', year: 'numeric' });
  const formattedTime = selectedDate.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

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
        setParticipants(members.map((m) => ({
          userId: m.user.id,
          name: m.user.name,
          included: true,
          amount: '',
        })));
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
    visibleRateOptions.find((o) => o.code === rateOption) ?? getRateMeta(rateOption);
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
      prev.map((p) => p.userId === userId ? { ...p, included: !p.included } : p)
    );
  };

  const updateCustomAmount = (userId: string, val: string) => {
    const formatted = formatAmountInput(val);
    setParticipants((prev) =>
      prev.map((p) => p.userId === userId ? { ...p, amount: formatted } : p)
    );
  };

  const customSum = includedParticipants.reduce((acc, p) => acc + parseAmountInput(p.amount), 0);
  const customSumOk = !splitEqual ? Math.abs(customSum - totalParsed) <= 0.02 : true;

  const handleSubmit = async () => {
    if (!description.trim()) {
      await showAlert({ title: 'Campo requerido', message: 'Ingresá una descripción.' });
      return;
    }
    if (!amount || isNaN(parsedInputAmount) || parsedInputAmount <= 0) {
      await showAlert({ title: 'Monto inválido', message: 'Ingresá un monto mayor a cero.' });
      return;
    }
    if (rateOption !== 'ARS' && (isNaN(parsedExchangeRate) || parsedExchangeRate <= 0)) {
      await showAlert({ title: 'Cotización inválida', message: 'Ingresá una cotización válida mayor a cero.' });
      return;
    }
    if (includedCount === 0) {
      await showAlert({ title: 'Sin participantes', message: 'Seleccioná al menos un participante.' });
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
      includedParticipants.some(
        (p) => parseAmountInput(p.amount) <= 0,
      )
    ) {
      await showAlert({
        title: 'Monto inválido',
        message: 'Todos los participantes seleccionados en la división personalizada deben tener un monto mayor a $0 (desmarcá a quienes no participen).',
      });
      return;
    }

    const serializedItems = serializeDraftItems(items);
    if (items.length > 0 && serializedItems.length !== items.length) {
      await showAlert({
        title: 'Ítems incompletos',
        message: 'Completá nombre y precio unitario mayor a cero en todos los ítems o eliminá los vacíos.',
      });
      return;
    }

    const expectedItemsTotal =
      rateOption === 'ARS' ? totalParsed : convertedForeignAmount;
    if (serializedItems.length > 0) {
      const itemsSum = calculateItemsSum(items);
      if (Math.abs(itemsSum - expectedItemsTotal) > 0.05) {
        await showAlert({
          title: 'Total de ítems distinto',
          message: `La suma del desglose (${formatNumberToAmountInput(itemsSum)}) no coincide con el monto del gasto (${formatNumberToAmountInput(expectedItemsTotal)}). Tocá "Usar total" en el desglose o ajustá los montos.`,
        });
        return;
      }
    }

    setLoading(true);
    try {
      const includedList = participants.filter((p) => p.included);
      const splits = splitEqual
        ? includedList.map((p, i) => ({ userId: p.userId, amount: getEqualShare(i) }))
        : includedList.map((p) => ({ userId: p.userId, amount: parseAmountInput(p.amount).toFixed(2) }));

      await apiClient.post(`/groups/${groupId}/expenses`, {
        description: description.trim(),
        amount: totalParsed.toFixed(2),
        currency: activeRateMeta.currency,
        originalAmount: rateOption === 'ARS' ? null : convertedForeignAmount.toFixed(2),
        exchangeRate: rateOption === 'ARS' ? null : parsedExchangeRate.toFixed(2),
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
      const msg = e.response?.data?.message || 'Error al agregar el gasto al grupo';
      await showAlert({ title: 'Error', message: Array.isArray(msg) ? msg[0] : msg });
    } finally {
      setLoading(false);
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
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 52, paddingBottom: 16, gap: 12 }}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: colors.bgCard, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
        >
          <ArrowLeft size={18} color={colors.textSecondary} />
        </TouchableOpacity>
        <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 20, color: colors.textPrimary }}>
          Cargar Gasto
        </Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}>

        {/* Description */}
        <View style={cardStyle}>
          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
            ¿Qué se pagó?
          </Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="Ej: Asado, Nafta, Hotel..."
            placeholderTextColor={colors.textMuted}
            autoFocus
            style={{ fontFamily: 'Inter_500Medium', fontSize: 16, color: colors.textPrimary, paddingVertical: 4 }}
          />
        </View>

        {/* Amount + Currency / Exchange Rate Card */}
        <View style={cardStyle}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 14, color: colors.textPrimary }}>
              Monto Total
            </Text>
            {rateOption !== 'ARS' && (
              <View
                style={{
                  flexDirection: 'row',
                  backgroundColor: colors.bgInput,
                  borderRadius: 8,
                  padding: 2,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                }}
              >
                <TouchableOpacity
                  onPress={() => setInputInArs(false)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    borderRadius: 6,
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
                  onPress={() => setInputInArs(true)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    borderRadius: 6,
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
            )}
          </View>

          {/* Structured Amount Input Box */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.bgInput,
              borderWidth: 1.5,
              borderColor: colors.border,
              borderRadius: 14,
              paddingHorizontal: 14,
              paddingVertical: 12,
              marginBottom: 14,
            }}
          >
            <View
              style={{
                backgroundColor: colors.brandLight,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 8,
                marginRight: 12,
                borderWidth: 1,
                borderColor: `${colors.brand}25`,
              }}
            >
              <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 14, color: colors.brand }}>
                {rateOption === 'ARS' || inputInArs ? 'ARS $' : activeRateMeta.symbol}
              </Text>
            </View>
            <TextInput
              value={amount}
              onChangeText={(text) => setAmount(formatAmountInput(text))}
              placeholder="0,00"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              style={{
                flex: 1,
                fontFamily: 'Outfit_700Bold',
                fontVariant: ['tabular-nums'],
                fontSize: 28,
                color: colors.textPrimary,
                textAlign: 'right',
                padding: 0,
              }}
            />
          </View>

          {/* Currency / Rate Type Tags (wrapped grid matching Categories) */}
          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
            Cotización
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {visibleRateOptions.map((opt) => {
              const isSelected = rateOption === opt.code;
              const liveQuote = opt.code !== 'ARS' ? ratesMap[opt.code]?.sell : null;
              return (
                <TouchableOpacity
                  key={opt.code}
                  onPress={() => handleSelectRateOption(opt.code)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 10,
                    borderWidth: 1.5,
                    borderColor: isSelected ? colors.brand : colors.border,
                    backgroundColor: isSelected ? colors.brandLight : colors.bgInput,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: isSelected ? 'Inter_600SemiBold' : 'Inter_400Regular',
                      fontSize: 12,
                      color: isSelected ? colors.brand : colors.textSecondary,
                    }}
                  >
                    {opt.shortLabel}
                  </Text>
                  {liveQuote ? (
                    <Text
                      style={{
                        fontFamily: 'Inter_500Medium',
                        fontSize: 11,
                        color: isSelected ? colors.brand : colors.textMuted,
                      }}
                    >
                      ${Math.round(liveQuote).toLocaleString('es-AR')}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>

          {rateOption !== 'ARS' && (
            <View
              style={{
                marginTop: 14,
                padding: 12,
                borderRadius: 12,
                backgroundColor: colors.bgInput,
                borderWidth: 1,
                borderColor: `${colors.brand}30`,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 12, color: colors.textSecondary }}>
                    TC {activeRateMeta.shortLabel}:
                  </Text>
                  <TouchableOpacity
                    onPress={() => loadRates(rateOption)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <RefreshCw size={13} color={colors.brand} />
                  </TouchableOpacity>
                </View>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: colors.bgCard,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                  }}
                >
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.textMuted, marginRight: 2 }}>
                    $
                  </Text>
                  <TextInput
                    value={customRate}
                    onChangeText={(text) => setCustomRate(formatAmountInput(text))}
                    keyboardType="decimal-pad"
                    placeholder={loadingRates ? '...' : '0'}
                    placeholderTextColor={colors.textMuted}
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontVariant: ['tabular-nums'],
                      fontSize: 13,
                      color: colors.textPrimary,
                      minWidth: 56,
                      textAlign: 'right',
                      padding: 0,
                    }}
                  />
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
                <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 12, color: colors.textMuted }}>
                  {inputInArs
                    ? `Equivalente en ${activeRateMeta.currency}`
                    : 'Total a dividir en Pesos (ARS)'}
                </Text>
                <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 15, color: colors.brand }}>
                  {inputInArs
                    ? formatForeignAmount(convertedForeignAmount, activeRateMeta.currency)
                    : formatCurrency(totalParsed)}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Category selector */}
        {categories.length > 0 && (
          <View style={cardStyle}>
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 12 }}>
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
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 10,
                      borderWidth: 1.5,
                      borderColor: isSelected ? catColor : `${catColor}30`,
                      backgroundColor: isSelected ? `${catColor}18` : colors.bgInput,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: catColor }} />
                    <Text style={{ fontFamily: isSelected ? 'Inter_600SemiBold' : 'Inter_400Regular', fontSize: 13, color: isSelected ? catColor : colors.textSecondary }}>
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* Date + Time */}
        <View style={cardStyle}>
          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 }}>
            Fecha y Hora
          </Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              onPress={() => { setShowTimePicker(false); setShowDatePicker(true); }}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.bgInput, borderWidth: 1.5, borderColor: showDatePicker ? colors.brand : colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12 }}
            >
              <Calendar size={16} color={colors.brand} />
              <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 13, color: colors.textPrimary, flex: 1 }} numberOfLines={1}>{formattedDate}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { setShowDatePicker(false); setShowTimePicker(true); }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.bgInput, borderWidth: 1.5, borderColor: showTimePicker ? colors.brand : colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 12 }}
            >
              <Clock size={16} color={colors.brand} />
              <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 13, color: colors.textPrimary }}>{formattedTime}</Text>
            </TouchableOpacity>
          </View>
          {showDatePicker && (
            <DateTimePicker value={selectedDate} mode="date" display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              maximumDate={new Date()} themeVariant={isDark ? 'dark' : 'light'}
              onChange={(_, date) => { setShowDatePicker(Platform.OS === 'ios'); if (date) { const m = new Date(date); m.setHours(selectedDate.getHours(), selectedDate.getMinutes()); setSelectedDate(m); } }}
            />
          )}
          {showTimePicker && (
            <DateTimePicker value={selectedDate} mode="time" display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              is24Hour themeVariant={isDark ? 'dark' : 'light'}
              onChange={(_, time) => { setShowTimePicker(Platform.OS === 'ios'); if (time) { const m = new Date(selectedDate); m.setHours(time.getHours(), time.getMinutes()); setSelectedDate(m); } }}
            />
          )}
        </View>

        {/* Desglose de elementos */}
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
          containerStyle={cardStyle}
        />

        {/* Participants */}
        <View style={cardStyle}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Users size={16} color={colors.brand} />
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Participantes ({includedCount})
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setSplitEqual(!splitEqual)}
              style={{ backgroundColor: splitEqual ? colors.brandLight : colors.bgSubtle, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, borderWidth: 1, borderColor: splitEqual ? colors.brand : colors.border }}
            >
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: splitEqual ? colors.brand : colors.textMuted }}>
                {splitEqual ? 'Por igual' : 'Personalizado'}
              </Text>
            </TouchableOpacity>
          </View>

          {loadingMembers ? (
            <View style={{ alignItems: 'center', paddingVertical: 12 }}>
              <Spinner size={22} color={colors.brand} />
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              {participants.map((p, i) => {
                const equalShare = splitEqual && p.included ? getEqualShare(includedParticipants.indexOf(p)) : null;
                return (
                  <View key={p.userId} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    {/* Checkbox */}
                    <TouchableOpacity
                      onPress={() => toggleParticipant(p.userId)}
                      style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: p.included ? colors.brand : colors.bgInput, borderWidth: p.included ? 0 : 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
                    >
                      {p.included && <Check size={13} color="#fff" />}
                    </TouchableOpacity>

                    {/* Avatar */}
                    <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: p.included ? colors.brand : colors.bgSubtle, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 13, color: p.included ? '#fff' : colors.textMuted }}>
                        {(p.name?.trim()?.[0] ?? '?').toUpperCase()}
                      </Text>
                    </View>

                    <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 14, color: p.included ? colors.textPrimary : colors.textMuted, flex: 1 }}>
                      {p.name}
                    </Text>

                    {p.included && (
                      splitEqual ? (
                        <View style={{ backgroundColor: colors.bgInput, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}>
                          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.brand }}>
                            ${equalShare}
                          </Text>
                        </View>
                      ) : (
                        <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: colors.bgInput }}>
                          <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 12, color: colors.textMuted }}>$</Text>
                          <TextInput
                            value={p.amount}
                            onChangeText={(v) => updateCustomAmount(p.userId, v)}
                            keyboardType="decimal-pad"
                            placeholder="0"
                            placeholderTextColor={colors.textMuted}
                            style={{ fontFamily: 'Inter_600SemiBold', fontVariant: ['tabular-nums'], fontSize: 13, color: colors.textPrimary, minWidth: 52, padding: 0 }}
                          />
                        </View>
                      )
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {!splitEqual && totalParsed > 0 && (
            <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.borderSubtle, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted }}>Suma distribuida</Text>
              <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 14, color: customSumOk ? colors.income : colors.expense }}>
                {formatCurrency(customSum)} / {formatCurrency(totalParsed)}
              </Text>
            </View>
          )}
        </View>

        {/* Submit */}
        <TouchableOpacity
          onPress={handleSubmit}
          disabled={loading}
          activeOpacity={0.8}
          style={{ backgroundColor: colors.brand, opacity: loading ? 0.85 : 1, borderRadius: 14, paddingVertical: 17, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', shadowColor: colors.brand, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 4 }}
        >
          {loading ? (
            <>
              <Spinner size={18} color="#fff" />
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 16, color: '#fff' }}>
                Guardando gasto...
              </Text>
            </>
          ) : (
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 16, color: '#fff' }}>
              Cargar Gasto
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};
