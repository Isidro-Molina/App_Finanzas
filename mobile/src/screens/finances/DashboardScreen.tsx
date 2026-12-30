import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Modal,
  Pressable,
  Platform,
  TextInput,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  AlertCircle,
  RefreshCw,
  Search,
  Upload,
  List,
  Plus,
  AlignLeft,
  Pencil,
  Users,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { SpendingChart } from '../../components/SpendingChart';
import { BudgetsSection, BudgetItem } from '../../components/BudgetsSection';
import { useTheme } from '../../context/ThemeContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import { formatCurrency, formatAmount } from '../../utils/currency';
import { getRateMeta, formatForeignAmount } from '../../utils/exchangeRates';
import { getCategoryColor } from '../../utils/categoryColors';
import {
  registerDashboardRefresh,
  wasDashboardJustSynced,
} from '../../utils/syncEvents';
import { filterTransactions } from '../../utils/transactionSearch';
import {
  formatCompactTime,
  getTransactionDisplayTitle,
  groupTransactionsByDay,
} from '../../utils/transactionDisplay';

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

interface SummaryData {
  month: number;
  year: number;
  totalIncome: number;
  totalExpense: number;
  balance: number;
  expenseCount?: number;
  byCategory: Array<{
    name: string;
    icon: string | null;
    total: number;
    type: string;
  }>;
}

interface TransactionItemRow {
  id: string;
  name: string;
  quantity: string | number;
  unitPrice: string | number;
  total: string | number;
}

interface Transaction {
  id: string;
  amount: string;
  currency?: string;
  originalAmount?: string | null;
  exchangeRate?: string | null;
  rateType?: string | null;
  description: string | null;
  notes?: string | null;
  type: 'INCOME' | 'EXPENSE';
  date: string;
  category: {
    id?: string;
    name: string;
    icon: string | null;
  };
  items?: TransactionItemRow[];
  expenseSplit?: {
    id?: string;
    paidCurrency?: string | null;
    groupExpense?: {
      id?: string;
      group?: {
        id?: string;
        name: string;
      } | null;
    } | null;
  } | null;
}

interface Budget {
  id: string;
  amount: number;
  spent: number;
  remaining: number;
  pctUsed: number;
}

type TypeFilter = 'ALL' | 'EXPENSE' | 'INCOME';

const Skeleton = ({
  width,
  height,
  borderRadius,
  marginBottom = 0,
  style = {},
}: any) => {
  const { isDark } = useTheme();
  return (
    <View
      style={{
        width,
        height,
        borderRadius,
        marginBottom,
        backgroundColor: isDark ? '#334155' : '#E2E8F0',
        ...style,
      }}
    />
  );
};

export const DashboardScreen = () => {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const { isPro, openPaywall } = useSubscription();
  const insets = useSafeInsetsSafe();

  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [detailTx, setDetailTx] = useState<Transaction | null>(null);
  const [hasError, setHasError] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<
    string | null
  >(null);

  const now = new Date();
  const [currentMonth, setCurrentMonth] = useState(now.getMonth() + 1);
  const [currentYear, setCurrentYear] = useState(now.getFullYear());
  const [pickerYear, setPickerYear] = useState(now.getFullYear());
  const activeFetchIdRef = useRef(0);

  const filteredTransactions = useMemo(() => {
    let list = filterTransactions(transactions, searchQuery);
    if (typeFilter !== 'ALL') {
      list = list.filter((tx) => tx.type === typeFilter);
    }
    if (selectedCategoryFilter) {
      list = list.filter(
        (tx) =>
          (tx.category?.name || 'Sin categoría') === selectedCategoryFilter,
      );
    }
    return list;
  }, [transactions, searchQuery, typeFilter, selectedCategoryFilter]);

  const groupedTransactions = useMemo(
    () => groupTransactionsByDay(filteredTransactions),
    [filteredTransactions],
  );

  const isSearching = searchQuery.trim().length > 0;
  const hasActiveFilters =
    isSearching || typeFilter !== 'ALL' || selectedCategoryFilter !== null;

  const goToPrevMonth = () => {
    setLoading(true);
    setSelectedCategoryFilter(null);
    if (currentMonth === 1) {
      setCurrentMonth(12);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const goToNextMonth = () => {
    const isCurrent =
      currentMonth === now.getMonth() + 1 && currentYear === now.getFullYear();
    if (isCurrent) return;
    setLoading(true);
    setSelectedCategoryFilter(null);
    if (currentMonth === 12) {
      setCurrentMonth(1);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  const isCurrentMonth =
    currentMonth === now.getMonth() + 1 && currentYear === now.getFullYear();

  const fetchData = useCallback(async () => {
    const fetchId = ++activeFetchIdRef.current;
    setHasError(false);
    try {
      const [summaryRes, txRes, budgetRes] = await Promise.all([
        apiClient.get(
          `/transactions/summary?month=${currentMonth}&year=${currentYear}`,
        ),
        apiClient.get(
          `/transactions?month=${currentMonth}&year=${currentYear}`,
        ),
        apiClient.get(`/budgets?month=${currentMonth}&year=${currentYear}`),
      ]);
      if (fetchId !== activeFetchIdRef.current) return;
      setSummary(summaryRes.data);
      setTransactions(txRes.data);
      setBudgets(budgetRes.data);
    } catch (e) {
      if (fetchId !== activeFetchIdRef.current) return;
      console.error('Error cargando dashboard:', e);
      setHasError(true);
    } finally {
      if (fetchId === activeFetchIdRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [currentMonth, currentYear]);

  useEffect(() => {
    return registerDashboardRefresh(fetchData);
  }, [fetchData]);

  useFocusEffect(
    useCallback(() => {
      if (wasDashboardJustSynced()) return;
      fetchData();
    }, [fetchData]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setTypeFilter('ALL');
    setSelectedCategoryFilter(null);
  };

  const totalIncome = summary?.totalIncome ?? 0;
  const totalSpent = summary?.totalExpense ?? 0;
  const hasIncome = totalIncome > 0;
  const spentPct = hasIncome
    ? Math.min(100, Math.round((totalSpent / totalIncome) * 100))
    : 0;
  const balance = totalIncome - totalSpent;
  const expenseCount =
    summary?.expenseCount ??
    transactions.filter((tx) => tx.type === 'EXPENSE').length;

  if (loading && !refreshing) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        {/* Header + Month navigator */}
        <View
          style={{ paddingHorizontal: 20, paddingTop: Math.max(insets.top + 12, 50), paddingBottom: 14 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <Skeleton width={150} height={28} borderRadius={8} />
            <Skeleton width={88} height={32} borderRadius={11} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Skeleton width={30} height={30} borderRadius={9} />
            <Skeleton width={136} height={30} borderRadius={10} />
            <Skeleton width={30} height={30} borderRadius={9} />
          </View>
        </View>

        {/* Hero summary card */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}>
          <Skeleton width="100%" height={182} borderRadius={22} />
        </View>

        {/* Spending donut chart card */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 10 }}>
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 20,
              paddingVertical: 18,
              paddingHorizontal: 16,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
            }}
          >
            <Skeleton width={140} height={16} borderRadius={6} marginBottom={6} />
            <Skeleton width={160} height={11} borderRadius={4} marginBottom={14} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View
                style={{
                  width: 128,
                  height: 128,
                  borderRadius: 64,
                  borderWidth: 20,
                  borderColor: isDark ? '#334155' : '#E2E8F0',
                }}
              />
              <View style={{ flex: 1, gap: 11 }}>
                {[1, 2, 3, 4].map((i) => (
                  <View
                    key={i}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Skeleton width={84} height={12} borderRadius={4} />
                    <Skeleton width={52} height={12} borderRadius={4} />
                  </View>
                ))}
              </View>
            </View>
          </View>
        </View>

        {/* Límites por categoría section */}
        <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <Skeleton width={145} height={16} borderRadius={6} />
            <Skeleton width={102} height={28} borderRadius={10} />
          </View>
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 14,
              padding: 14,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Skeleton width={100} height={14} borderRadius={4} />
              <Skeleton width={16} height={14} borderRadius={4} />
            </View>
            <Skeleton width="100%" height={8} borderRadius={4} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Skeleton width={110} height={11} borderRadius={4} />
              <Skeleton width={95} height={11} borderRadius={4} />
            </View>
          </View>
        </View>

        {/* Movimientos header + Search bar + Filter pills */}
        <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Skeleton width={110} height={18} borderRadius={6} />
            <Skeleton width={24} height={14} borderRadius={4} />
          </View>
          <Skeleton width="100%" height={40} borderRadius={13} />
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Skeleton width={60} height={26} borderRadius={999} />
            <Skeleton width={64} height={26} borderRadius={999} />
            <Skeleton width={74} height={26} borderRadius={999} />
          </View>
        </View>

        {/* Grouped day label + transactions card */}
        <View style={{ paddingHorizontal: 20 }}>
          <Skeleton width={48} height={11} borderRadius={4} marginBottom={7} />
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 18,
              paddingVertical: 8,
              paddingHorizontal: 14,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              gap: 14,
            }}
          >
            {[1, 2].map((i) => (
              <View
                key={i}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingVertical: 8,
                }}
              >
                <Skeleton width={4} height={36} borderRadius={99} />
                <View style={{ flex: 1 }}>
                  <Skeleton width={135} height={15} borderRadius={4} marginBottom={6} />
                  <Skeleton width={95} height={11} borderRadius={4} />
                </View>
                <Skeleton width={70} height={18} borderRadius={6} />
              </View>
            ))}
          </View>
        </View>
      </View>
    );
  }

  const monthName = MONTH_NAMES[currentMonth - 1] ?? '';
  const monthLabel = `${monthName} ${currentYear}`;
  const detailTitleMeta = detailTx
    ? getTransactionDisplayTitle(detailTx)
    : null;
  const detailIsForeign = Boolean(
    detailTx?.currency &&
      detailTx.currency !== 'ARS' &&
      detailTx.originalAmount,
  );
  const detailRateMeta =
    detailTx && detailIsForeign
      ? getRateMeta(detailTx.rateType, detailTx.currency)
      : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
          />
        }
      >
        {/* Top bar — Title, Import action, Month selector */}
        <View
          style={{ paddingHorizontal: 20, paddingTop: Math.max(insets.top + 12, 50), paddingBottom: 14 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontSize: 24,
                color: colors.textPrimary,
                letterSpacing: -0.3,
              }}
            >
              Mis Finanzas
            </Text>

            <TouchableOpacity
              onPress={() => {
                if (!isPro) {
                  openPaywall('pdf_import');
                } else {
                  navigation.navigate('ImportStatements');
                }
              }}
              activeOpacity={0.8}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 11,
                paddingVertical: 7,
                borderRadius: 11,
                backgroundColor: colors.bgCard,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Upload size={14} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: colors.textPrimary,
                }}
              >
                Importar
              </Text>
            </TouchableOpacity>
          </View>

          {/* Compact Month Navigator */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity
              onPress={goToPrevMonth}
              accessibilityLabel="Mes anterior"
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{
                width: 30,
                height: 30,
                borderRadius: 9,
                backgroundColor: colors.bgCard,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronLeft size={15} color={colors.textSecondary} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setPickerYear(currentYear);
                setIsDatePickerOpen(true);
              }}
              activeOpacity={0.75}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 10,
                backgroundColor: colors.brandLight,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 13,
                  color: colors.brand,
                }}
              >
                {monthLabel}
              </Text>
              <ChevronDown size={14} color={colors.brand} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={goToNextMonth}
              disabled={isCurrentMonth}
              accessibilityLabel="Mes siguiente"
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{
                width: 30,
                height: 30,
                borderRadius: 9,
                backgroundColor: colors.bgCard,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: isCurrentMonth ? 0.4 : 1,
              }}
            >
              <ChevronRight size={15} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
        </View>

        {hasError && (
          <View
            style={{
              marginHorizontal: 20,
              marginBottom: 14,
              backgroundColor: colors.bgCard,
              borderRadius: 16,
              padding: 20,
              alignItems: 'center',
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <AlertCircle
              size={30}
              color={colors.expense}
              style={{ marginBottom: 8 }}
            />
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 15,
                color: colors.textPrimary,
                textAlign: 'center',
                marginBottom: 4,
              }}
            >
              No pudimos cargar los datos
            </Text>
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 13,
                color: colors.textMuted,
                textAlign: 'center',
                marginBottom: 14,
              }}
            >
              Revisá tu conexión con el servidor o intentá nuevamente.
            </Text>
            <TouchableOpacity
              onPress={() => {
                setLoading(true);
                fetchData();
              }}
              activeOpacity={0.8}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: colors.brand,
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: 10,
              }}
            >
              <RefreshCw size={14} color="#fff" />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 13,
                  color: '#fff',
                }}
              >
                Reintentar
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Monthly Overview Card: Expenses Hero + Income & Balance Strip */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}>
          <LinearGradient
            colors={
              isDark
                ? ['#1E3A8A', '#1D4ED8', '#2563EB']
                : ['#1D4ED8', '#2563EB', '#3B82F6']
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              borderRadius: 22,
              padding: 20,
              shadowColor: '#2563EB',
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: isDark ? 0.35 : 0.28,
              shadowRadius: 24,
              elevation: 7,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 4,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: 'rgba(255,255,255,0.78)',
                  textTransform: 'uppercase',
                  letterSpacing: 0.6,
                }}
              >
                Gastos de {monthName}
              </Text>
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 999,
                  backgroundColor: 'rgba(255,255,255,0.16)',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 10,
                    color: '#fff',
                  }}
                >
                  {expenseCount} {expenseCount === 1 ? 'gasto' : 'gastos'}
                </Text>
              </View>
            </View>

            <Text
              testID="dashboard-total-spent"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontFamily: 'Outfit_800ExtraBold',
                fontVariant: ['tabular-nums'],
                fontSize: 38,
                color: '#fff',
                letterSpacing: -0.8,
                marginBottom: 14,
              }}
            >
              {formatCurrency(totalSpent)}
            </Text>

            {hasIncome ? (
              <View
                style={{
                  backgroundColor: 'rgba(255,255,255,0.12)',
                  borderRadius: 14,
                  padding: 12,
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 11,
                        color: 'rgba(255,255,255,0.72)',
                      }}
                    >
                      Ingresos
                    </Text>
                    <Text
                      testID="dashboard-total-income"
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={{
                        fontFamily: 'Outfit_700Bold',
                        fontVariant: ['tabular-nums'],
                        fontSize: 15,
                        color: '#fff',
                        marginTop: 2,
                      }}
                    >
                      {formatCurrency(totalIncome)}
                    </Text>
                  </View>

                  <View
                    style={{
                      width: 1,
                      height: 28,
                      backgroundColor: 'rgba(255,255,255,0.2)',
                      marginHorizontal: 12,
                    }}
                  />

                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 11,
                        color: 'rgba(255,255,255,0.72)',
                      }}
                    >
                      {balance >= 0 ? 'Balance disponible' : 'Excedido'}
                    </Text>
                    <Text
                      testID="dashboard-balance"
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={{
                        fontFamily: 'Outfit_700Bold',
                        fontVariant: ['tabular-nums'],
                        fontSize: 15,
                        color: balance >= 0 ? '#A7F3D0' : '#FECACA',
                        marginTop: 2,
                      }}
                    >
                      {balance >= 0
                        ? formatCurrency(balance)
                        : `-${formatCurrency(Math.abs(balance))}`}
                    </Text>
                  </View>
                </View>

                <View>
                  <View
                    style={{
                      height: 5,
                      borderRadius: 99,
                      backgroundColor: 'rgba(255,255,255,0.2)',
                      overflow: 'hidden',
                      marginBottom: 5,
                    }}
                  >
                    <View
                      style={{
                        height: '100%',
                        width: `${spentPct}%`,
                        borderRadius: 99,
                        backgroundColor: spentPct >= 90 ? '#FCA5A5' : '#fff',
                      }}
                    />
                  </View>
                  <Text
                    style={{
                      fontFamily: 'Inter_500Medium',
                      fontSize: 11,
                      color: 'rgba(255,255,255,0.75)',
                    }}
                  >
                    {spentPct}% de tus ingresos del mes
                  </Text>
                </View>
              </View>
            ) : (
              <View
                style={{
                  backgroundColor: 'rgba(255,255,255,0.12)',
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 12,
                    color: 'rgba(255,255,255,0.82)',
                    flex: 1,
                  }}
                >
                  Sin ingresos registrados en {monthName.toLowerCase()}
                </Text>
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontVariant: ['tabular-nums'],
                    fontSize: 12,
                    color: '#fff',
                  }}
                >
                  $0,00
                </Text>
              </View>
            )}
          </LinearGradient>
        </View>

        {/* Spending Donut + Interactive Category Breakdown */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <SpendingChart
            categories={summary?.byCategory ?? []}
            totalExpense={summary?.totalExpense ?? 0}
            selectedCategoryName={selectedCategoryFilter}
            onSelectCategory={setSelectedCategoryFilter}
            onOpenAnalytics={() =>
              navigation.navigate('Analytics', {
                month: currentMonth,
                year: currentYear,
              })
            }
          />
        </View>

        {/* Monthly Category Budgets */}
        <BudgetsSection
          budgets={budgets as unknown as BudgetItem[]}
          month={currentMonth}
          year={currentYear}
          onChanged={fetchData}
        />

        {/* Movements Header, Search & Filters */}
        <View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 10 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontSize: 16,
                color: colors.textPrimary,
              }}
            >
              Movimientos
            </Text>
            <Text
              style={{
                fontFamily: 'Inter_500Medium',
                fontSize: 12,
                color: colors.textMuted,
              }}
            >
              {hasActiveFilters
                ? `${filteredTransactions.length} de ${transactions.length}`
                : `${transactions.length}`}
            </Text>
          </View>

          {(transactions.length > 0 || hasActiveFilters) && (
            <View style={{ gap: 10 }}>
              {/* Search Bar */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: colors.bgCard,
                  borderRadius: 13,
                  borderWidth: 1,
                  borderColor: isSearching ? colors.brand : colors.border,
                  paddingHorizontal: 12,
                  paddingVertical: Platform.OS === 'ios' ? 10 : 7,
                  gap: 8,
                }}
              >
                <Search
                  size={15}
                  color={isSearching ? colors.brand : colors.textMuted}
                />
                <TextInput
                  testID="dashboard-search-input"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Buscar por nombre, categoría, nota o monto"
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="search"
                  autoCorrect={false}
                  style={{
                    flex: 1,
                    fontFamily: 'Inter_400Regular',
                    fontSize: 13,
                    color: colors.textPrimary,
                    padding: 0,
                  }}
                />
                {isSearching && (
                  <TouchableOpacity
                    testID="dashboard-search-clear"
                    onPress={() => setSearchQuery('')}
                    accessibilityLabel="Limpiar búsqueda"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <X size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                )}
              </View>

              {/* Compact Type + Category Filter Pills */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                {(
                  [
                    { key: 'ALL', label: 'Todos' },
                    { key: 'EXPENSE', label: 'Gastos' },
                    { key: 'INCOME', label: 'Ingresos' },
                  ] as Array<{ key: TypeFilter; label: string }>
                ).map((tab) => {
                  const active = typeFilter === tab.key;
                  return (
                    <TouchableOpacity
                      key={tab.key}
                      testID={`filter-type-${tab.key}`}
                      onPress={() => setTypeFilter(tab.key)}
                      activeOpacity={0.75}
                      style={{
                        paddingHorizontal: 11,
                        paddingVertical: 5,
                        borderRadius: 999,
                        backgroundColor: active
                          ? colors.brand
                          : colors.bgCard,
                        borderWidth: 1,
                        borderColor: active ? colors.brand : colors.border,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: 'Inter_600SemiBold',
                          fontSize: 11,
                          color: active ? '#fff' : colors.textSecondary,
                        }}
                      >
                        {tab.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}

                {selectedCategoryFilter && (
                  <TouchableOpacity
                    testID="active-category-filter-chip"
                    onPress={() => setSelectedCategoryFilter(null)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 999,
                      backgroundColor: colors.brandLight,
                      borderWidth: 1,
                      borderColor: `${colors.brand}45`,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 11,
                        color: colors.brand,
                      }}
                    >
                      {selectedCategoryFilter}
                    </Text>
                    <X size={12} color={colors.brand} />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}
        </View>

        {/* Movements List Grouped by Day */}
        <View style={{ paddingHorizontal: 20, gap: 14 }}>
          {transactions.length === 0 ? (
            <View
              style={{
                backgroundColor: colors.bgCard,
                borderRadius: 18,
                padding: 26,
                alignItems: 'center',
                borderWidth: 1,
                borderColor: colors.borderSubtle,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 14,
                  color: colors.textSecondary,
                  marginBottom: 4,
                }}
              >
                Sin movimientos este mes
              </Text>
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 12,
                  color: colors.textMuted,
                  textAlign: 'center',
                }}
              >
                Tocá el botón + para registrar tu primer gasto o ingreso.
              </Text>
            </View>
          ) : filteredTransactions.length === 0 ? (
            <View
              style={{
                backgroundColor: colors.bgCard,
                borderRadius: 18,
                padding: 24,
                alignItems: 'center',
                gap: 10,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 14,
                  color: colors.textSecondary,
                  textAlign: 'center',
                }}
              >
                {isSearching
                  ? `No encontramos movimientos para "${searchQuery.trim()}".`
                  : 'No hay movimientos que coincidan con el filtro aplicado.'}
              </Text>
              <TouchableOpacity
                onPress={clearAllFilters}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 10,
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
                  Limpiar filtros
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            groupedTransactions.map((group) => (
              <View key={group.key}>
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: colors.textMuted,
                    textTransform: 'uppercase',
                    letterSpacing: 0.6,
                    marginBottom: 7,
                    paddingHorizontal: 4,
                  }}
                >
                  {group.label}
                </Text>

                <View
                  style={{
                    backgroundColor: colors.bgCard,
                    borderRadius: 18,
                    borderWidth: 1,
                    borderColor: colors.borderSubtle,
                    overflow: 'hidden',
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: isDark ? 0.18 : 0.03,
                    shadowRadius: 8,
                    elevation: 1,
                  }}
                >
                  {group.items.map((tx, idx) => {
                    const isIncome = tx.type === 'INCOME';
                    const catColor = getCategoryColor(
                      tx.category?.icon,
                      tx.category?.name,
                    );
                    const titleMeta = getTransactionDisplayTitle(tx);
                    const itemsCount = tx.items?.length ?? 0;
                    const hasNotes = Boolean(tx.notes && tx.notes.trim().length > 0);
                    const isForeign = Boolean(
                      tx.currency && tx.currency !== 'ARS' && tx.originalAmount,
                    );
                    const timeStr = formatCompactTime(tx.date);
                    const groupAccent = isDark ? '#818CF8' : '#6366F1';
                    const hasMetaFooter =
                      Boolean(titleMeta.groupName) || itemsCount > 0 || hasNotes;

                    return (
                      <View key={tx.id}>
                        {idx > 0 && (
                          <View
                            style={{
                              height: 1,
                              backgroundColor: colors.borderSubtle,
                              marginHorizontal: 14,
                            }}
                          />
                        )}
                        <TouchableOpacity
                          testID={`tx-row-${tx.id}`}
                          activeOpacity={0.7}
                          onPress={() =>
                            navigation.navigate('AddTransaction', {
                              transaction: tx,
                            })
                          }
                          style={{
                            paddingVertical: 13,
                            paddingHorizontal: 14,
                            flexDirection: 'row',
                            alignItems: 'stretch',
                            gap: 12,
                          }}
                        >
                          {/* Clean category color bar */}
                          <View
                            style={{
                              width: 4,
                              borderRadius: 99,
                              backgroundColor: catColor,
                              marginVertical: 2,
                              flexShrink: 0,
                            }}
                          />

                          {/* Aligned content column */}
                          <View style={{ flex: 1, minWidth: 0 }}>
                            {/* Line 1: Title + ARS Amount */}
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                              }}
                            >
                              <Text
                                testID={`tx-title-${tx.id}`}
                                style={{
                                  flex: 1,
                                  fontFamily: 'Inter_600SemiBold',
                                  fontSize: 15,
                                  color: colors.textPrimary,
                                }}
                                numberOfLines={1}
                              >
                                {titleMeta.title}
                              </Text>

                              <Text
                                style={{
                                  fontFamily: 'Outfit_700Bold',
                                  fontVariant: ['tabular-nums'],
                                  fontSize: 15,
                                  color: isIncome
                                    ? colors.income
                                    : colors.expense,
                                  flexShrink: 0,
                                }}
                              >
                                {isIncome ? '+' : '-'}$
                                {formatAmount(Math.abs(Number(tx.amount)))}
                              </Text>
                            </View>

                            {/* Line 2: Category · Time + Foreign Amount */}
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                                marginTop: 3,
                              }}
                            >
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 5,
                                  flex: 1,
                                  minWidth: 0,
                                }}
                              >
                                {titleMeta.hasCustomTitle && (
                                  <Text
                                    testID={`tx-category-badge-${tx.id}`}
                                    style={{
                                      fontFamily: 'Inter_500Medium',
                                      fontSize: 12,
                                      color: colors.textSecondary,
                                      flexShrink: 1,
                                    }}
                                    numberOfLines={1}
                                  >
                                    {titleMeta.categoryName}
                                  </Text>
                                )}

                                {titleMeta.hasCustomTitle && timeStr ? (
                                  <Text
                                    style={{
                                      fontFamily: 'Inter_400Regular',
                                      fontSize: 12,
                                      color: colors.textMuted,
                                    }}
                                  >
                                    ·
                                  </Text>
                                ) : null}

                                {timeStr ? (
                                  <Text
                                    style={{
                                      fontFamily: 'Inter_400Regular',
                                      fontVariant: ['tabular-nums'],
                                      fontSize: 12,
                                      color: colors.textMuted,
                                      flexShrink: 0,
                                    }}
                                  >
                                    {timeStr}
                                  </Text>
                                ) : null}
                              </View>

                              {isForeign && (
                                <Text
                                  testID={`tx-currency-badge-${tx.id}`}
                                  style={{
                                    fontFamily: 'Inter_500Medium',
                                    fontVariant: ['tabular-nums'],
                                    fontSize: 11,
                                    color: colors.brand,
                                    flexShrink: 0,
                                  }}
                                >
                                  {formatForeignAmount(
                                    tx.originalAmount,
                                    tx.currency,
                                  )}
                                </Text>
                              )}
                            </View>

                            {/* Line 3 (optional): Group tag, items, note */}
                            {hasMetaFooter && (
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  marginTop: 7,
                                  gap: 10,
                                }}
                              >
                                {titleMeta.groupName && (
                                  <View
                                    testID={`tx-group-badge-${tx.id}`}
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: 4,
                                      backgroundColor: `${groupAccent}16`,
                                      paddingHorizontal: 7,
                                      paddingVertical: 2.5,
                                      borderRadius: 6,
                                      flexShrink: 1,
                                    }}
                                  >
                                    <Users size={10} color={groupAccent} />
                                    <Text
                                      style={{
                                        fontFamily: 'Inter_600SemiBold',
                                        fontSize: 11,
                                        color: groupAccent,
                                        flexShrink: 1,
                                      }}
                                      numberOfLines={1}
                                    >
                                      {titleMeta.groupName}
                                    </Text>
                                  </View>
                                )}

                                {itemsCount > 0 && (
                                  <TouchableOpacity
                                    testID={`tx-items-badge-${tx.id}`}
                                    onPress={() => setDetailTx(tx)}
                                    hitSlop={{
                                      top: 6,
                                      bottom: 6,
                                      left: 4,
                                      right: 4,
                                    }}
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: 4,
                                      flexShrink: 0,
                                    }}
                                  >
                                    <List size={11} color={colors.textMuted} />
                                    <Text
                                      style={{
                                        fontFamily: 'Inter_500Medium',
                                        fontSize: 11,
                                        color: colors.textSecondary,
                                      }}
                                    >
                                      {itemsCount}{' '}
                                      {itemsCount === 1 ? 'ítem' : 'ítems'}
                                    </Text>
                                  </TouchableOpacity>
                                )}

                                {hasNotes && (
                                  <TouchableOpacity
                                    testID={`tx-notes-badge-${tx.id}`}
                                    onPress={() => setDetailTx(tx)}
                                    hitSlop={{
                                      top: 6,
                                      bottom: 6,
                                      left: 4,
                                      right: 4,
                                    }}
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: 4,
                                      flexShrink: 0,
                                    }}
                                  >
                                    <AlignLeft
                                      size={11}
                                      color={colors.textMuted}
                                    />
                                    <Text
                                      style={{
                                        fontFamily: 'Inter_500Medium',
                                        fontSize: 11,
                                        color: colors.textSecondary,
                                      }}
                                    >
                                      Nota
                                    </Text>
                                  </TouchableOpacity>
                                )}
                              </View>
                            )}
                          </View>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Primary FAB */}
      <TouchableOpacity
        testID="dashboard-add-fab"
        onPress={() =>
          navigation.navigate('AddTransaction', {
            initialMonth: currentMonth,
            initialYear: currentYear,
          })
        }
        accessibilityLabel="Agregar movimiento"
        activeOpacity={0.85}
        style={{
          position: 'absolute',
          bottom: Platform.OS === 'ios' ? 98 : 90,
          right: 20,
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: colors.brand,
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: colors.brand,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.4,
          shadowRadius: 18,
          elevation: 6,
        }}
      >
        <Plus size={26} color="#fff" strokeWidth={2.4} />
      </TouchableOpacity>

      {/* Transaction Detail Modal (items, notes, exchange rate, quick edit) */}
      <Modal
        visible={!!detailTx}
        transparent
        animationType="fade"
        onRequestClose={() => setDetailTx(null)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: 24,
          }}
          onPress={() => setDetailTx(null)}
        >
          <Pressable
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 22,
              padding: 22,
              width: '100%',
              maxWidth: 380,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 10 },
              shadowOpacity: 0.16,
              shadowRadius: 20,
              elevation: 10,
            }}
            onPress={() => {}}
          >
            {detailTx && detailTitleMeta && (
              <>
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    marginBottom: 10,
                    gap: 10,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: 'Outfit_700Bold',
                        fontSize: 18,
                        color: colors.textPrimary,
                      }}
                    >
                      {detailTitleMeta.title}
                    </Text>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 6,
                        marginTop: 6,
                      }}
                    >
                      <View
                        style={{
                          backgroundColor: `${getCategoryColor(detailTx.category?.icon, detailTx.category?.name)}18`,
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 7,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: 'Inter_600SemiBold',
                            fontSize: 11,
                            color: getCategoryColor(
                              detailTx.category?.icon,
                              detailTx.category?.name,
                            ),
                          }}
                        >
                          {detailTitleMeta.categoryName}
                        </Text>
                      </View>
                      {detailTitleMeta.groupName && (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            backgroundColor: isDark
                              ? 'rgba(129, 140, 248, 0.18)'
                              : 'rgba(99, 102, 241, 0.12)',
                            borderWidth: 1,
                            borderColor: isDark
                              ? 'rgba(129, 140, 248, 0.35)'
                              : 'rgba(99, 102, 241, 0.3)',
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 7,
                          }}
                        >
                          <Users
                            size={11}
                            color={isDark ? '#818CF8' : '#6366F1'}
                          />
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 11,
                              color: isDark ? '#818CF8' : '#6366F1',
                            }}
                          >
                            {detailTitleMeta.groupName}
                          </Text>
                        </View>
                      )}
                      {detailIsForeign && detailRateMeta && (
                        <View
                          style={{
                            backgroundColor: colors.brandLight,
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 7,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 11,
                              color: colors.brand,
                            }}
                          >
                            {detailRateMeta.badge}
                            {detailTx.exchangeRate
                              ? ` · TC $${Math.round(Number(detailTx.exchangeRate)).toLocaleString('es-AR')}`
                              : ''}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  <TouchableOpacity
                    onPress={() => setDetailTx(null)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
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

                <View
                  style={{
                    backgroundColor: colors.bgInput,
                    borderRadius: 14,
                    padding: 12,
                    marginBottom: 12,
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
                    {new Date(detailTx.date).toLocaleDateString('es-AR', {
                      day: '2-digit',
                      month: 'long',
                      year: 'numeric',
                    })}{' '}
                    · {formatCompactTime(detailTx.date)}
                  </Text>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text
                      style={{
                        fontFamily: 'Outfit_700Bold',
                        fontVariant: ['tabular-nums'],
                        fontSize: 16,
                        color:
                          detailTx.type === 'INCOME'
                            ? colors.income
                            : colors.expense,
                      }}
                    >
                      {detailTx.type === 'INCOME' ? '+' : '-'}$
                      {formatAmount(Math.abs(Number(detailTx.amount)))}
                    </Text>
                    {detailIsForeign && (
                      <Text
                        style={{
                          fontFamily: 'Inter_500Medium',
                          fontSize: 11,
                          color: colors.brand,
                        }}
                      >
                        {formatForeignAmount(
                          detailTx.originalAmount,
                          detailTx.currency,
                        )}
                      </Text>
                    )}
                  </View>
                </View>

                {detailTx.notes ? (
                  <View style={{ marginBottom: 12 }}>
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 11,
                        color: colors.textMuted,
                        textTransform: 'uppercase',
                        letterSpacing: 0.5,
                        marginBottom: 4,
                      }}
                    >
                      Nota
                    </Text>
                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 14,
                        color: colors.textSecondary,
                        lineHeight: 20,
                      }}
                    >
                      {detailTx.notes}
                    </Text>
                  </View>
                ) : null}

                {detailTx.items && detailTx.items.length > 0 && (
                  <View
                    style={{
                      marginBottom: 14,
                      paddingTop: 12,
                      borderTopWidth: 1,
                      borderTopColor: colors.borderSubtle,
                      gap: 7,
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
                      Desglose ({detailTx.items.length})
                    </Text>
                    {detailTx.items.map((it) => (
                      <View
                        key={it.id}
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: 'Inter_400Regular',
                            fontSize: 13,
                            color: colors.textPrimary,
                            flex: 1,
                          }}
                          numberOfLines={1}
                        >
                          {Number(it.quantity) !== 1
                            ? `${Number(it.quantity)}x `
                            : ''}
                          {it.name}
                        </Text>
                        <Text
                          style={{
                            fontFamily: 'Inter_600SemiBold',
                            fontVariant: ['tabular-nums'],
                            fontSize: 13,
                            color: colors.textSecondary,
                          }}
                        >
                          {detailTx.currency && detailTx.currency !== 'ARS'
                            ? formatForeignAmount(it.total, detailTx.currency)
                            : formatCurrency(it.total)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                <TouchableOpacity
                  onPress={() => {
                    const target = detailTx;
                    setDetailTx(null);
                    navigation.navigate('AddTransaction', {
                      transaction: target,
                    });
                  }}
                  activeOpacity={0.85}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    paddingVertical: 12,
                    borderRadius: 12,
                    backgroundColor: colors.brandLight,
                    borderWidth: 1,
                    borderColor: `${colors.brand}30`,
                  }}
                >
                  <Pencil size={14} color={colors.brand} />
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 13,
                      color: colors.brand,
                    }}
                  >
                    Editar movimiento
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Month & Year Picker Modal */}
      <Modal
        visible={isDatePickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsDatePickerOpen(false)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: 24,
          }}
          onPress={() => setIsDatePickerOpen(false)}
        >
          <Pressable
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 24,
              padding: 24,
              width: '100%',
              maxWidth: 360,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 10 },
              shadowOpacity: 0.15,
              shadowRadius: 24,
              elevation: 10,
            }}
            onPress={() => {}}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 20,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 18,
                  color: colors.textPrimary,
                }}
              >
                Seleccionar Período
              </Text>
              <TouchableOpacity
                onPress={() => setIsDatePickerOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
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

            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                backgroundColor: colors.bgInput,
                borderRadius: 14,
                paddingVertical: 8,
                paddingHorizontal: 12,
                marginBottom: 18,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <TouchableOpacity
                onPress={() => setPickerYear((y) => y - 1)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <ChevronLeft size={20} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text
                style={{
                  fontFamily: 'Outfit_800ExtraBold',
                  fontSize: 18,
                  color: colors.brand,
                }}
              >
                {pickerYear}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  if (pickerYear < now.getFullYear())
                    setPickerYear((y) => y + 1);
                }}
                disabled={pickerYear >= now.getFullYear()}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <ChevronRight
                  size={20}
                  color={
                    pickerYear >= now.getFullYear()
                      ? colors.borderSubtle
                      : colors.textPrimary
                  }
                />
              </TouchableOpacity>
            </View>

            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: 8,
                justifyContent: 'space-between',
              }}
            >
              {MONTH_NAMES.map((name, index) => {
                const monthNum = index + 1;
                const isFuture =
                  pickerYear === now.getFullYear() && index > now.getMonth();
                const isSelected =
                  pickerYear === currentYear && monthNum === currentMonth;

                return (
                  <TouchableOpacity
                    key={name}
                    disabled={isFuture}
                    onPress={() => {
                      setIsDatePickerOpen(false);
                      setLoading(true);
                      setSelectedCategoryFilter(null);
                      setCurrentMonth(monthNum);
                      setCurrentYear(pickerYear);
                    }}
                    style={{
                      width: '31%',
                      paddingVertical: 12,
                      borderRadius: 12,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: isSelected
                        ? colors.brand
                        : isFuture
                          ? 'transparent'
                          : colors.bgInput,
                      borderWidth: 1,
                      borderColor: isSelected
                        ? colors.brand
                        : isFuture
                          ? 'transparent'
                          : colors.border,
                      opacity: isFuture ? 0.3 : 1,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: isSelected
                          ? 'Inter_700Bold'
                          : 'Inter_500Medium',
                        fontSize: 13,
                        color: isSelected ? '#fff' : colors.textPrimary,
                      }}
                    >
                      {name.slice(0, 3)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};
