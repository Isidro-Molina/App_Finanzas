import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  Award,
  BarChart2,
  CheckCircle2,
  Crown,
  Flame,
  Globe,
  ShieldCheck,
  Sliders,
  Sparkles,
  Tag,
  Target,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { Spinner } from '../../components/Spinner';
import { UserAvatar } from '../../components/UserAvatar';
import { useAuth } from '../../context/AuthContext';
import { ThemeColors, useTheme } from '../../context/ThemeContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import { formatCurrency } from '../../utils/currency';
import { getProfileInvalidatedAt } from '../../utils/syncEvents';

export interface AchievementItem {
  code: string;
  title: string;
  description: string;
  category: 'HABIT' | 'SAVINGS' | 'BUDGET' | 'COMMUNITY';
  icon: string;
  color: string;
  unlocked: boolean;
  unlockedAt: string | null;
  progress: number;
  target: number;
  progressLabel: string;
}

const ACHIEVEMENT_ICONS: Record<string, any> = {
  Sparkles,
  BarChart2,
  Zap,
  Globe,
  Tag,
  Trophy,
  Flame,
  Award,
  TrendingUp,
  Crown,
  Sliders,
  Target,
  ShieldCheck,
  Users,
  UserPlus,
  CheckCircle2,
};

const PROFILE_CACHE_TTL_MS = 30_000;

const formatCompactExpense = (val: number): string => {
  if (!val || val <= 0) return '—';
  if (val >= 1_000_000) {
    const m = val / 1_000_000;
    return `$${m >= 10 ? Math.round(m) : m.toFixed(1).replace('.', ',')}M`;
  }
  if (val >= 1_000) {
    const k = val / 1_000;
    return `$${k >= 10 ? Math.round(k) : k.toFixed(1).replace('.', ',')}k`;
  }
  return `$${Math.round(val)}`;
};

interface MonthlySeriesItem {
  key: string;
  month: string;
  fullMonthName: string;
  monthNum: number;
  year: number;
  totalIncome: number;
  totalExpense: number;
  balance: number;
  expenseCount: number;
  isCurrent: boolean;
}

const SHORT_MONTHS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];
const FULL_MONTHS = [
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

const getCompactProgressBadge = (item: AchievementItem): string => {
  if (item.code === 'SUPER_SAVER' || item.code === 'MEGA_SAVER') {
    return `${item.progress}% / ${item.target}%`;
  }
  return `${item.progress} / ${item.target}`;
};

const AchievementRow = React.memo(
  ({
    item,
    colors,
    isDark,
    onPress,
  }: {
    item: AchievementItem;
    colors: ThemeColors;
    isDark: boolean;
    onPress: (item: AchievementItem) => void;
  }) => {
    const IconComp = ACHIEVEMENT_ICONS[item.icon] || Trophy;
    const pct = Math.min(
      100,
      Math.round((item.progress / Math.max(1, item.target)) * 100),
    );

    return (
      <TouchableOpacity
        testID={`achievement-row-${item.code}`}
        activeOpacity={0.75}
        onPress={() => onPress(item)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.bgCard,
          borderRadius: 14,
          padding: 14,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: isDark ? 0.2 : 0.05,
          shadowRadius: 3,
          elevation: 1,
          gap: 12,
          opacity: item.unlocked ? 1 : 0.85,
        }}
      >
        {/* Logo / ícono del logro */}
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            backgroundColor: `${item.color}18`,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <IconComp size={22} color={item.color} />
        </View>

        {/* Texto al costado */}
        <View style={{ flex: 1 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 2,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 14,
                color: colors.textPrimary,
                flex: 1,
              }}
            >
              {item.title}
            </Text>

            {item.unlocked ? (
              <CheckCircle2 size={16} color="#10B981" />
            ) : (
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontVariant: ['tabular-nums'],
                  fontSize: 11,
                  color: colors.textMuted,
                }}
              >
                {getCompactProgressBadge(item)}
              </Text>
            )}
          </View>

          <Text
            numberOfLines={2}
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              lineHeight: 17,
              color: colors.textMuted,
            }}
          >
            {item.description}
          </Text>

          {!item.unlocked && (
            <View
              style={{
                height: 4,
                borderRadius: 2,
                backgroundColor: colors.bgSubtle,
                overflow: 'hidden',
                marginTop: 7,
              }}
            >
              <View
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  backgroundColor: item.color,
                  borderRadius: 2,
                }}
              />
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  },
);

export const ProfileScreen = () => {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const insets = useSafeInsetsSafe();

  const [groupCount, setGroupCount] = useState(0);
  const [monthlySeries, setMonthlySeries] = useState<MonthlySeriesItem[]>([]);
  const [achievements, setAchievements] = useState<AchievementItem[]>([]);
  const [achievementFilter, setAchievementFilter] = useState<
    'ALL' | 'UNLOCKED' | 'IN_PROGRESS'
  >('ALL');
  const [selectedIndex, setSelectedIndex] = useState<number>(5);
  const [selectedAchievement, setSelectedAchievement] =
    useState<AchievementItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const lastFetchedAtRef = useRef<number>(0);
  const isFetchingRef = useRef<boolean>(false);

  const fetchData = useCallback(async (isPull = false) => {
    if (isFetchingRef.current && !isPull) return;
    isFetchingRef.current = true;
    if (isPull) setRefreshing(true);

    try {
      const now = new Date();
      const currentMonth = now.getMonth() + 1;
      const currentYear = now.getFullYear();

      const monthRequests: Array<{
        key: string;
        monthName: string;
        fullMonthName: string;
        m: number;
        y: number;
        isCurrent: boolean;
      }> = [];

      for (let i = 5; i >= 0; i--) {
        const d = new Date(currentYear, currentMonth - 1 - i, 1);
        const m = d.getMonth() + 1;
        const y = d.getFullYear();
        monthRequests.push({
          key: `${y}-${String(m).padStart(2, '0')}`,
          monthName: SHORT_MONTHS[m - 1],
          fullMonthName: FULL_MONTHS[m - 1],
          m,
          y,
          isCurrent: i === 0,
        });
      }

      const [groupsRes, achievementsRes, ...summariesData] = await Promise.all([
        apiClient.get('/groups'),
        apiClient.get('/users/me/achievements').catch(() => ({ data: [] })),
        ...monthRequests.map((req) =>
          apiClient
            .get(`/transactions/summary?month=${req.m}&year=${req.y}`)
            .then((res) => ({
              key: req.key,
              month: req.monthName,
              fullMonthName: req.fullMonthName,
              monthNum: req.m,
              year: req.y,
              totalIncome: res.data?.totalIncome ?? 0,
              totalExpense: res.data?.totalExpense ?? 0,
              balance: res.data?.balance ?? 0,
              expenseCount:
                typeof res.data?.expenseCount === 'number'
                  ? res.data.expenseCount
                  : 0,
              isCurrent: req.isCurrent,
            }))
            .catch(() => ({
              key: req.key,
              month: req.monthName,
              fullMonthName: req.fullMonthName,
              monthNum: req.m,
              year: req.y,
              totalIncome: 0,
              totalExpense: 0,
              balance: 0,
              expenseCount: 0,
              isCurrent: req.isCurrent,
            })),
        ),
      ]);

      setGroupCount(Array.isArray(groupsRes.data) ? groupsRes.data.length : 0);
      setAchievements(
        Array.isArray(achievementsRes.data) ? achievementsRes.data : [],
      );
      setMonthlySeries(summariesData);
      setSelectedIndex((prev) =>
        prev >= 0 && prev < summariesData.length
          ? prev
          : summariesData.length - 1,
      );
      lastFetchedAtRef.current = Date.now();
    } catch (e) {
      console.error('Error loading profile:', e);
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      const now = Date.now();
      const wasNeverLoaded = lastFetchedAtRef.current === 0;
      const wasInvalidated =
        getProfileInvalidatedAt() > lastFetchedAtRef.current;
      const isStale = now - lastFetchedAtRef.current > PROFILE_CACHE_TTL_MS;

      if (wasNeverLoaded || wasInvalidated || isStale) {
        void fetchData(false);
      }
    }, [fetchData]),
  );

  const selectedMonth =
    monthlySeries[selectedIndex] ??
    monthlySeries[monthlySeries.length - 1] ??
    null;

  // El ahorro de un mes solo se considera efectivo cuando el mes ya terminó
  const selectedMonthSaved =
    selectedMonth && !selectedMonth.isCurrent
      ? Math.max(0, selectedMonth.balance)
      : 0;

  const selectedTxCount = selectedMonth?.expenseCount ?? 0;

  const unlockedCount = useMemo(
    () => achievements.filter((a) => a.unlocked).length,
    [achievements],
  );
  const totalAchievements = achievements.length || 16;

  const filteredAchievements = useMemo(
    () =>
      achievements.filter((a) => {
        if (achievementFilter === 'UNLOCKED') return a.unlocked;
        if (achievementFilter === 'IN_PROGRESS') return !a.unlocked;
        return true;
      }),
    [achievements, achievementFilter],
  );

  const handleOpenAchievement = useCallback((item: AchievementItem) => {
    setSelectedAchievement(item);
  }, []);

  const maxVal = useMemo(
    () => Math.max(...monthlySeries.map((m) => m.totalExpense), 1),
    [monthlySeries],
  );

  const heroGradientColors: [string, string, string] = isDark
    ? ['#1E3A8A', '#1D4ED8', '#2563EB']
    : ['#1D4ED8', '#2563EB', '#3B82F6'];

  const selectedAchievementDate = selectedAchievement?.unlockedAt
    ? new Date(selectedAchievement.unlockedAt).toLocaleDateString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : null;
  const SelectedAchievementIcon = selectedAchievement
    ? ACHIEVEMENT_ICONS[selectedAchievement.icon] || Trophy
    : Trophy;
  const selectedAchievementPct = selectedAchievement
    ? Math.min(
        100,
        Math.round(
          (selectedAchievement.progress /
            Math.max(1, selectedAchievement.target)) *
            100,
        ),
      )
    : 0;

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <Spinner size="large" color={colors.brand} />
      </View>
    );
  }

  const statsItems = [
    {
      key: 'groups',
      label: 'Grupos',
      value: String(groupCount),
      labelTestID: 'profile-stat-groups-label',
      valueTestID: 'profile-stat-groups-value',
    },
    {
      key: 'expenses',
      label: selectedMonth ? `Gastos (${selectedMonth.month})` : 'Gastos',
      value: String(selectedTxCount),
      labelTestID: 'profile-stat-expenses-label',
      valueTestID: 'profile-stat-expenses-value',
    },
    {
      key: 'saved',
      label: selectedMonth ? `Ahorrado (${selectedMonth.month})` : 'Ahorrado',
      value:
        selectedMonth && !selectedMonth.isCurrent
          ? selectedMonthSaved > 0
            ? formatCurrency(selectedMonthSaved)
            : '$0,00'
          : 'En curso',
      labelTestID: 'profile-stat-saved-label',
      valueTestID: 'profile-stat-saved-value',
    },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void fetchData(true)}
            tintColor={colors.brand}
          />
        }
      >
        {/* Hero con paleta azul oficial de la app */}
        <LinearGradient
          testID="profile-hero-gradient"
          colors={heroGradientColors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            paddingHorizontal: 20,
            paddingTop: Math.max(insets.top + 14, 52),
            paddingBottom: 32,
            alignItems: 'center',
          }}
        >
          <UserAvatar
            testID="profile-avatar"
            name={user?.name}
            avatarUrl={user?.avatarUrl}
            size={84}
            backgroundColor="rgba(255,255,255,0.2)"
            borderWidth={3}
            borderColor="rgba(255,255,255,0.38)"
            fontSize={32}
            fontFamily="Outfit_800ExtraBold"
            style={{ marginBottom: 14 }}
          />

          <Text
            style={{
              fontFamily: 'Outfit_800ExtraBold',
              fontSize: 22,
              color: '#fff',
              marginBottom: 4,
            }}
          >
            {user?.name || 'Usuario'}
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 13,
              color: 'rgba(255,255,255,0.78)',
            }}
          >
            {user?.email}
          </Text>

          {/* Stats row */}
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: 'rgba(255,255,255,0.14)',
              borderRadius: 16,
              marginTop: 20,
              width: '100%',
            }}
          >
            {statsItems.map((s, i) => (
              <View
                key={s.key}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  paddingHorizontal: 6,
                  alignItems: 'center',
                  borderRightWidth: i < 2 ? 1 : 0,
                  borderRightColor: 'rgba(255,255,255,0.16)',
                }}
              >
                <Text
                  testID={s.valueTestID}
                  style={{
                    fontFamily: 'Outfit_800ExtraBold',
                    fontSize: 17,
                    color: '#fff',
                    marginBottom: 2,
                  }}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {s.value}
                </Text>
                <Text
                  testID={s.labelTestID}
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 11,
                    color: 'rgba(255,255,255,0.76)',
                  }}
                  numberOfLines={1}
                >
                  {s.label}
                </Text>
              </View>
            ))}
          </View>
        </LinearGradient>

        {/* Monthly spending bar chart */}
        {monthlySeries.length > 0 && (
          <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>
            <View
              style={{
                backgroundColor: colors.bgCard,
                borderRadius: 20,
                padding: 18,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 4 },
                shadowOpacity: isDark ? 0.2 : 0.04,
                shadowRadius: 16,
                elevation: 2,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 18,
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
                    Historial de Gastos
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_500Medium',
                      fontSize: 12,
                      color: colors.brand,
                      marginTop: 2,
                    }}
                  >
                    {selectedMonth
                      ? `${selectedMonth.fullMonthName} ${selectedMonth.year}${selectedMonth.isCurrent ? ' · En curso' : ''}`
                      : 'Últimos 6 meses'}
                  </Text>
                </View>

                <TouchableOpacity
                  testID="profile-open-analytics-button"
                  onPress={() =>
                    navigation.navigate('Analytics', {
                      month: selectedMonth?.monthNum,
                      year: selectedMonth?.year,
                    })
                  }
                  activeOpacity={0.8}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 10,
                    backgroundColor: colors.brandLight,
                  }}
                >
                  <BarChart2 size={13} color={colors.brand} />
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 11,
                      color: colors.brand,
                    }}
                  >
                    Ver análisis
                  </Text>
                </TouchableOpacity>
              </View>

              <View
                style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}
              >
                {monthlySeries.map((m, idx) => {
                  const isSelected = idx === selectedIndex;
                  const hasExpense = m.totalExpense > 0;
                  const ratio =
                    hasExpense && maxVal > 0 ? m.totalExpense / maxVal : 0;
                  const fillHeight = hasExpense
                    ? Math.max(16, Math.round(Math.pow(ratio, 0.55) * 88))
                    : 0;
                  return (
                    <Pressable
                      key={m.key}
                      onPress={() => setSelectedIndex(idx)}
                      style={{ flex: 1, alignItems: 'center' }}
                    >
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={{
                          fontFamily: isSelected
                            ? 'Inter_700Bold'
                            : 'Inter_500Medium',
                          fontSize: 10,
                          color: isSelected
                            ? colors.brand
                            : hasExpense
                              ? colors.textSecondary
                              : colors.textMuted,
                          marginBottom: 6,
                        }}
                      >
                        {formatCompactExpense(m.totalExpense)}
                      </Text>

                      <View
                        style={{
                          width: '100%',
                          alignSelf: 'stretch',
                          height: 88,
                          borderRadius: 8,
                          backgroundColor: isDark ? '#1E293B' : '#F1F5F9',
                          justifyContent: 'flex-end',
                          overflow: 'hidden',
                          borderWidth: isSelected ? 1.5 : 1,
                          borderColor: isSelected
                            ? colors.brand
                            : isDark
                              ? '#33415560'
                              : '#E2E8F0',
                          marginBottom: 6,
                        }}
                      >
                        {hasExpense && (
                          <View
                            style={{
                              width: '100%',
                              height: fillHeight,
                              backgroundColor: isSelected
                                ? colors.brand
                                : isDark
                                  ? '#3B82F6'
                                  : '#60A5FA',
                              borderTopLeftRadius: 6,
                              borderTopRightRadius: 6,
                            }}
                          />
                        )}
                      </View>

                      <Text
                        style={{
                          fontFamily: isSelected
                            ? 'Inter_700Bold'
                            : 'Inter_500Medium',
                          fontSize: 11,
                          color: isSelected ? colors.brand : colors.textMuted,
                        }}
                      >
                        {m.month}
                      </Text>
                      <View
                        style={{
                          width: 4,
                          height: 4,
                          borderRadius: 2,
                          marginTop: 3,
                          backgroundColor: isSelected
                            ? colors.brand
                            : 'transparent',
                        }}
                      />
                    </Pressable>
                  );
                })}
              </View>

              {/* Month totals summary for selected month */}
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  marginTop: 14,
                  paddingTop: 14,
                  borderTopWidth: 1,
                  borderTopColor: colors.borderSubtle,
                }}
              >
                <View style={{ alignItems: 'center', flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 11,
                      color: colors.textMuted,
                      marginBottom: 2,
                    }}
                  >
                    Ingresos
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Outfit_700Bold',
                      fontSize: 14,
                      color: colors.income,
                    }}
                  >
                    {formatCurrency(selectedMonth?.totalIncome ?? 0)}
                  </Text>
                </View>
                <View style={{ alignItems: 'center', flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 11,
                      color: colors.textMuted,
                      marginBottom: 2,
                    }}
                  >
                    Gastos
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Outfit_700Bold',
                      fontSize: 14,
                      color: colors.expense,
                    }}
                  >
                    {formatCurrency(selectedMonth?.totalExpense ?? 0)}
                  </Text>
                </View>
                <View style={{ alignItems: 'center', flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 11,
                      color: colors.textMuted,
                      marginBottom: 2,
                    }}
                  >
                    Balance
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Outfit_700Bold',
                      fontSize: 14,
                      color:
                        (selectedMonth?.balance ?? 0) >= 0
                          ? colors.income
                          : colors.expense,
                    }}
                  >
                    {(selectedMonth?.balance ?? 0) < 0
                      ? `-${formatCurrency(Math.abs(selectedMonth?.balance ?? 0))}`
                      : formatCurrency(selectedMonth?.balance ?? 0)}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        )}

        {/* Achievements / Logros */}
        <View style={{ paddingHorizontal: 20, paddingTop: 18 }}>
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
                fontSize: 15,
                color: colors.textPrimary,
              }}
            >
              Logros
            </Text>
            <View
              style={{
                backgroundColor: colors.brandLight,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 99,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.brand,
                }}
              >
                {unlockedCount} / {totalAchievements} desbloqueados
              </Text>
            </View>
          </View>

          {/* Barra general de logros */}
          <View
            style={{
              height: 6,
              borderRadius: 3,
              backgroundColor: colors.bgSubtle,
              overflow: 'hidden',
              marginBottom: 12,
            }}
          >
            <View
              style={{
                width: `${Math.round((unlockedCount / Math.max(1, totalAchievements)) * 100)}%`,
                height: '100%',
                backgroundColor: colors.brand,
                borderRadius: 3,
              }}
            />
          </View>

          {/* Filtros */}
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: colors.bgCard,
              padding: 4,
              borderRadius: 12,
              gap: 4,
              marginBottom: 12,
            }}
          >
            {(
              [
                { key: 'ALL', label: 'Todos' },
                { key: 'UNLOCKED', label: 'Completados' },
                { key: 'IN_PROGRESS', label: 'En progreso' },
              ] as const
            ).map((tab) => {
              const selected = achievementFilter === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  onPress={() => setAchievementFilter(tab.key)}
                  style={{
                    flex: 1,
                    paddingVertical: 7,
                    borderRadius: 9,
                    alignItems: 'center',
                    backgroundColor: selected ? colors.brand : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 12,
                      color: selected ? '#FFFFFF' : colors.textMuted,
                    }}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {filteredAchievements.length === 0 ? (
            <View
              style={{
                backgroundColor: colors.bgCard,
                borderRadius: 16,
                padding: 20,
                alignItems: 'center',
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 13,
                  color: colors.textMuted,
                }}
              >
                {achievementFilter === 'UNLOCKED'
                  ? 'Todavía no completaste logros.'
                  : 'Completaste todos los logros disponibles.'}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {filteredAchievements.map((b) => (
                <AchievementRow
                  key={b.code}
                  item={b}
                  colors={colors}
                  isDark={isDark}
                  onPress={handleOpenAchievement}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Modal local instantáneo de detalle de logro (logo + texto al costado) */}
      <Modal
        visible={Boolean(selectedAchievement)}
        transparent
        animationType="none"
        onRequestClose={() => setSelectedAchievement(null)}
      >
        {selectedAchievement ? (
          <View
            style={{
              flex: 1,
              justifyContent: 'center',
              alignItems: 'center',
              paddingHorizontal: 24,
            }}
          >
            <Pressable
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: 'rgba(15, 23, 42, 0.55)' },
              ]}
              onPress={() => setSelectedAchievement(null)}
            />
            <View
              testID="achievement-detail-modal"
              style={{
                width: '100%',
                maxWidth: 380,
                backgroundColor: colors.bgCard,
                borderRadius: 22,
                padding: 20,
                borderWidth: isDark ? 1 : 0,
                borderColor: colors.border,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 12 },
                shadowOpacity: isDark ? 0.4 : 0.18,
                shadowRadius: 24,
                elevation: 10,
              }}
            >
              {/* Encabezado horizontal: logo + título/estado al costado + cerrar */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 13,
                  marginBottom: 14,
                }}
              >
                <View
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    backgroundColor: `${selectedAchievement.color}1C`,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <SelectedAchievementIcon
                    size={24}
                    color={selectedAchievement.color}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: 'Outfit_700Bold',
                      fontSize: 17,
                      color: colors.textPrimary,
                      marginBottom: 4,
                    }}
                  >
                    {selectedAchievement.title}
                  </Text>
                  <View
                    style={{
                      alignSelf: 'flex-start',
                      backgroundColor: selectedAchievement.unlocked
                        ? '#10B98120'
                        : colors.brandLight,
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 8,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 11,
                        color: selectedAchievement.unlocked
                          ? '#10B981'
                          : colors.brand,
                      }}
                    >
                      {selectedAchievement.unlocked
                        ? selectedAchievementDate
                          ? `Completado el ${selectedAchievementDate}`
                          : 'Completado'
                        : 'En progreso'}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={() => setSelectedAchievement(null)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={{
                    alignSelf: 'flex-start',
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

              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 14,
                  lineHeight: 20,
                  color: colors.textSecondary,
                  marginBottom: selectedAchievement.unlocked ? 18 : 14,
                }}
              >
                {selectedAchievement.description}
              </Text>

              {!selectedAchievement.unlocked && (
                <View style={{ gap: 6, marginBottom: 18 }}>
                  <View
                    style={{
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: colors.bgSubtle,
                      overflow: 'hidden',
                    }}
                  >
                    <View
                      style={{
                        width: `${selectedAchievementPct}%`,
                        height: '100%',
                        backgroundColor: selectedAchievement.color,
                        borderRadius: 3,
                      }}
                    />
                  </View>
                  <Text
                    style={{
                      fontFamily: 'Inter_500Medium',
                      fontSize: 12,
                      color: colors.textMuted,
                    }}
                  >
                    Avance actual: {selectedAchievement.progressLabel}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                testID="achievement-detail-close"
                activeOpacity={0.8}
                onPress={() => setSelectedAchievement(null)}
                style={{
                  backgroundColor: colors.brand,
                  borderRadius: 13,
                  paddingVertical: 12,
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 14,
                    color: '#FFFFFF',
                  }}
                >
                  Entendido
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </Modal>
    </View>
  );
};
