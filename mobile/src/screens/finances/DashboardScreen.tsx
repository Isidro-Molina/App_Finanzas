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
import apiClient from '../../api/client';
import { SpendingChart } from '../../components/SpendingChart';
import { BudgetsSection, BudgetItem } from '../../components/BudgetsSection';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { Info, X, ChevronLeft, ChevronRight, ChevronDown, AlertCircle, RefreshCw, Search, Upload, ScanLine, List } from 'lucide-react-native';
import { formatCurrency, formatAmount } from '../../utils/currency';
import { getRateMeta, formatForeignAmount } from '../../utils/exchangeRates';
import { getCategoryColor } from '../../utils/categoryColors';
import { registerDashboardRefresh, wasDashboardJustSynced } from '../../utils/syncEvents';
import { filterTransactions } from '../../utils/transactionSearch';

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

interface SummaryData {
  month: number;
  year: number;
  totalIncome: number;
  totalExpense: number;
  balance: number;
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
  type: 'INCOME' | 'EXPENSE';
  date: string;
  category: {
    name: string;
    icon: string | null; // used to store color hex
  };
  items?: TransactionItemRow[];
}

interface Budget {
  id: string;
  amount: number;
  spent: number;
  remaining: number;
  pctUsed: number;
}

const Skeleton = ({ width, height, borderRadius, marginBottom = 0, style = {} }: any) => {
  const { colors, isDark } = useTheme();
  return (
    <View
      style={{
        width,
        height,
        borderRadius,
        marginBottom,
        backgroundColor: isDark ? '#334155' : '#E2E8F0',
        ...style
      }}
    />
  );
};

export const DashboardScreen = () => {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const { isPro, openPaywall } = useSubscription();

  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tooltipTx, setTooltipTx] = useState<Transaction | null>(null);
  const [hasError, setHasError] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTransactions = useMemo(
    () => filterTransactions(transactions, searchQuery),
    [transactions, searchQuery],
  );
  const isSearching = searchQuery.trim().length > 0;

  // Month navigation
  const now = new Date();
  const [currentMonth, setCurrentMonth] = useState(now.getMonth() + 1);
  const [currentYear, setCurrentYear] = useState(now.getFullYear());
  const [pickerYear, setPickerYear] = useState(now.getFullYear());
  const activeFetchIdRef = useRef(0);

  const goToPrevMonth = () => {
    setLoading(true);
    if (currentMonth === 1) { setCurrentMonth(12); setCurrentYear((y) => y - 1); }
    else setCurrentMonth((m) => m - 1);
  };
  const goToNextMonth = () => {
    const isCurrentMonth = currentMonth === now.getMonth() + 1 && currentYear === now.getFullYear();
    if (isCurrentMonth) return; // can't go forward beyond today
    setLoading(true);
    if (currentMonth === 12) { setCurrentMonth(1); setCurrentYear((y) => y + 1); }
    else setCurrentMonth((m) => m + 1);
  };
  const isCurrentMonth = currentMonth === now.getMonth() + 1 && currentYear === now.getFullYear();

  const fetchData = useCallback(async () => {
    const fetchId = ++activeFetchIdRef.current;
    setHasError(false);
    try {
      const [summaryRes, txRes, budgetRes] = await Promise.all([
        apiClient.get(`/transactions/summary?month=${currentMonth}&year=${currentYear}`),
        apiClient.get(`/transactions?month=${currentMonth}&year=${currentYear}`),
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

  const totalIncome = summary?.totalIncome ?? 0;
  const totalSpent = summary?.totalExpense ?? 0;
  // Bar: spending ratio vs income (only meaningful if income > 0)
  const hasIncome = totalIncome > 0;
  const spentPct = hasIncome ? Math.min(100, Math.round((totalSpent / totalIncome) * 100)) : 0;
  const balance = totalIncome - totalSpent;

  if (loading && !refreshing) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        {/* Top bar */}
        <View style={{ paddingHorizontal: 20, paddingTop: 60, paddingBottom: 16 }}>
          <Skeleton width={150} height={28} borderRadius={8} marginBottom={8} />
          <Skeleton width={100} height={18} borderRadius={6} />
        </View>

        {/* Card */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          <Skeleton width="100%" height={140} borderRadius={20} />
        </View>

        {/* Donut chart */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <View style={{ backgroundColor: colors.bgCard, borderRadius: 20, paddingVertical: 20, paddingHorizontal: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 3, elevation: 1 }}>
            <Skeleton width={130} height={18} borderRadius={6} marginBottom={4} />
            <Skeleton width={60} height={12} borderRadius={4} marginBottom={16} />

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              {/* Donut ring */}
              <View style={{ width: 140, height: 140, borderRadius: 70, borderWidth: 22, borderColor: isDark ? '#334155' : '#E2E8F0', backgroundColor: 'transparent' }} />
              
              {/* Legend lines */}
              <View style={{ flex: 1, gap: 12 }}>
                {[1, 2, 3, 4].map((i) => (
                  <View key={i} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                      <Skeleton width={8} height={8} borderRadius={4} />
                      <Skeleton width={80} height={12} borderRadius={4} />
                    </View>
                    <Skeleton width={24} height={12} borderRadius={4} />
                  </View>
                ))}
              </View>
            </View>
          </View>
        </View>

        {/* Header txs */}
        <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
          <Skeleton width={120} height={20} borderRadius={6} />
        </View>

        {/* Txs list */}
        <View style={{ paddingHorizontal: 20, gap: 8 }}>
          {[1, 2, 3, 4].map((i) => (
            <View key={i} style={{ backgroundColor: colors.bgCard, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Skeleton width={42} height={42} borderRadius={12} />
              <View style={{ flex: 1 }}>
                <Skeleton width={60} height={14} borderRadius={4} marginBottom={8} />
                <Skeleton width={120} height={16} borderRadius={4} marginBottom={4} />
                <Skeleton width={80} height={12} borderRadius={4} />
              </View>
              <Skeleton width={60} height={20} borderRadius={6} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  const monthName = new Date(currentYear, currentMonth - 1, 1).toLocaleString('es-AR', { month: 'long' });
  const yearStr = currentYear;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />
        }
      >
        {/* Top bar — month navigation + quick actions */}
        <View style={{ paddingHorizontal: 20, paddingTop: 60, paddingBottom: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 22, color: colors.textPrimary }}>
              Mis Finanzas
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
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
                  gap: 5,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: 10,
                  backgroundColor: colors.bgCard,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Upload size={14} color={colors.brand} />
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textPrimary }}>
                  Importar
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  navigation.navigate('AddTransaction', {
                    initialMonth: currentMonth,
                    initialYear: currentYear,
                  })
                }
                activeOpacity={0.8}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: 10,
                  backgroundColor: colors.brandLight,
                  borderWidth: 1,
                  borderColor: `${colors.brand}30`,
                }}
              >
                <ScanLine size={14} color={colors.brand} />
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.brand }}>
                  Ticket
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          {/* Month navigator */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <TouchableOpacity onPress={goToPrevMonth} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <ChevronLeft size={16} color={colors.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setPickerYear(currentYear);
                setIsDatePickerOpen(true);
              }}
              activeOpacity={0.7}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 8,
                backgroundColor: colors.brandLight,
              }}
            >
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.brand }}>
                {monthName.charAt(0).toUpperCase() + monthName.slice(1)} {yearStr}
              </Text>
              <ChevronDown size={14} color={colors.brand} />
            </TouchableOpacity>
            <TouchableOpacity onPress={goToNextMonth} disabled={isCurrentMonth} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <ChevronRight size={16} color={isCurrentMonth ? colors.borderSubtle : colors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>

        {hasError && (
          <View
            style={{
              marginHorizontal: 20,
              marginBottom: 16,
              backgroundColor: colors.bgCard,
              borderRadius: 16,
              padding: 20,
              alignItems: 'center',
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <AlertCircle size={32} color="#EF4444" style={{ marginBottom: 8 }} />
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
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: '#fff' }}>
                Reintentar
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Spending card — always shows total spent, bar only if income exists */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          <LinearGradient
            colors={['#1D4ED8', '#2563EB', '#3B82F6']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              borderRadius: 20,
              padding: 24,
              paddingBottom: 20,
              shadowColor: '#2563EB',
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.32,
              shadowRadius: 32,
              elevation: 8,
            }}
          >
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 11, color: 'rgba(255,255,255,0.7)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Gastos del Mes
            </Text>
            <Text style={{ fontFamily: 'Outfit_800ExtraBold', fontSize: 42, color: '#fff', marginBottom: hasIncome ? 16 : 0, letterSpacing: -0.5 }}>
              {formatCurrency(totalSpent)}
            </Text>

            {hasIncome && (
              <>
                {/* Progress bar: spent vs income */}
                <View style={{ height: 6, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden', marginBottom: 8 }}>
                  <View style={{ height: '100%', width: `${spentPct}%`, borderRadius: 99, backgroundColor: spentPct >= 90 ? '#FCA5A5' : '#fff' }} />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 11, color: 'rgba(255,255,255,0.65)' }}>
                    {spentPct}% de tus ingresos
                  </Text>
                  <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 11, color: balance >= 0 ? 'rgba(255,255,255,0.85)' : '#FCA5A5' }}>
                    {balance >= 0 ? `Disponible: ${formatCurrency(balance)}` : `Excedido: ${formatCurrency(Math.abs(balance))}`}
                  </Text>
                </View>
              </>
            )}
          </LinearGradient>
        </View>

        {/* Donut chart */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <SpendingChart categories={summary?.byCategory ?? []} totalExpense={summary?.totalExpense ?? 0} />
        </View>

        {/* Presupuestos del mes */}
        <BudgetsSection
          budgets={budgets as unknown as BudgetItem[]}
          month={currentMonth}
          year={currentYear}
          onChanged={fetchData}
        />

        {/* Expenses header + search */}
        <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 15, color: colors.textPrimary }}>
              Últimos Gastos
            </Text>
            {isSearching && (
              <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 12, color: colors.textMuted }}>
                {filteredTransactions.length} de {transactions.length}
              </Text>
            )}
          </View>

          {(transactions.length > 0 || isSearching) && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: colors.bgCard,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: isSearching ? colors.brand : colors.border,
                paddingHorizontal: 12,
                paddingVertical: Platform.OS === 'ios' ? 10 : 6,
                gap: 8,
              }}
            >
              <Search size={16} color={isSearching ? colors.brand : colors.textMuted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Buscar por descripción, categoría o monto"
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
                  onPress={() => setSearchQuery('')}
                  accessibilityLabel="Limpiar búsqueda"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X size={16} color={colors.textMuted} />
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {/* Expenses list */}
        <View style={{ paddingHorizontal: 20, gap: 8 }}>
          {transactions.length === 0 ? (
            <View style={{ backgroundColor: colors.bgCard, borderRadius: 14, padding: 24, alignItems: 'center' }}>
              <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.textMuted }}>
                Aún no hay transacciones este mes.
              </Text>
            </View>
          ) : filteredTransactions.length === 0 ? (
            <View style={{ backgroundColor: colors.bgCard, borderRadius: 14, padding: 24, alignItems: 'center', gap: 10 }}>
              <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 14, color: colors.textSecondary, textAlign: 'center' }}>
                No encontramos movimientos para &quot;{searchQuery.trim()}&quot;.
              </Text>
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 10,
                  backgroundColor: colors.brandLight,
                }}
              >
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: colors.brand }}>
                  Limpiar búsqueda
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            filteredTransactions.map((tx) => {
              const isIncome = tx.type === 'INCOME';
              const catColor = getCategoryColor(tx.category?.icon, tx.category?.name);
              const hasDescription = Boolean(tx.description && tx.description.trim());
              const itemsCount = tx.items?.length ?? 0;
              const isForeign = Boolean(tx.currency && tx.currency !== 'ARS' && tx.originalAmount);
              const rateMeta = isForeign ? getRateMeta(tx.rateType, tx.currency) : null;

              return (
                <TouchableOpacity
                  key={tx.id}
                  activeOpacity={0.7}
                  onPress={() => navigation.navigate('AddTransaction', { transaction: tx })}
                  style={{
                    backgroundColor: colors.bgCard,
                    borderRadius: 14,
                    paddingVertical: 14,
                    paddingHorizontal: 16,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    shadowColor: '#000',
                    shadowOffset: { width: 0, height: 1 },
                    shadowOpacity: 0.05,
                    shadowRadius: 3,
                    elevation: 1,
                  }}
                >
                  {/* Color dot instead of emoji */}
                  <View
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 12,
                      backgroundColor: `${catColor}22`,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: catColor }} />
                  </View>

                  <View style={{ flex: 1 }}>
                    {/* Category tag + Currency / Rate badge */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 3 }}>
                      <View style={{ backgroundColor: `${catColor}18`, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                        <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 10, color: catColor }}>
                          {tx.category?.name || 'Sin categoría'}
                        </Text>
                      </View>
                      {isForeign && rateMeta && (
                        <View style={{ backgroundColor: colors.brandLight, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: `${colors.brand}25` }}>
                          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 10, color: colors.brand }}>
                            {rateMeta.badge}
                          </Text>
                        </View>
                      )}
                      {itemsCount > 0 && (
                        <TouchableOpacity
                          onPress={() => setTooltipTx(tx)}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.bgSubtle, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}
                        >
                          <List size={10} color={colors.textSecondary} />
                          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 10, color: colors.textSecondary }}>
                            {itemsCount} {itemsCount === 1 ? 'ítem' : 'ítems'}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {(hasDescription || itemsCount > 0) && (
                        <TouchableOpacity onPress={() => setTooltipTx(tx)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                          <Info size={14} color={colors.textMuted} />
                        </TouchableOpacity>
                      )}
                    </View>

                    <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 14, color: colors.textPrimary, marginBottom: 1 }}>
                      {tx.description || tx.category?.name || 'Transacción'}
                    </Text>
                    <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted }}>
                      {new Date(tx.date).toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })}
                      {isForeign && tx.exchangeRate ? ` · TC $${Math.round(Number(tx.exchangeRate)).toLocaleString('es-AR')}` : ''}
                    </Text>
                  </View>

                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 15, color: isIncome ? colors.income : colors.expense }}>
                      {isIncome ? '+' : '-'}${formatAmount(Math.abs(Number(tx.amount)))}
                    </Text>
                    {isForeign && (
                      <Text style={{ fontFamily: 'Inter_500Medium', fontSize: 11, color: colors.brand, marginTop: 2 }}>
                        {formatForeignAmount(tx.originalAmount, tx.currency)}
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* FAB — único botón de agregar */}
      <TouchableOpacity
        onPress={() =>
          navigation.navigate('AddTransaction', {
            initialMonth: currentMonth,
            initialYear: currentYear,
          })
        }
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
          shadowOpacity: 0.45,
          shadowRadius: 20,
          elevation: 5,
        }}
      >
        <Text style={{ color: '#fff', fontSize: 28, fontWeight: '300', lineHeight: 32, marginTop: -2 }}>+</Text>
      </TouchableOpacity>

      {/* Tooltip modal para descripción */}
      <Modal visible={!!tooltipTx} transparent animationType="fade" onRequestClose={() => setTooltipTx(null)}>
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 }}
          onPress={() => setTooltipTx(null)}
        >
          <Pressable
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 20,
              padding: 24,
              width: '100%',
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 10 },
              shadowOpacity: 0.15,
              shadowRadius: 20,
              elevation: 10,
            }}
            onPress={() => {}}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
              <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 16, color: colors.textPrimary, flex: 1, marginRight: 12 }}>
                {tooltipTx?.category?.name || 'Detalle'}
              </Text>
              <TouchableOpacity onPress={() => setTooltipTx(null)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            {tooltipTx?.description ? (
              <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>
                {tooltipTx.description}
              </Text>
            ) : null}
            {tooltipTx?.items && tooltipTx.items.length > 0 && (
              <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.borderSubtle, gap: 6 }}>
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Desglose ({tooltipTx.items.length})
                </Text>
                {tooltipTx.items.map((it) => (
                  <View key={it.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textPrimary, flex: 1 }} numberOfLines={1}>
                      {Number(it.quantity) !== 1 ? `${Number(it.quantity)}x ` : ''}{it.name}
                    </Text>
                    <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: colors.textSecondary }}>
                      {tooltipTx.currency && tooltipTx.currency !== 'ARS'
                        ? formatForeignAmount(it.total, tooltipTx.currency)
                        : formatCurrency(it.total)}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted, marginTop: 12 }}>
              {tooltipTx ? new Date(tooltipTx.date).toLocaleDateString('es-AR', { day: '2-digit', month: 'long', year: 'numeric' }) : ''}
            </Text>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal selector de mes y año */}
      <Modal
        visible={isDatePickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsDatePickerOpen(false)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.4)',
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
            {/* Header del modal */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 18, color: colors.textPrimary }}>
                Seleccionar Período
              </Text>
              <TouchableOpacity onPress={() => setIsDatePickerOpen(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Selector de año */}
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
              <Text style={{ fontFamily: 'Outfit_800ExtraBold', fontSize: 18, color: colors.brand }}>
                {pickerYear}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  if (pickerYear < now.getFullYear()) setPickerYear((y) => y + 1);
                }}
                disabled={pickerYear >= now.getFullYear()}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <ChevronRight
                  size={20}
                  color={pickerYear >= now.getFullYear() ? colors.borderSubtle : colors.textPrimary}
                />
              </TouchableOpacity>
            </View>

            {/* Grilla de 12 meses */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
              {MONTH_NAMES.map((name, index) => {
                const monthNum = index + 1;
                const isFuture = pickerYear === now.getFullYear() && index > now.getMonth();
                const isSelected = pickerYear === currentYear && monthNum === currentMonth;

                return (
                  <TouchableOpacity
                    key={name}
                    disabled={isFuture}
                    onPress={() => {
                      setIsDatePickerOpen(false);
                      setLoading(true);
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
                        fontFamily: isSelected ? 'Inter_700Bold' : 'Inter_500Medium',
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


