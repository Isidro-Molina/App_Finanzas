import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Platform,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import DateTimePicker from '@react-native-community/datetimepicker';
import {
  ArrowLeft,
  Calendar,
  Users,
  Check,
  X,
  ScanLine,
  Camera,
  Image as ImageIcon,
  Lock,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useDialog } from '../../context/DialogContext';
import { useCategories } from '../../context/CategoriesContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import { extractPlanLimitFeature } from '../../utils/billingErrors';
import { formatCurrency } from '../../utils/currency';
import { Spinner } from '../../components/Spinner';
import { UserAvatar } from '../../components/UserAvatar';
import { CurrencyAmountHero } from '../../components/CurrencyAmountHero';
import {
  DraftExpenseItem,
  ExpenseItemsEditor,
  mapApiItemsToDraft,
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
  RATE_OPTIONS,
  RateOptionCode,
  ExchangeRateItem,
  fetchExchangeRates,
  getRateMeta,
  getVisibleRateOptions,
} from '../../utils/exchangeRates';
import { formatShortDateChip } from '../../utils/transactionDisplay';

interface Member {
  user: { id: string; name: string; email: string; avatarUrl?: string | null };
  role: string;
}

interface ParticipantSplit {
  userId: string;
  name: string;
  avatarUrl?: string | null;
  included: boolean;
  amount: string;
  isPaidByOther?: boolean;
}

export const AddGroupExpenseScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { groupId, expense: editingExpense } = route.params || {};
  const isEditing = Boolean(editingExpense?.id);
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const { showAlert, toast } = useDialog();
  const insets = useSafeInsetsSafe();
  const subscription = useSubscription();
  const isPro = subscription?.isPro ?? false;
  const limits = subscription?.limits ?? { scansUsed: 0, scansMax: 3 };
  const openPaywall = subscription?.openPaywall;
  const refreshStatus = subscription?.refreshStatus;

  const rawInitialRateCode: RateOptionCode =
    editingExpense?.rateType &&
    RATE_OPTIONS.some((r) => r.code === editingExpense.rateType)
      ? (editingExpense.rateType as RateOptionCode)
      : editingExpense?.currency === 'USD'
        ? user?.regionCode && user.regionCode !== 'AR'
          ? 'OFICIAL'
          : 'TARJETA'
        : editingExpense?.currency
          ? getRateMeta(null, editingExpense.currency).code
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

  const hasPaidOtherSplits = Boolean(
    isEditing &&
      Array.isArray(editingExpense?.splits) &&
      editingExpense.splits.some(
        (s: any) => s.userId !== user?.id && Boolean(s.isPaid),
      ),
  );

  const [description, setDescription] = useState<string>(
    editingExpense?.description || '',
  );
  const [amount, setAmount] = useState<string>(
    editingExpense?.originalAmount && initialRateCode !== 'ARS'
      ? formatNumberToAmountInput(
          Math.abs(Number(editingExpense.originalAmount)),
        )
      : editingExpense?.amount
        ? formatNumberToAmountInput(Math.abs(Number(editingExpense.amount)))
        : '',
  );
  const [rateOption, setRateOption] =
    useState<RateOptionCode>(initialRateCode);
  const [inputInArs, setInputInArs] = useState<boolean>(false);
  const [ratesMap, setRatesMap] = useState<Record<string, ExchangeRateItem>>(
    {},
  );
  const [loadingRates, setLoadingRates] = useState(false);
  const [customRate, setCustomRate] = useState<string>(
    editingExpense?.exchangeRate
      ? formatNumberToAmountInput(Number(editingExpense.exchangeRate))
      : '',
  );
  const [selectedDate, setSelectedDate] = useState<Date>(() =>
    editingExpense?.date ? new Date(editingExpense.date) : new Date(),
  );
  const [maxPickerDate] = useState(() => new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const { categories: allCategories } = useCategories();
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    editingExpense?.categoryId || editingExpense?.category?.id || null,
  );
  const categories = useMemo(
    () =>
      allCategories.filter(
        (c) =>
          c.type === 'EXPENSE' &&
          (!c.isHidden || (isEditing && c.id === selectedCategoryId)),
      ),
    [allCategories, isEditing, selectedCategoryId],
  );
  const pendingCategoryIdsRef = useRef<Set<string> | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [scanSheetOpen, setScanSheetOpen] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const isBusy = loading || scanningReceipt;

  const [splitEqual, setSplitEqual] = useState(true);
  const [participants, setParticipants] = useState<ParticipantSplit[]>([]);
  const [defaultSplitPercentages, setDefaultSplitPercentages] = useState<
    Record<string, number> | null
  >(null);
  const [defaultSplitBanner, setDefaultSplitBanner] = useState<string | null>(
    null,
  );
  const [items, setItems] = useState<DraftExpenseItem[]>(() =>
    mapApiItemsToDraft(editingExpense?.items),
  );

  const remainingScans =
    !isPro && limits.scansMax !== null
      ? Math.max(0, limits.scansMax - limits.scansUsed)
      : null;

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

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [membersRes, fetchedRates] = await Promise.all([
          apiClient.get(`/groups/${groupId}`),
          fetchExchangeRates(),
        ]);
        setRatesMap(fetchedRates);

        const members: Member[] = membersRes.data.members || [];
        const existingSplits: Array<{
          userId: string;
          amountOwed: string | number;
          isPaid?: boolean;
          user?: { id: string; name: string; avatarUrl?: string | null };
        }> = editingExpense?.splits || [];

        if (isEditing && existingSplits.length > 0) {
          const splitByUserId = new Map(
            existingSplits.map((s) => [s.userId, s]),
          );
          const mergedParticipants: ParticipantSplit[] = members.map((m) => {
            const match = splitByUserId.get(m.user.id);
            return {
              userId: m.user.id,
              name: m.user.name,
              avatarUrl: m.user.avatarUrl ?? null,
              included: Boolean(match),
              amount: match
                ? formatNumberToAmountInput(Number(match.amountOwed))
                : '',
              isPaidByOther: Boolean(
                match && match.isPaid && match.userId !== user?.id,
              ),
            };
          });

          // Si un split pertenece a alguien que salió del grupo, conservarlo visible
          const memberIdSet = new Set(members.map((m) => m.user.id));
          for (const sp of existingSplits) {
            if (!memberIdSet.has(sp.userId)) {
              mergedParticipants.push({
                userId: sp.userId,
                name: sp.user?.name || 'Ex miembro',
                avatarUrl: sp.user?.avatarUrl ?? null,
                included: true,
                amount: formatNumberToAmountInput(Number(sp.amountOwed)),
                isPaidByOther: Boolean(sp.isPaid && sp.userId !== user?.id),
              });
            }
          }

          setParticipants(mergedParticipants);

          // Detectar si los splits existentes corresponden a una división equitativa
          const expTotal = Number(editingExpense.amount) || 0;
          const includedCountInit = existingSplits.length;
          if (includedCountInit > 0 && expTotal > 0) {
            const perPerson = expTotal / includedCountInit;
            const looksEqual = existingSplits.every(
              (s) => Math.abs(Number(s.amountOwed) - perPerson) <= 0.02,
            );
            setSplitEqual(looksEqual);
          }
        } else {
          const defaultCfg = membersRes.data?.defaultSplitConfig as
            | {
                mode?: 'EQUAL' | 'PERCENTAGE';
                participants?: Array<{
                  userId: string;
                  included: boolean;
                  percentage?: number;
                }>;
              }
            | null
            | undefined;

          if (
            defaultCfg &&
            Array.isArray(defaultCfg.participants) &&
            defaultCfg.participants.length > 0
          ) {
            const ruleByUser = new Map(
              defaultCfg.participants.map((p) => [p.userId, p]),
            );
            const preloaded: ParticipantSplit[] = members.map((m) => {
              const saved = ruleByUser.get(m.user.id);
              return {
                userId: m.user.id,
                name: m.user.name,
                avatarUrl: m.user.avatarUrl ?? null,
                included: saved ? Boolean(saved.included) : false,
                amount: '',
              };
            });

            // Fallback seguro si ninguno quedó incluido (ej: cambiaron los miembros)
            const hasAnyIncluded = preloaded.some((p) => p.included);
            const finalParticipants = hasAnyIncluded
              ? preloaded
              : preloaded.map((p) => ({ ...p, included: true }));

            setParticipants(finalParticipants);

            if (defaultCfg.mode === 'PERCENTAGE' && hasAnyIncluded) {
              const pctMap: Record<string, number> = {};
              let pctSum = 0;
              for (const p of finalParticipants) {
                if (p.included) {
                  const pct = Number(ruleByUser.get(p.userId)?.percentage ?? 0);
                  pctMap[p.userId] = pct;
                  pctSum += pct;
                }
              }
              if (Math.abs(pctSum - 100) <= 0.1) {
                setDefaultSplitPercentages(pctMap);
                setSplitEqual(false);
                setDefaultSplitBanner(
                  'División por defecto aplicada (porcentajes del grupo)',
                );
              } else {
                setSplitEqual(true);
                setDefaultSplitBanner(
                  'Participantes por defecto precargados',
                );
              }
            } else {
              setSplitEqual(true);
              setDefaultSplitBanner(
                'División por defecto aplicada (participantes del grupo)',
              );
            }
          } else {
            setParticipants(
              members.map((m) => ({
                userId: m.user.id,
                name: m.user.name,
                avatarUrl: m.user.avatarUrl ?? null,
                included: true,
                amount: '',
              })),
            );
          }
        }
      } catch (e) {
        console.error('Error loading members:', e);
      } finally {
        setLoadingMembers(false);
      }
    };
    fetchData();
  }, [groupId]);

  // Auto-seleccionar categoría por defecto o la recién creada vía "+ Nueva"
  useEffect(() => {
    if (pendingCategoryIdsRef.current) {
      const newlyCreated = categories.find(
        (c) => !pendingCategoryIdsRef.current?.has(c.id),
      );
      if (newlyCreated) {
        setSelectedCategoryId(newlyCreated.id);
        pendingCategoryIdsRef.current = null;
        return;
      }
    }

    if (!selectedCategoryId && categories.length > 0) {
      const otros = categories.find((c) => c.name === 'Otros');
      setSelectedCategoryId(otros ? otros.id : categories[0].id);
    }
  }, [categories, selectedCategoryId]);

  const handleOpenQuickAddCategory = () => {
    pendingCategoryIdsRef.current = new Set(categories.map((c) => c.id));
    navigation.navigate('AddCategory', {
      defaultType: 'EXPENSE',
      lockType: true,
    });
  };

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

  const applyScannedReceiptData = (data: any) => {
    if (data?.amount && Number(data.amount) > 0) {
      setAmount(formatNumberToAmountInput(Number(data.amount)));
    }
    if (data?.merchant || data?.description) {
      setDescription(data.merchant || data.description);
    }
    if (data?.date) {
      const parsedDate = new Date(data.date);
      if (!isNaN(parsedDate.getTime())) {
        setSelectedDate(parsedDate);
      }
    }
    if (data?.suggestedCategoryId) {
      const matchesExpenseCat = categories.some(
        (c) => c.id === data.suggestedCategoryId,
      );
      if (matchesExpenseCat) {
        setSelectedCategoryId(data.suggestedCategoryId);
      }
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
      setCustomRate('');
      setInputInArs(false);
    }
    if (Array.isArray(data?.items) && data.items.length > 0) {
      setItems(mapApiItemsToDraft(data.items));
    }

    setOcrNotice(
      data?.isFallback
        ? 'Borrador de prueba cargado. Revisá los datos antes de guardar.'
        : 'Datos extraídos del ticket. Revisá y confirmá antes de guardar.',
    );
    toast?.('Ticket escaneado correctamente');
    void refreshStatus?.();
  };

  const handleScanSampleReceipt = async () => {
    setScanSheetOpen(false);
    if (
      !isPro &&
      limits.scansMax !== null &&
      limits.scansUsed >= limits.scansMax
    ) {
      openPaywall?.('receipt_scans');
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
        openPaywall?.(limitFeature);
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
      openPaywall?.('receipt_scans');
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
        openPaywall?.(limitFeature);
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
    if (hasPaidOtherSplits) return;
    setDefaultSplitPercentages(null);
    setParticipants((prev) =>
      prev.map((p) =>
        p.userId === userId ? { ...p, included: !p.included } : p,
      ),
    );
  };

  const updateCustomAmount = (userId: string, val: string) => {
    if (hasPaidOtherSplits) return;
    setDefaultSplitPercentages(null);
    const formatted = formatAmountInput(val);
    setParticipants((prev) =>
      prev.map((p) => (p.userId === userId ? { ...p, amount: formatted } : p)),
    );
  };

  // Recalcular montos automáticamente cuando hay porcentajes por defecto activos
  useEffect(() => {
    if (!defaultSplitPercentages || splitEqual || isEditing) return;
    if (totalParsed <= 0) {
      setParticipants((prev) => prev.map((p) => ({ ...p, amount: '' })));
      return;
    }

    setParticipants((prev) => {
      const includedIds = prev.filter((p) => p.included).map((p) => p.userId);
      if (includedIds.length === 0) return prev;

      let allocated = 0;
      const computedById = new Map<string, number>();
      includedIds.forEach((uid, idx) => {
        if (idx === includedIds.length - 1) {
          computedById.set(uid, +(totalParsed - allocated).toFixed(2));
        } else {
          const pct = defaultSplitPercentages[uid] ?? 0;
          const share = Math.round(totalParsed * (pct / 100) * 100) / 100;
          allocated += share;
          computedById.set(uid, share);
        }
      });

      return prev.map((p) => {
        if (!p.included) return { ...p, amount: '' };
        const share = computedById.get(p.userId) ?? 0;
        return {
          ...p,
          amount: share > 0 ? formatNumberToAmountInput(share) : '',
        };
      });
    });
  }, [totalParsed, defaultSplitPercentages, splitEqual, isEditing]);

  const customSum = includedParticipants.reduce(
    (acc, p) => acc + parseAmountInput(p.amount),
    0,
  );
  const customSumOk = !splitEqual
    ? Math.abs(customSum - totalParsed) <= 0.02
    : true;

  const handleSubmit = async () => {
    if (submittingRef.current || isBusy) return;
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
    if (!hasPaidOtherSplits && !splitEqual && !customSumOk) {
      await showAlert({
        title: 'Montos incorrectos',
        message: `La suma (${formatCurrency(customSum)}) debe ser igual al total en pesos (${formatCurrency(totalParsed)}).`,
      });
      return;
    }
    if (
      !hasPaidOtherSplits &&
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

    submittingRef.current = true;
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

      if (isEditing) {
        const patchPayload: Record<string, any> = {
          description: description.trim(),
          date: selectedDate.toISOString(),
          categoryId: selectedCategoryId || undefined,
          items: serializedItems,
        };

        if (!hasPaidOtherSplits) {
          patchPayload.amount = totalParsed.toFixed(2);
          patchPayload.currency = activeRateMeta.currency;
          patchPayload.originalAmount =
            rateOption === 'ARS' ? null : convertedForeignAmount.toFixed(2);
          patchPayload.exchangeRate =
            rateOption === 'ARS' ? null : parsedExchangeRate.toFixed(2);
          patchPayload.rateType = rateOption === 'ARS' ? null : rateOption;
          patchPayload.splits = splits;
        }

        await apiClient.patch(
          `/groups/${groupId}/expenses/${editingExpense.id}`,
          patchPayload,
        );
        toast?.('Gasto actualizado correctamente');
      } else {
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
      }

      void awaitGroupDetailRefresh(groupId).catch(() => {});
      navigation.goBack();
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        openPaywall?.(limitFeature);
        return;
      }
      const msg =
        e.response?.data?.message ||
        (isEditing
          ? 'Error al actualizar el gasto del grupo'
          : 'Error al agregar el gasto al grupo');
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
          justifyContent: 'space-between',
          paddingHorizontal: 20,
          paddingTop: Math.max(insets.top + 10, 44),
          paddingBottom: 14,
          gap: 12,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            flex: 1,
          }}
        >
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
            {isEditing ? 'Editar gasto grupal' : 'Nuevo gasto grupal'}
          </Text>
        </View>

        {!isEditing && (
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
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 28 }}
      >
        {/* Paid splits lock notice when editing an expense with confirmed payments */}
        {hasPaidOtherSplits && (
          <View
            testID="paid-splits-lock-banner"
            style={{
              marginHorizontal: 20,
              marginBottom: 12,
              paddingHorizontal: 14,
              paddingVertical: 11,
              borderRadius: 14,
              backgroundColor: isDark
                ? 'rgba(245, 158, 11, 0.14)'
                : '#FFFBEB',
              borderWidth: 1,
              borderColor: isDark
                ? 'rgba(245, 158, 11, 0.35)'
                : '#FDE68A',
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 9,
            }}
          >
            <Lock size={15} color="#D97706" style={{ marginTop: 1 }} />
            <Text
              style={{
                flex: 1,
                fontFamily: 'Inter_500Medium',
                fontSize: 12,
                color: isDark ? '#FBBF24' : '#92400E',
                lineHeight: 17,
              }}
            >
              Este gasto ya tiene pagos confirmados por otros miembros. Podés
              editar el título, la fecha, la categoría y los ítems; para cambiar
              el monto o la división, primero marcalos como pendientes desde el
              detalle del gasto.
            </Text>
          </View>
        )}

        {/* Inline OCR feedback banner */}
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

        {/* Hero Amount + Compact Currency Selector */}
        <View
          pointerEvents={isBusy ? 'none' : 'auto'}
          style={{ opacity: isBusy ? 0.65 : 1 }}
        >
          <View style={{ opacity: hasPaidOtherSplits ? 0.72 : 1 }}>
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
              autoFocusAmount={!isEditing}
              disabled={isBusy || hasPaidOtherSplits}
              containerStyle={{ marginHorizontal: 20, marginBottom: 14 }}
            />
          </View>

          {/* Primary Details Card: Concept Input + Compact Inline Date/Time Pill */}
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
                Gasto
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
                      color: showTimePicker
                        ? colors.brand
                        : colors.textSecondary,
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
                testID="group-expense-title-input"
                value={description}
                onChangeText={setDescription}
                editable={!isBusy}
                returnKeyType="done"
                style={{
                  flex: 1,
                  fontFamily: 'Inter_500Medium',
                  fontSize: 15,
                  color: colors.textPrimary,
                  paddingVertical: 0,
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

          {/* Category Selector matching AddTransactionScreen with quick "+ Nueva" */}
          <View style={{ ...cardStyle, padding: 16 }}>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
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
                Categoría
              </Text>
              <TouchableOpacity
                testID="quick-add-category-button"
                onPress={handleOpenQuickAddCategory}
                disabled={isBusy}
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

            {categories.length === 0 ? (
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 13,
                  color: colors.textMuted,
                  textAlign: 'center',
                  paddingVertical: 8,
                }}
              >
                No hay categorías disponibles. Creá una con "+ Nueva".
              </Text>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {categories.map((cat) => {
                  const catColor = getCategoryColor(cat.icon, cat.name);
                  const isSelected = selectedCategoryId === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      testID={`group-category-pill-${cat.id}`}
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

          {/* Participants & Split */}
          <View
            style={{
              ...cardStyle,
              padding: 16,
              opacity: hasPaidOtherSplits ? 0.72 : 1,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
                gap: 10,
              }}
            >
              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
              >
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
                  disabled={hasPaidOtherSplits}
                  onPress={() => {
                    setDefaultSplitPercentages(null);
                    setSplitEqual(true);
                  }}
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
                  disabled={hasPaidOtherSplits}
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

            {defaultSplitBanner && !isEditing && (
              <View
                testID="default-split-applied-banner"
                style={{
                  backgroundColor: colors.brandLight,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  marginBottom: 12,
                  borderWidth: 1,
                  borderColor: `${colors.brand}25`,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_500Medium',
                    fontSize: 12,
                    color: colors.brand,
                  }}
                >
                  {defaultSplitBanner}
                </Text>
              </View>
            )}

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
                        disabled={hasPaidOtherSplits}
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

                      <UserAvatar
                        name={p.name}
                        avatarUrl={p.avatarUrl}
                        size={34}
                        borderRadius={10}
                        backgroundColor={
                          p.included ? colors.brandLight : colors.bgInput
                        }
                        textColor={p.included ? colors.brand : colors.textMuted}
                        borderWidth={1}
                        borderColor={
                          p.included
                            ? `${colors.brand}35`
                            : colors.borderSubtle
                        }
                        fontSize={13}
                        fontFamily="Outfit_700Bold"
                      />

                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontFamily: 'Inter_500Medium',
                            fontSize: 14,
                            color: p.included
                              ? colors.textPrimary
                              : colors.textMuted,
                          }}
                          numberOfLines={1}
                        >
                          {p.name}
                        </Text>
                        {p.isPaidByOther && (
                          <Text
                            style={{
                              fontFamily: 'Inter_500Medium',
                              fontSize: 11,
                              color: colors.income,
                            }}
                          >
                            Pago confirmado
                          </Text>
                        )}
                      </View>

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
                              editable={!isBusy && !hasPaidOtherSplits}
                              keyboardType="decimal-pad"
                              placeholder="0,00"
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
              if (hasPaidOtherSplits) return;
              setInputInArs(false);
              setAmount(formatNumberToAmountInput(itemsSum));
            }}
            disabled={isBusy}
            containerStyle={{ ...cardStyle, padding: 16 }}
          />
        </View>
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
          disabled={isBusy}
          activeOpacity={0.85}
          style={{
            width: '100%',
            backgroundColor: colors.brand,
            opacity: isBusy ? 0.8 : 1,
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
                {isEditing ? 'Guardando cambios...' : 'Guardando gasto...'}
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
              {isEditing ? 'Guardar cambios' : 'Guardar gasto grupal'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Receipt Scan Bottom Sheet (exact parity with AddTransactionScreen) */}
      <Modal
        visible={scanSheetOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setScanSheetOpen(false)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: 'rgba(0,0,0,0.45)' },
            ]}
            onPress={() => setScanSheetOpen(false)}
          />
          <View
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
              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
              >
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
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};
