import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import Svg, { Rect, Line, Text as SvgText } from 'react-native-svg';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  BarChart3,
  AlertCircle,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { Spinner } from '../../components/Spinner';
import { useTheme } from '../../context/ThemeContext';
import { formatCurrency } from '../../utils/currency';
import { getCategoryColor } from '../../utils/categoryColors';
import { captureEvent } from '../../utils/analytics';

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

export interface MonthlyEvolutionPoint {
  month: number;
  label: string;
  income: number;
  expense: number;
  balance: number;
  transactionCount: number;
}

export interface CategoryTableRow {
  categoryId: string;
  name: string;
  icon: string | null;
  total: number;
  count: number;
  avgPerTx: number;
  sharePct: number;
  previousMonthTotal: number | null;
  deltaPct: number | null;
}

export interface AnalyticsResponse {
  year: number;
  month: number;
  monthlyEvolution: MonthlyEvolutionPoint[];
  monthComparison: {
    currentMonth: number;
    currentYear: number;
    previousMonth: number;
    previousYear: number;
    currentExpense: number;
    previousExpense: number;
    expenseDeltaPct: number | null;
    currentIncome: number;
    previousIncome: number;
    incomeDeltaPct: number | null;
    currentBalance: number;
    previousBalance: number;
  };
  annualTotals: {
    income: number;
    expense: number;
    balance: number;
    avgMonthlyExpense: number;
    avgMonthlyIncome: number;
    savingsRatePct: number;
  };
  monthlyCategories: CategoryTableRow[];
  annualCategories: CategoryTableRow[];
}

function formatCompactMoney(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${Math.round(value / 1_000)}k`;
  return `$${Math.round(value)}`;
}

export const AnalyticsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();

  const now = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(
    typeof route.params?.year === 'number'
      ? route.params.year
      : now.getFullYear(),
  );
  const [selectedMonth, setSelectedMonth] = useState<number>(
    typeof route.params?.month === 'number'
      ? route.params.month
      : now.getMonth() + 1,
  );
  const [tableScope, setTableScope] = useState<'MONTH' | 'YEAR'>('MONTH');

  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    captureEvent('analytics_viewed', {
      year: selectedYear,
      month: selectedMonth,
    });
  }, []);

  const fetchAnalytics = useCallback(async () => {
    setHasError(false);
    try {
      const res = await apiClient.get<AnalyticsResponse>(
        `/transactions/analytics?year=${selectedYear}&month=${selectedMonth}`,
      );
      setData(res.data);
    } catch {
      setHasError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedYear, selectedMonth]);

  useEffect(() => {
    setLoading(true);
    void fetchAnalytics();
  }, [fetchAnalytics]);

  const handleRefresh = () => {
    setRefreshing(true);
    void fetchAnalytics();
  };

  const chartWidth = Math.max(260, screenWidth - 72);
  const chartHeight = 168;
  const chartTopPad = 14;
  const chartBottomPad = 24;
  const plotHeight = chartHeight - chartTopPad - chartBottomPad;

  const maxMonthlyValue = useMemo(() => {
    if (!data) return 1;
    let peak = 0;
    for (const pt of data.monthlyEvolution) {
      if (pt.income > peak) peak = pt.income;
      if (pt.expense > peak) peak = pt.expense;
    }
    return peak > 0 ? peak : 1;
  }, [data]);

  const activePoint = useMemo(() => {
    if (!data) return null;
    return (
      data.monthlyEvolution.find((p) => p.month === selectedMonth) ??
      data.monthlyEvolution[0]
    );
  }, [data, selectedMonth]);

  const tableRows = useMemo(() => {
    if (!data) return [];
    return tableScope === 'MONTH'
      ? data.monthlyCategories
      : data.annualCategories;
  }, [data, tableScope]);

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0.2 : 0.035,
    shadowRadius: 12,
    elevation: 2,
  };

  const renderDeltaBadge = (
    deltaPct: number | null,
    invertGood = false,
  ) => {
    if (deltaPct === null || !Number.isFinite(deltaPct)) return null;
    const isUp = deltaPct > 0;
    const isNeutral = Math.abs(deltaPct) < 0.1;
    const isGood = isNeutral ? true : invertGood ? !isUp : isUp;
    const tint = isNeutral
      ? colors.textMuted
      : isGood
        ? colors.income
        : colors.expense;
    const bg = isNeutral
      ? colors.bgInput
      : isGood
        ? isDark
          ? 'rgba(52,211,153,0.16)'
          : '#ECFDF5'
        : isDark
          ? 'rgba(251,113,133,0.16)'
          : '#FEF2F2';

    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 3,
          backgroundColor: bg,
          paddingHorizontal: 7,
          paddingVertical: 3,
          borderRadius: 8,
        }}
      >
        {!isNeutral &&
          (isUp ? (
            <TrendingUp size={11} color={tint} />
          ) : (
            <TrendingDown size={11} color={tint} />
          ))}
        <Text
          style={{
            fontFamily: 'Inter_600SemiBold',
            fontSize: 11,
            color: tint,
            fontVariant: ['tabular-nums'],
          }}
        >
          {isUp ? '+' : ''}
          {deltaPct.toFixed(1)}%
        </Text>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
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
          <View>
            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontSize: 20,
                color: colors.textPrimary,
              }}
            >
              Análisis avanzado
            </Text>
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 12,
                color: colors.textMuted,
              }}
            >
              Evolución, comparativa y detalle
            </Text>
          </View>
        </View>

        {/* Selector de año */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: colors.bgCard,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 4,
            paddingVertical: 4,
            gap: 4,
          }}
        >
          <TouchableOpacity
            testID="analytics-prev-year"
            onPress={() => setSelectedYear((y) => y - 1)}
            style={{ padding: 4 }}
            accessibilityLabel="Año anterior"
          >
            <ChevronLeft size={16} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text
            testID="analytics-year-label"
            style={{
              fontFamily: 'Outfit_700Bold',
              fontSize: 14,
              color: colors.textPrimary,
              paddingHorizontal: 4,
              fontVariant: ['tabular-nums'],
            }}
          >
            {selectedYear}
          </Text>
          <TouchableOpacity
            testID="analytics-next-year"
            onPress={() => {
              if (selectedYear < now.getFullYear()) {
                setSelectedYear((y) => y + 1);
              }
            }}
            disabled={selectedYear >= now.getFullYear()}
            style={{
              padding: 4,
              opacity: selectedYear >= now.getFullYear() ? 0.35 : 1,
            }}
            accessibilityLabel="Año siguiente"
          >
            <ChevronRight size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      {loading && !refreshing ? (
        <View
          style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}
        >
          <Spinner size="large" color={colors.brand} />
        </View>
      ) : hasError || !data ? (
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: 28,
            gap: 12,
          }}
        >
          <AlertCircle size={32} color={colors.expense} />
          <Text
            style={{
              fontFamily: 'Outfit_700Bold',
              fontSize: 17,
              color: colors.textPrimary,
              textAlign: 'center',
            }}
          >
            No pudimos cargar tus gráficos
          </Text>
          <TouchableOpacity
            onPress={fetchAnalytics}
            style={{
              backgroundColor: colors.brand,
              paddingHorizontal: 18,
              paddingVertical: 10,
              borderRadius: 12,
            }}
          >
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 14,
                color: '#FFFFFF',
              }}
            >
              Reintentar
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingBottom: Math.max(insets.bottom + 28, 40),
            gap: 14,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.brand}
            />
          }
        >
          {/* 1. Comparativa Mensual */}
          <View style={cardStyle} testID="analytics-month-comparison">
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <View>
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 15,
                    color: colors.textPrimary,
                  }}
                >
                  Comparativa mensual
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 12,
                    color: colors.textMuted,
                    marginTop: 2,
                  }}
                >
                  {MONTH_NAMES[data.monthComparison.currentMonth - 1]} vs{' '}
                  {MONTH_NAMES[data.monthComparison.previousMonth - 1]}
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: colors.brandLight,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 8,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: colors.brand,
                  }}
                >
                  Ahorro anual {data.annualTotals.savingsRatePct}%
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              {/* Gastos */}
              <View
                style={{
                  flex: 1,
                  backgroundColor: colors.bgInput,
                  borderRadius: 14,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                  gap: 6,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 11,
                      color: colors.textMuted,
                      textTransform: 'uppercase',
                    }}
                  >
                    Gastos
                  </Text>
                  {renderDeltaBadge(data.monthComparison.expenseDeltaPct, true)}
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{
                    fontFamily: 'Outfit_800ExtraBold',
                    fontSize: 18,
                    color: colors.textPrimary,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {formatCurrency(data.monthComparison.currentExpense)}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 11,
                    color: colors.textMuted,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  Ant: {formatCurrency(data.monthComparison.previousExpense)}
                </Text>
              </View>

              {/* Ingresos */}
              <View
                style={{
                  flex: 1,
                  backgroundColor: colors.bgInput,
                  borderRadius: 14,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                  gap: 6,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 4,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 11,
                      color: colors.textMuted,
                      textTransform: 'uppercase',
                    }}
                  >
                    Ingresos
                  </Text>
                  {renderDeltaBadge(data.monthComparison.incomeDeltaPct, false)}
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{
                    fontFamily: 'Outfit_800ExtraBold',
                    fontSize: 18,
                    color: colors.income,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {formatCurrency(data.monthComparison.currentIncome)}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 11,
                    color: colors.textMuted,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  Ant: {formatCurrency(data.monthComparison.previousIncome)}
                </Text>
              </View>
            </View>

            {/* Promedios anuales compactos */}
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                marginTop: 12,
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: colors.borderSubtle,
              }}
            >
              <View>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 11,
                    color: colors.textMuted,
                  }}
                >
                  Gasto mensual promedio ({selectedYear})
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_700Bold',
                    fontSize: 13,
                    color: colors.textPrimary,
                    fontVariant: ['tabular-nums'],
                    marginTop: 2,
                  }}
                >
                  {formatCurrency(data.annualTotals.avgMonthlyExpense)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 11,
                    color: colors.textMuted,
                  }}
                >
                  Balance anual
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_700Bold',
                    fontSize: 13,
                    color:
                      data.annualTotals.balance >= 0
                        ? colors.income
                        : colors.expense,
                    fontVariant: ['tabular-nums'],
                    marginTop: 2,
                  }}
                >
                  {formatCurrency(data.annualTotals.balance)}
                </Text>
              </View>
            </View>
          </View>

          {/* 2. Evolución Anual (12 meses, Ingresos vs Gastos) */}
          <View style={cardStyle} testID="analytics-annual-chart">
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <BarChart3 size={17} color={colors.brand} />
                <View>
                  <Text
                    style={{
                      fontFamily: 'Outfit_700Bold',
                      fontSize: 15,
                      color: colors.textPrimary,
                    }}
                  >
                    Evolución anual {selectedYear}
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 11,
                      color: colors.textMuted,
                    }}
                  >
                    Tocá un mes para inspeccionar
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: colors.income,
                    }}
                  />
                  <Text
                    style={{
                      fontFamily: 'Inter_500Medium',
                      fontSize: 11,
                      color: colors.textSecondary,
                    }}
                  >
                    Ing.
                  </Text>
                </View>
                <View
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: colors.brand,
                    }}
                  />
                  <Text
                    style={{
                      fontFamily: 'Inter_500Medium',
                      fontSize: 11,
                      color: colors.textSecondary,
                    }}
                  >
                    Gastos
                  </Text>
                </View>
              </View>
            </View>

            {/* Mes seleccionado tooltip inline */}
            {activePoint && (
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  backgroundColor: colors.bgInput,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  marginBottom: 12,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 12,
                    color: colors.textPrimary,
                  }}
                >
                  {MONTH_NAMES[activePoint.month - 1]}
                </Text>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 12,
                      color: colors.income,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    +{formatCompactMoney(activePoint.income)}
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 12,
                      color: colors.brand,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    -{formatCompactMoney(activePoint.expense)}
                  </Text>
                </View>
              </View>
            )}

            {/* SVG Grouped Bar Chart */}
            <View style={{ alignItems: 'center' }}>
              <Svg width={chartWidth} height={chartHeight}>
                {/* Gridlines */}
                {[0, 0.5, 1].map((ratio) => {
                  const y = chartTopPad + plotHeight * (1 - ratio);
                  return (
                    <Line
                      key={ratio}
                      x1={0}
                      y1={y}
                      x2={chartWidth}
                      y2={y}
                      stroke={colors.borderSubtle}
                      strokeWidth={1}
                    />
                  );
                })}

                {data.monthlyEvolution.map((pt, idx) => {
                  const colW = chartWidth / 12;
                  const barW = Math.max(4, Math.min(8, colW * 0.34));
                  const groupStart = idx * colW + (colW - barW * 2 - 2) / 2;
                  const incH =
                    pt.income > 0
                      ? Math.max(3, (pt.income / maxMonthlyValue) * plotHeight)
                      : 0;
                  const expH =
                    pt.expense > 0
                      ? Math.max(3, (pt.expense / maxMonthlyValue) * plotHeight)
                      : 0;
                  const baseY = chartTopPad + plotHeight;
                  const isSelected = pt.month === selectedMonth;

                  return (
                    <React.Fragment key={pt.month}>
                      {isSelected && (
                        <Rect
                          x={idx * colW + 1}
                          y={chartTopPad - 4}
                          width={colW - 2}
                          height={plotHeight + 8}
                          rx={6}
                          fill={
                            isDark
                              ? 'rgba(59, 130, 246, 0.14)'
                              : 'rgba(37, 99, 235, 0.08)'
                          }
                        />
                      )}
                      {incH > 0 && (
                        <Rect
                          x={groupStart}
                          y={baseY - incH}
                          width={barW}
                          height={incH}
                          rx={2}
                          fill={colors.income}
                          opacity={isSelected ? 1 : 0.72}
                        />
                      )}
                      {expH > 0 && (
                        <Rect
                          x={groupStart + barW + 2}
                          y={baseY - expH}
                          width={barW}
                          height={expH}
                          rx={2}
                          fill={colors.brand}
                          opacity={isSelected ? 1 : 0.78}
                        />
                      )}
                      <SvgText
                        x={idx * colW + colW / 2}
                        y={chartHeight - 6}
                        fontSize={9}
                        fontWeight={isSelected ? '700' : '500'}
                        fill={isSelected ? colors.brand : colors.textMuted}
                        textAnchor="middle"
                      >
                        {pt.label.slice(0, 1)}
                      </SvgText>
                    </React.Fragment>
                  );
                })}
              </Svg>

              {/* Row de selección de mes táctil (accesible y precisa) */}
              <View
                style={{
                  flexDirection: 'row',
                  width: chartWidth,
                  marginTop: 4,
                }}
              >
                {data.monthlyEvolution.map((pt) => {
                  const isSelected = pt.month === selectedMonth;
                  return (
                    <TouchableOpacity
                      key={pt.month}
                      testID={`analytics-month-btn-${pt.month}`}
                      onPress={() => setSelectedMonth(pt.month)}
                      style={{
                        flex: 1,
                        paddingVertical: 5,
                        alignItems: 'center',
                        borderRadius: 6,
                        backgroundColor: isSelected
                          ? colors.brandLight
                          : 'transparent',
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: isSelected
                            ? 'Inter_700Bold'
                            : 'Inter_500Medium',
                          fontSize: 9,
                          color: isSelected ? colors.brand : colors.textMuted,
                        }}
                      >
                        {pt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>

          {/* 3. Tabla detallada por categoría */}
          <View style={cardStyle} testID="analytics-category-table">
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
                gap: 10,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 15,
                    color: colors.textPrimary,
                  }}
                >
                  Detalle por categoría
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 11,
                    color: colors.textMuted,
                    marginTop: 1,
                  }}
                >
                  {tableScope === 'MONTH'
                    ? `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`
                    : `Acumulado ${selectedYear}`}
                </Text>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  backgroundColor: colors.bgInput,
                  borderRadius: 10,
                  padding: 3,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                }}
              >
                <TouchableOpacity
                  testID="analytics-scope-month"
                  onPress={() => setTableScope('MONTH')}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 7,
                    backgroundColor:
                      tableScope === 'MONTH' ? colors.bgCard : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 11,
                      color:
                        tableScope === 'MONTH'
                          ? colors.brand
                          : colors.textMuted,
                    }}
                  >
                    Mes
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  testID="analytics-scope-year"
                  onPress={() => setTableScope('YEAR')}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 7,
                    backgroundColor:
                      tableScope === 'YEAR' ? colors.bgCard : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 11,
                      color:
                        tableScope === 'YEAR'
                          ? colors.brand
                          : colors.textMuted,
                    }}
                  >
                    Año
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Encabezados de tabla */}
            <View
              style={{
                flexDirection: 'row',
                paddingBottom: 8,
                borderBottomWidth: 1,
                borderBottomColor: colors.borderSubtle,
                marginBottom: 6,
              }}
            >
              <Text
                style={{
                  flex: 1.7,
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 10,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                }}
              >
                Categoría
              </Text>
              <Text
                style={{
                  flex: 0.7,
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 10,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                  textAlign: 'right',
                }}
              >
                Mov.
              </Text>
              <Text
                style={{
                  flex: 1.2,
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 10,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                  textAlign: 'right',
                }}
              >
                Total
              </Text>
              <Text
                style={{
                  flex: 0.75,
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 10,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                  textAlign: 'right',
                }}
              >
                Peso
              </Text>
            </View>

            {tableRows.length === 0 ? (
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 13,
                  color: colors.textMuted,
                  textAlign: 'center',
                  paddingVertical: 18,
                }}
              >
                No hay gastos registrados en este período.
              </Text>
            ) : (
              <View style={{ gap: 10 }}>
                {tableRows.map((row) => {
                  const catColor = getCategoryColor(row.icon, row.name);
                  return (
                    <View
                      key={row.categoryId}
                      style={{
                        paddingBottom: 10,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.borderSubtle,
                        gap: 6,
                      }}
                    >
                      <View
                        style={{ flexDirection: 'row', alignItems: 'center' }}
                      >
                        <View
                          style={{
                            flex: 1.7,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            paddingRight: 6,
                          }}
                        >
                          <View
                            style={{
                              width: 9,
                              height: 9,
                              borderRadius: 5,
                              backgroundColor: catColor,
                              flexShrink: 0,
                            }}
                          />
                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={1}
                              style={{
                                fontFamily: 'Inter_600SemiBold',
                                fontSize: 13,
                                color: colors.textPrimary,
                              }}
                            >
                              {row.name}
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={{
                                fontFamily: 'Inter_400Regular',
                                fontSize: 10,
                                color: colors.textMuted,
                                fontVariant: ['tabular-nums'],
                              }}
                            >
                              Prom: {formatCurrency(row.avgPerTx)}
                            </Text>
                          </View>
                        </View>

                        <Text
                          style={{
                            flex: 0.7,
                            fontFamily: 'Inter_500Medium',
                            fontSize: 12,
                            color: colors.textSecondary,
                            textAlign: 'right',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {row.count}
                        </Text>

                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          style={{
                            flex: 1.2,
                            fontFamily: 'Inter_700Bold',
                            fontSize: 12,
                            color: colors.textPrimary,
                            textAlign: 'right',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {formatCurrency(row.total)}
                        </Text>

                        <Text
                          style={{
                            flex: 0.75,
                            fontFamily: 'Inter_600SemiBold',
                            fontSize: 12,
                            color: colors.textSecondary,
                            textAlign: 'right',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {row.sharePct.toFixed(0)}%
                        </Text>
                      </View>

                      {/* Barra de participación proporcional */}
                      <View
                        style={{
                          height: 5,
                          borderRadius: 99,
                          backgroundColor: colors.bgInput,
                          overflow: 'hidden',
                        }}
                      >
                        <View
                          style={{
                            width: `${Math.min(100, Math.max(2, row.sharePct))}%`,
                            height: '100%',
                            borderRadius: 99,
                            backgroundColor: catColor,
                          }}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
};
