import React, { useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Platform,
  Modal,
  Pressable,
  KeyboardAvoidingView,
} from 'react-native';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import DateTimePicker from '@react-native-community/datetimepicker';
import {
  ArrowLeft,
  Calendar,
  Trash2,
  Camera,
  Image as ImageIcon,
  ScanLine,
  Mic,
  AlignLeft,
  Plus,
  X,
  Users,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useDialog } from '../../context/DialogContext';
import { useCategories } from '../../context/CategoriesContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import { extractPlanLimitFeature } from '../../utils/billingErrors';
import { Spinner } from '../../components/Spinner';
import { CurrencyAmountHero } from '../../components/CurrencyAmountHero';
import {
  VoiceExpenseModal,
  VoiceParsedDraft,
} from '../../components/VoiceExpenseModal';
import {
  DraftExpenseItem,
  ExpenseItemsEditor,
  mapApiItemsToDraft,
  serializeDraftItems,
} from '../../components/ExpenseItemsEditor';
import { awaitDashboardRefresh } from '../../utils/syncEvents';
import { getCategoryColor } from '../../utils/categoryColors';
import {
  parseAmountInput,
  formatNumberToAmountInput,
} from '../../utils/amountInput';
import {
  RATE_OPTIONS,
  RateOptionCode,
  ExchangeRateItem,
  fetchExchangeRates,
  getRateMeta,
  getVisibleRateOptions,
} from '../../utils/exchangeRates';
import {
  formatShortDateChip,
  getTransactionDisplayTitle,
  getTransactionGroupName,
} from '../../utils/transactionDisplay';

export const AddTransactionScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const { showAlert, showConfirm, toast } = useDialog();
  const { isPro, limits, openPaywall, refreshStatus } = useSubscription();
  const insets = useSafeInsetsSafe();

  const transaction = route.params?.transaction;
  const isEditing = Boolean(transaction?.id);
  const linkedGroupName = transaction
    ? getTransactionGroupName(transaction)
    : null;
  const initialCleanTitle = transaction
    ? (() => {
        const meta = getTransactionDisplayTitle(transaction);
        return meta.hasCustomTitle ? meta.title : '';
      })()
    : '';

  const rawInitialRateCode: RateOptionCode =
    transaction?.rateType &&
    RATE_OPTIONS.some((r) => r.code === transaction.rateType)
      ? (transaction.rateType as RateOptionCode)
      : transaction?.currency === 'USD'
        ? user?.regionCode && user.regionCode !== 'AR'
          ? 'OFICIAL'
          : 'TARJETA'
        : transaction?.currency
          ? getRateMeta(null, transaction.currency).code
          : 'ARS';

  const visibleRateOptions = useMemo(
    () =>
      getVisibleRateOptions(
        user?.visibleCurrencies,
        user?.regionCode,
        isEditing ? rawInitialRateCode : undefined,
      ),
    [user?.visibleCurrencies, user?.regionCode, isEditing, rawInitialRateCode],
  );

  const initialRateCode: RateOptionCode = visibleRateOptions.some(
    (opt) => opt.code === rawInitialRateCode,
  )
    ? rawInitialRateCode
    : visibleRateOptions[0].code;

  const [type, setType] = useState<'EXPENSE' | 'INCOME'>(
    transaction?.type === 'INCOME' ? 'INCOME' : 'EXPENSE',
  );
  const [rateOption, setRateOption] = useState<RateOptionCode>(initialRateCode);
  const [inputInArs, setInputInArs] = useState<boolean>(false);
  const [ratesMap, setRatesMap] = useState<Record<string, ExchangeRateItem>>({});
  const [loadingRates, setLoadingRates] = useState(false);
  const [customRate, setCustomRate] = useState(
    transaction?.exchangeRate
      ? formatNumberToAmountInput(Number(transaction.exchangeRate))
      : '',
  );
  const [amount, setAmount] = useState(
    transaction?.originalAmount && initialRateCode !== 'ARS'
      ? formatNumberToAmountInput(Math.abs(Number(transaction.originalAmount)))
      : transaction?.amount
        ? formatNumberToAmountInput(Math.abs(Number(transaction.amount)))
        : '',
  );
  const [title, setTitle] = useState(initialCleanTitle);
  const [notes, setNotes] = useState(transaction?.notes || '');
  const [notesExpanded, setNotesExpanded] = useState(
    Boolean(transaction?.notes && String(transaction.notes).trim().length > 0),
  );
  const [selectedDate, setSelectedDate] = useState(() => {
    if (transaction?.date) return new Date(transaction.date);
    const now = new Date();
    const initMonth = route.params?.initialMonth;
    const initYear = route.params?.initialYear;
    if (
      typeof initMonth === 'number' &&
      typeof initYear === 'number' &&
      (initMonth !== now.getMonth() + 1 || initYear !== now.getFullYear())
    ) {
      const maxDayInMonth = new Date(initYear, initMonth, 0).getDate();
      const safeDay = Math.min(now.getDate(), maxDayInMonth);
      return new Date(
        initYear,
        initMonth - 1,
        safeDay,
        now.getHours(),
        now.getMinutes(),
      );
    }
    return now;
  });
  const [maxPickerDate] = useState(() => new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const { categories, loading: fetchingCategories } = useCategories();
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    transaction?.categoryId || transaction?.category?.id || null,
  );
  const [items, setItems] = useState<DraftExpenseItem[]>(() =>
    mapApiItemsToDraft(transaction?.items),
  );
  const [scanSheetOpen, setScanSheetOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const submittingRef = useRef(false);
  const isBusy = loading || deleting || scanningReceipt;

  const remainingScans =
    !isPro && limits.scansMax !== null
      ? Math.max(0, limits.scansMax - limits.scansUsed)
      : null;

  const voiceMax = limits.voiceMax ?? (isPro ? null : 3);
  const voiceUsed = limits.voiceUsed ?? 0;
  const remainingVoiceUses =
    !isPro && voiceMax !== null ? Math.max(0, voiceMax - voiceUsed) : null;

  const handleOpenVoiceModal = () => {
    if (!isPro && voiceMax !== null && voiceUsed >= voiceMax) {
      openPaywall('voice_entries');
      return;
    }
    setVoiceModalOpen(true);
  };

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
      if (selectedCode !== 'ARS' && map[selectedCode]?.sell && !customRate) {
        setCustomRate(formatNumberToAmountInput(map[selectedCode].sell));
      }
    } finally {
      setLoadingRates(false);
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      loadRates(rateOption);
    }, []),
  );

  React.useEffect(() => {
    if (!selectedCategoryId && categories.length > 0) {
      const firstMatching = categories.find(
        (c) => c.type === type && !c.isHidden,
      );
      if (firstMatching) {
        setSelectedCategoryId(firstMatching.id);
      }
    }
  }, [categories, selectedCategoryId, type]);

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

  const applyVoiceExpenseData = (draft: VoiceParsedDraft) => {
    setType(draft.type === 'INCOME' ? 'INCOME' : 'EXPENSE');
    if (draft.amount && Number(draft.amount) > 0) {
      setAmount(formatNumberToAmountInput(Number(draft.amount)));
    }
    if (draft.description) {
      setTitle(draft.description);
    }
    if (draft.date) {
      const parsedDate = new Date(draft.date);
      if (!isNaN(parsedDate.getTime())) {
        setSelectedDate(parsedDate);
      }
    }
    if (draft.suggestedCategoryId) {
      setSelectedCategoryId(draft.suggestedCategoryId);
    }
    if (draft.currency && draft.currency !== 'ARS') {
      const matchingOpt = visibleRateOptions.find(
        (o) => o.currency === draft.currency,
      );
      if (matchingOpt) {
        handleSelectRateOption(matchingOpt.code);
      }
    } else {
      setRateOption('ARS');
      setCustomRate('');
      setInputInArs(false);
    }
    setOcrNotice(
      draft.isFallback
        ? `Borrador de voz de prueba: "${draft.transcript}". Revisá antes de guardar.`
        : draft.transcript
          ? `Reconocido por voz: "${draft.transcript}". Revisá antes de guardar.`
          : 'Datos cargados por voz. Revisá antes de guardar.',
    );
    toast?.('Gasto cargado por voz');
    void refreshStatus?.();
  };

  const applyScannedReceiptData = (data: any) => {
    setType('EXPENSE');
    if (data?.amount && Number(data.amount) > 0) {
      setAmount(formatNumberToAmountInput(Number(data.amount)));
    }
    if (data?.merchant || data?.description) {
      setTitle(data.merchant || data.description);
    }
    if (data?.date) {
      const parsedDate = new Date(data.date);
      if (!isNaN(parsedDate.getTime())) {
        setSelectedDate(parsedDate);
      }
    }
    if (data?.suggestedCategoryId) {
      setSelectedCategoryId(data.suggestedCategoryId);
    }
    if (data?.currency && data.currency !== 'ARS') {
      const matchingOpt = visibleRateOptions.find(
        (o) => o.currency === data.currency,
      );
      if (matchingOpt) {
        handleSelectRateOption(matchingOpt.code);
      }
    } else {
      setRateOption('ARS');
    }
    if (Array.isArray(data?.items) && data.items.length > 0) {
      setItems(mapApiItemsToDraft(data.items));
    }

    setOcrNotice(
      data?.isFallback
        ? 'Borrador de prueba cargado. Revisá los datos antes de guardar.'
        : 'Datos extraídos del ticket. Revisá y confirmá antes de guardar.',
    );
    toast('Ticket escaneado correctamente');
    void refreshStatus();
  };

  const handleScanSampleReceipt = async () => {
    setScanSheetOpen(false);
    if (
      !isPro &&
      limits.scansMax !== null &&
      limits.scansUsed >= limits.scansMax
    ) {
      openPaywall('receipt_scans');
      return;
    }

    setScanningReceipt(true);
    setOcrNotice(null);
    try {
      const res = await apiClient.post(
        '/transactions/scan-receipt/sample',
        {},
        { timeout: 30000 },
      );
      applyScannedReceiptData(res.data);
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        openPaywall(limitFeature);
        return;
      }
      const msg =
        e.response?.data?.message || 'No se pudo escanear el ticket de prueba.';
      await showAlert({
        title: 'Error al escanear',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setScanningReceipt(false);
    }
  };

  const handleScanReceipt = async (source: 'camera' | 'gallery') => {
    setScanSheetOpen(false);
    if (
      !isPro &&
      limits.scansMax !== null &&
      limits.scansUsed >= limits.scansMax
    ) {
      openPaywall('receipt_scans');
      return;
    }

    try {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (perm.status !== 'granted') {
        await showAlert({
          title: 'Permiso necesario',
          message:
            source === 'camera'
              ? 'Habilitá el permiso de cámara para escanear tickets y facturas.'
              : 'Habilitá el permiso de galería para elegir una foto de tu ticket.',
        });
        return;
      }

      const pickerResult =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ['images'],
              quality: 0.5,
              allowsEditing: false,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              quality: 0.5,
              allowsEditing: false,
            });

      if (
        pickerResult.canceled ||
        !pickerResult.assets ||
        pickerResult.assets.length === 0
      ) {
        return;
      }

      const asset = pickerResult.assets[0];
      setScanningReceipt(true);
      setOcrNotice(null);

      const formData = new FormData();
      formData.append('file', {
        uri: asset.uri,
        name: asset.fileName || 'ticket.jpg',
        type: asset.mimeType || 'image/jpeg',
      } as any);

      const res = await apiClient.post('/transactions/scan-receipt', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 30000,
      });

      applyScannedReceiptData(res.data);
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        openPaywall(limitFeature);
        return;
      }
      const msg = e.response?.data?.message || 'No se pudo escanear el ticket.';
      await showAlert({
        title: 'Error al escanear',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setScanningReceipt(false);
    }
  };

  const activeRateMeta =
    visibleRateOptions.find((o) => o.code === rateOption) ??
    getRateMeta(rateOption);
  const parsedInputAmount = parseAmountInput(amount);
  const parsedExchangeRate = parseAmountInput(customRate);
  const convertedArsAmount =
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

  const filteredCategories = categories.filter(
    (c) =>
      c.type === type &&
      (!c.isHidden || (isEditing && c.id === selectedCategoryId)),
  );

  const handleDelete = async () => {
    const confirmed = await showConfirm({
      title: 'Eliminar movimiento',
      message:
        '¿Estás seguro de que querés eliminar este movimiento? Esta acción no se puede deshacer.',
      confirmText: 'Eliminar',
      destructive: true,
    });
    if (!confirmed) return;

    setDeleting(true);
    try {
      await apiClient.delete(`/transactions/${transaction.id}`);
      await awaitDashboardRefresh();
      navigation.goBack();
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'Error al eliminar la transacción';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleSubmit = async () => {
    if (submittingRef.current || isBusy) return;
    const parsedAmount = parseAmountInput(amount);
    if (!amount.trim() || isNaN(parsedAmount) || parsedAmount <= 0) {
      await showAlert({
        title: 'Monto inválido',
        message: 'Por favor ingresá un monto mayor a cero.',
      });
      return;
    }
    if (
      rateOption !== 'ARS' &&
      (isNaN(parsedExchangeRate) || parsedExchangeRate <= 0)
    ) {
      await showAlert({
        title: 'Cotización inválida',
        message: 'Por favor ingresá una cotización válida mayor a cero.',
      });
      return;
    }
    if (!selectedCategoryId) {
      await showAlert({
        title: 'Categoría requerida',
        message: 'Por favor seleccioná una categoría.',
      });
      return;
    }

    const finalArsAmount =
      rateOption === 'ARS'
        ? parsedAmount
        : inputInArs
          ? parsedAmount
          : +(parsedAmount * parsedExchangeRate).toFixed(2);
    const finalForeignAmount =
      rateOption === 'ARS'
        ? null
        : inputInArs
          ? (parsedAmount / parsedExchangeRate).toFixed(2)
          : parsedAmount.toFixed(2);

    const serializedItems = serializeDraftItems(items);
    if (items.length > 0 && serializedItems.length !== items.length) {
      await showAlert({
        title: 'Ítems incompletos',
        message:
          'Completá el concepto y un monto mayor a cero o eliminá las filas vacías.',
      });
      return;
    }

    const cleanTitle = title.trim();
    const cleanNotes = notes.trim();

    submittingRef.current = true;
    setLoading(true);
    try {
      const payload = {
        amount: finalArsAmount.toFixed(2),
        currency: activeRateMeta.currency,
        originalAmount: finalForeignAmount,
        exchangeRate:
          rateOption === 'ARS' ? null : parsedExchangeRate.toFixed(2),
        rateType: rateOption === 'ARS' ? null : rateOption,
        type,
        categoryId: selectedCategoryId,
        description: cleanTitle ? cleanTitle : isEditing ? null : undefined,
        notes: cleanNotes ? cleanNotes : isEditing ? null : undefined,
        date: selectedDate.toISOString(),
        ...(serializedItems.length > 0 || isEditing
          ? { items: serializedItems }
          : {}),
      };

      if (isEditing) {
        await apiClient.patch(`/transactions/${transaction.id}`, payload);
      } else {
        await apiClient.post('/transactions', payload);
      }
      try {
        await awaitDashboardRefresh();
      } catch {
        // La transacción ya se guardó; el dashboard refrescará en focus
      }
      navigation.goBack();
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        openPaywall(limitFeature);
        return;
      }
      const msg =
        e.response?.data?.message || 'Error al guardar la transacción';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const cardStyle = {
    backgroundColor: colors.bgCard,
    marginHorizontal: 20,
    marginBottom: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0.2 : 0.035,
    shadowRadius: 12,
    elevation: 2,
  };

  const headerTitle = isEditing
    ? 'Editar movimiento'
    : type === 'INCOME'
      ? 'Nuevo ingreso'
      : 'Nuevo gasto';

  const submitLabel = isEditing
    ? 'Guardar cambios'
    : type === 'INCOME'
      ? 'Guardar ingreso'
      : 'Guardar gasto';

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 20,
          paddingTop: Math.max(insets.top + 10, 44),
          paddingBottom: 14,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            disabled={isBusy}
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
              opacity: isBusy ? 0.5 : 1,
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
            numberOfLines={1}
          >
            {headerTitle}
          </Text>
        </View>

        {isEditing ? (
          <TouchableOpacity
            testID="delete-transaction-button"
            onPress={handleDelete}
            disabled={isBusy}
            accessibilityLabel="Eliminar movimiento"
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              backgroundColor: `${colors.expense}18`,
              borderWidth: 1,
              borderColor: `${colors.expense}40`,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: isBusy ? 0.6 : 1,
            }}
          >
            {deleting ? (
              <Spinner size={18} color={colors.expense} />
            ) : (
              <Trash2 size={18} color={colors.expense} />
            )}
          </TouchableOpacity>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity
              testID="voice-expense-open-button"
              onPress={handleOpenVoiceModal}
              disabled={isBusy}
              activeOpacity={0.8}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 11,
                paddingVertical: 8,
                borderRadius: 12,
                backgroundColor: colors.bgCard,
                borderWidth: 1,
                borderColor: colors.border,
                opacity: isBusy ? 0.5 : 1,
              }}
            >
              <Mic size={15} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: colors.textPrimary,
                }}
              >
                Voz
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="scan-receipt-open-button"
              onPress={() => setScanSheetOpen(true)}
              disabled={isBusy}
              activeOpacity={0.8}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 12,
                backgroundColor: colors.brandLight,
                borderWidth: 1,
                borderColor: `${colors.brand}35`,
                opacity: isBusy ? 0.5 : 1,
              }}
            >
              <ScanLine size={15} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: colors.brand,
                }}
              >
                Ticket
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 28 }}
      >
        {linkedGroupName && (
          <View
            testID="transaction-linked-group-banner"
            style={{
              marginHorizontal: 20,
              marginBottom: 12,
              paddingHorizontal: 13,
              paddingVertical: 9,
              borderRadius: 12,
              backgroundColor: isDark
                ? 'rgba(129, 140, 248, 0.16)'
                : 'rgba(99, 102, 241, 0.1)',
              borderWidth: 1,
              borderColor: isDark
                ? 'rgba(129, 140, 248, 0.35)'
                : 'rgba(99, 102, 241, 0.28)',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Users size={14} color={isDark ? '#818CF8' : '#6366F1'} />
            <Text
              style={{
                flex: 1,
                fontFamily: 'Inter_600SemiBold',
                fontSize: 12,
                color: isDark ? '#818CF8' : '#6366F1',
              }}
              numberOfLines={1}
            >
              Grupo: {linkedGroupName}
            </Text>
          </View>
        )}

        {/* Inline OCR feedback banner (only while scanning or right after scan) */}
        {(scanningReceipt || ocrNotice) && (
          <View
            style={{
              marginHorizontal: 20,
              marginBottom: 12,
              paddingHorizontal: 14,
              paddingVertical: 11,
              borderRadius: 14,
              backgroundColor: colors.brandLight,
              borderWidth: 1,
              borderColor: `${colors.brand}35`,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            {scanningReceipt ? (
              <>
                <Spinner size={16} color={colors.brand} />
                <Text
                  style={{
                    flex: 1,
                    fontFamily: 'Inter_500Medium',
                    fontSize: 12,
                    color: colors.brand,
                  }}
                >
                  Leyendo comprobante...
                </Text>
              </>
            ) : (
              <>
                <ScanLine size={15} color={colors.brand} />
                <Text
                  style={{
                    flex: 1,
                    fontFamily: 'Inter_500Medium',
                    fontSize: 12,
                    color: colors.brand,
                  }}
                >
                  {ocrNotice}
                </Text>
                <TouchableOpacity
                  onPress={() => setOcrNotice(null)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={15} color={colors.brand} />
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        {/* Hero Card: Type switch + Clean Large Amount + Compact Currency Pill */}
        <View
          pointerEvents={isBusy ? 'none' : 'auto'}
          style={{ opacity: isBusy ? 0.65 : 1 }}
        >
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
          convertedArsAmount={convertedArsAmount}
          convertedForeignAmount={convertedForeignAmount}
          amountColor={type === 'INCOME' ? colors.income : colors.textPrimary}
          autoFocusAmount={!isEditing}
          disabled={isBusy}
          containerStyle={{ marginHorizontal: 20, marginBottom: 14 }}
          topSlot={
            <View
              style={{
                flexDirection: 'row',
                backgroundColor: colors.bgInput,
                padding: 4,
                borderRadius: 13,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
              }}
            >
              <TouchableOpacity
                testID="type-expense-tab"
                onPress={() => {
                  setType('EXPENSE');
                  const firstExpense = categories.find(
                    (c) => c.type === 'EXPENSE' && !c.isHidden,
                  );
                  setSelectedCategoryId(firstExpense?.id ?? null);
                }}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  alignItems: 'center',
                  borderRadius: 10,
                  backgroundColor:
                    type === 'EXPENSE' ? colors.bgCard : 'transparent',
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 1 },
                  shadowOpacity: type === 'EXPENSE' ? (isDark ? 0.25 : 0.06) : 0,
                  shadowRadius: 3,
                  elevation: type === 'EXPENSE' ? 1 : 0,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 13,
                    color:
                      type === 'EXPENSE' ? colors.brand : colors.textMuted,
                  }}
                >
                  Gasto
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="type-income-tab"
                onPress={() => {
                  setType('INCOME');
                  const firstIncome = categories.find(
                    (c) => c.type === 'INCOME' && !c.isHidden,
                  );
                  setSelectedCategoryId(firstIncome?.id ?? null);
                }}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  alignItems: 'center',
                  borderRadius: 10,
                  backgroundColor:
                    type === 'INCOME' ? colors.bgCard : 'transparent',
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 1 },
                  shadowOpacity: type === 'INCOME' ? (isDark ? 0.25 : 0.06) : 0,
                  shadowRadius: 3,
                  elevation: type === 'INCOME' ? 1 : 0,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 13,
                    color:
                      type === 'INCOME' ? colors.income : colors.textMuted,
                  }}
                >
                  Ingreso
                </Text>
              </TouchableOpacity>
            </View>
          }
        />

        {/* Primary Details Card: Title Input + Compact Inline Date/Time Pill */}
        <View style={{ ...cardStyle, padding: 14 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}
            >
              {type === 'INCOME' ? 'Ingreso' : 'Gasto'}
            </Text>

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: colors.bgInput,
                borderWidth: 1,
                borderColor:
                  showDatePicker || showTimePicker
                    ? colors.brand
                    : colors.border,
                borderRadius: 10,
                overflow: 'hidden',
              }}
            >
              <TouchableOpacity
                testID="date-picker-button"
                onPress={() => {
                  setShowTimePicker(false);
                  setShowDatePicker((prev) => !prev);
                }}
                activeOpacity={0.75}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 9,
                  paddingVertical: 5,
                  backgroundColor: showDatePicker
                    ? colors.brandLight
                    : 'transparent',
                }}
              >
                <Calendar size={12} color={colors.brand} />
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 12,
                    color: showDatePicker ? colors.brand : colors.textPrimary,
                  }}
                >
                  {formattedDate}
                </Text>
              </TouchableOpacity>

              <View
                style={{
                  width: 1,
                  height: 14,
                  backgroundColor: colors.border,
                }}
              />

              <TouchableOpacity
                testID="time-picker-button"
                onPress={() => {
                  setShowDatePicker(false);
                  setShowTimePicker((prev) => !prev);
                }}
                activeOpacity={0.75}
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 5,
                  backgroundColor: showTimePicker
                    ? colors.brandLight
                    : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontVariant: ['tabular-nums'],
                    fontSize: 12,
                    color: showTimePicker ? colors.brand : colors.textSecondary,
                  }}
                >
                  {formattedTime}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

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
              height: 44,
              overflow: 'hidden',
            }}
          >
            <TextInput
              testID="transaction-title-input"
              value={title}
              onChangeText={setTitle}
              editable={!isBusy}
              maxLength={200}
              returnKeyType="done"
              style={{
                flex: 1,
                fontFamily: 'Inter_500Medium',
                fontSize: 15,
                color: colors.textPrimary,
                paddingVertical: 0,
              }}
            />
            {title.length > 0 && (
              <TouchableOpacity
                onPress={() => setTitle('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={16} color={colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>

          {showDatePicker && (
            <View style={{ marginTop: 10 }}>
              <DateTimePicker
                value={selectedDate}
                mode="date"
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                maximumDate={maxPickerDate}
                themeVariant={isDark ? 'dark' : 'light'}
                onChange={(_, date) => {
                  if (Platform.OS !== 'ios') setShowDatePicker(false);
                  if (date) {
                    const merged = new Date(date);
                    merged.setHours(
                      selectedDate.getHours(),
                      selectedDate.getMinutes(),
                    );
                    setSelectedDate(merged);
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
            <View style={{ marginTop: 10 }}>
              <DateTimePicker
                value={selectedDate}
                mode="time"
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                is24Hour
                themeVariant={isDark ? 'dark' : 'light'}
                onChange={(_, time) => {
                  if (Platform.OS !== 'ios') setShowTimePicker(false);
                  if (time) {
                    const merged = new Date(selectedDate);
                    merged.setHours(time.getHours(), time.getMinutes());
                    setSelectedDate(merged);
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

        {/* Category Card (clearly separated grouping tag) */}
        <View style={{ ...cardStyle, padding: 16 }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 12,
            }}
          >
            <View>
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                }}
              >
                Categoría
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => navigation.navigate('AddCategory')}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: colors.brand,
                }}
              >
                + Nueva
              </Text>
            </TouchableOpacity>
          </View>

          {fetchingCategories ? (
            <View style={{ alignItems: 'center', marginVertical: 16 }}>
              <Spinner size={22} color={colors.brand} />
            </View>
          ) : filteredCategories.length === 0 ? (
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 13,
                color: colors.textMuted,
                textAlign: 'center',
                paddingVertical: 12,
              }}
            >
              No hay categorías. Creá una nueva con el botón de arriba.
            </Text>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {filteredCategories.map((cat) => {
                const catColor = getCategoryColor(cat.icon, cat.name);
                const isSelected = selectedCategoryId === cat.id;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    testID={`category-pill-${cat.id}`}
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
          )}
        </View>

        {/* Optional Items Breakdown (Expense only) */}
        {type === 'EXPENSE' && (
          <ExpenseItemsEditor
            items={items}
            onChange={setItems}
            currencySymbol={rateOption === 'ARS' ? '$' : activeRateMeta.symbol}
            expenseTotal={
              rateOption === 'ARS' ? convertedArsAmount : convertedForeignAmount
            }
            onSyncTotal={(itemsSum) => {
              setInputInArs(false);
              setAmount(formatNumberToAmountInput(itemsSum));
            }}
            disabled={isBusy}
            containerStyle={{ ...cardStyle, padding: 16 }}
          />
        )}

        {/* Notes (collapsed by default to reduce visual density) */}
        <View style={{ ...cardStyle, padding: 16 }}>
          {!notesExpanded ? (
            <TouchableOpacity
              testID="transaction-notes-toggle"
              disabled={isBusy}
              onPress={() => setNotesExpanded(true)}
              activeOpacity={0.75}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 10,
                    backgroundColor: colors.bgInput,
                    borderWidth: 1,
                    borderColor: colors.borderSubtle,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <AlignLeft size={15} color={colors.textSecondary} />
                </View>
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 14,
                    color: colors.textPrimary,
                  }}
                >
                  Agregar nota
                </Text>
              </View>
              <Plus size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ) : (
            <View>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: colors.textMuted,
                    textTransform: 'uppercase',
                    letterSpacing: 0.5,
                  }}
                >
                  Notas
                </Text>
                {notes.trim().length === 0 && (
                  <TouchableOpacity
                    disabled={isBusy}
                    onPress={() => setNotesExpanded(false)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_500Medium',
                        fontSize: 12,
                        color: colors.textMuted,
                      }}
                    >
                      Ocultar
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              <TextInput
                testID="transaction-notes-input"
                value={notes}
                onChangeText={setNotes}
                editable={!isBusy}
                multiline
                maxLength={500}
                numberOfLines={3}
                style={{
                  width: '100%',
                  minHeight: 74,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.bgInput,
                  fontSize: 14,
                  fontFamily: 'Inter_400Regular',
                  color: colors.textPrimary,
                  textAlignVertical: 'top',
                }}
              />
            </View>
          )}
        </View>
        </View>
      </ScrollView>

      {/* Bottom Sticky Save Bar */}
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
          testID="save-transaction-button"
          onPress={handleSubmit}
          disabled={isBusy}
          activeOpacity={0.85}
          style={{
            width: '100%',
            backgroundColor: type === 'INCOME' ? colors.income : colors.brand,
            opacity: isBusy ? 0.8 : 1,
            borderRadius: 15,
            paddingVertical: 16,
            flexDirection: 'row',
            gap: 10,
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: type === 'INCOME' ? colors.income : colors.brand,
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
                {isEditing ? 'Guardando cambios...' : 'Guardando...'}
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
              {submitLabel}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Receipt Scan Bottom Sheet */}
      <Modal
        visible={scanSheetOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setScanSheetOpen(false)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            justifyContent: 'flex-end',
          }}
          onPress={() => setScanSheetOpen(false)}
        >
          <Pressable
            onPress={() => {}}
            style={{
              backgroundColor: colors.bgCard,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingTop: 16,
              paddingHorizontal: 20,
              paddingBottom: 34,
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
                marginBottom: 16,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ScanLine size={18} color={colors.brand} />
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 18,
                    color: colors.textPrimary,
                  }}
                >
                  Escanear ticket
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: isPro
                    ? `${colors.income}18`
                    : colors.brandLight,
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 8,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: isPro ? colors.income : colors.brand,
                  }}
                >
                  {isPro
                    ? 'Ilimitado'
                    : `${remainingScans ?? 0} de ${limits.scansMax ?? 3} este mes`}
                </Text>
              </View>
            </View>

            <View style={{ gap: 10 }}>
              <TouchableOpacity
                testID="scan-receipt-camera-button"
                onPress={() => handleScanReceipt('camera')}
                activeOpacity={0.8}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderRadius: 14,
                  backgroundColor: colors.brandLight,
                  borderWidth: 1,
                  borderColor: `${colors.brand}35`,
                }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    backgroundColor: colors.brand,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Camera size={18} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 14,
                      color: colors.textPrimary,
                    }}
                  >
                    Sacar foto con cámara
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 12,
                      color: colors.textSecondary,
                    }}
                  >
                    Detecta comercio, total, fecha e ítems automáticamente
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                testID="scan-receipt-gallery-button"
                onPress={() => handleScanReceipt('gallery')}
                activeOpacity={0.8}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderRadius: 14,
                  backgroundColor: colors.bgInput,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    backgroundColor: colors.bgCard,
                    borderWidth: 1,
                    borderColor: colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ImageIcon size={18} color={colors.textSecondary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 14,
                      color: colors.textPrimary,
                    }}
                  >
                    Elegir de galería
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 12,
                      color: colors.textMuted,
                    }}
                  >
                    Seleccioná una foto de comprobante ya guardada
                  </Text>
                </View>
              </TouchableOpacity>

              {__DEV__ && (
                <TouchableOpacity
                  testID="scan-receipt-sample-button"
                  onPress={handleScanSampleReceipt}
                  activeOpacity={0.8}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    padding: 14,
                    borderRadius: 14,
                    backgroundColor: colors.bgInput,
                    borderWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: `${colors.brand}60`,
                  }}
                >
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      backgroundColor: colors.brandLight,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <ScanLine size={18} color={colors.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 14,
                        color: colors.brand,
                      }}
                    >
                      Ticket de prueba (DEV)
                    </Text>
                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 12,
                        color: colors.textMuted,
                      }}
                    >
                      Usa documentation/IMG_7265.jpeg en el simulador
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <VoiceExpenseModal
        visible={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        onParsed={applyVoiceExpenseData}
        remainingFreeUses={remainingVoiceUses}
        onQuotaExceeded={() => openPaywall('voice_entries')}
      />
    </KeyboardAvoidingView>
  );
};
