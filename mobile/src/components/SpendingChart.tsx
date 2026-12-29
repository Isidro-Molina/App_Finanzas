import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import Svg, { G, Path, Circle } from 'react-native-svg';
import { BarChart3 } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { formatCurrency } from '../utils/currency';
import { getCategoryColor } from '../utils/categoryColors';

interface CategorySummary {
  name: string;
  icon: string | null;
  total: number;
  type: string;
}

interface SpendingChartProps {
  categories: CategorySummary[];
  totalExpense: number;
  selectedCategoryName?: string | null;
  onSelectCategory?: (categoryName: string | null) => void;
  onOpenAnalytics?: () => void;
}

export const SpendingChart: React.FC<SpendingChartProps> = ({
  categories,
  totalExpense,
  selectedCategoryName = null,
  onSelectCategory,
  onOpenAnalytics,
}) => {
  const { colors, isDark } = useTheme();

  const expensesOnly = categories
    .filter((c) => c.type === 'EXPENSE' && c.total > 0)
    .sort((a, b) => b.total - a.total);

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 20,
    paddingVertical: 18,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0.2 : 0.035,
    shadowRadius: 12,
    elevation: 2,
  };

  if (expensesOnly.length === 0 || totalExpense <= 0) {
    return (
      <View style={cardStyle}>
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
              fontFamily: 'Outfit_700Bold',
              fontSize: 15,
              color: colors.textPrimary,
            }}
          >
            Gastos por categoría
          </Text>
          {onOpenAnalytics && (
            <TouchableOpacity
              testID="open-analytics-button"
              onPress={onOpenAnalytics}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 9,
                backgroundColor: colors.brandLight,
              }}
            >
              <BarChart3 size={13} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.brand,
                }}
              >
                Análisis
              </Text>
            </TouchableOpacity>
          )}
        </View>
        <Text
          style={{
            fontFamily: 'Inter_400Regular',
            fontSize: 13,
            color: colors.textMuted,
            marginTop: 8,
            textAlign: 'center',
          }}
        >
          No hay gastos registrados en este período
        </Text>
      </View>
    );
  }

  const size = 128;
  const strokeWidth = 20;
  const radius = (size - strokeWidth) / 2;
  const center = size / 2;
  const isSingleCategory = expensesOnly.length === 1;

  let svgContent: React.ReactNode;

  if (isSingleCategory) {
    const color = getCategoryColor(expensesOnly[0].icon, expensesOnly[0].name);
    const dimmed =
      selectedCategoryName !== null &&
      selectedCategoryName !== expensesOnly[0].name;
    svgContent = (
      <Circle
        cx={center}
        cy={center}
        r={radius}
        stroke={color}
        strokeOpacity={dimmed ? 0.28 : 1}
        strokeWidth={strokeWidth}
        fill="none"
      />
    );
  } else {
    let cumulativeAngle = -Math.PI / 2;
    const GAP = 0.04;

    const arcs = expensesOnly.map((cat) => {
      const percentage = cat.total / totalExpense;
      const sweepAngle = Math.max(0.02, percentage * 2 * Math.PI - GAP);

      const startAngle = cumulativeAngle;
      const endAngle = cumulativeAngle + sweepAngle;

      cumulativeAngle += percentage * 2 * Math.PI;

      const x1 = center + radius * Math.cos(startAngle);
      const y1 = center + radius * Math.sin(startAngle);
      const x2 = center + radius * Math.cos(endAngle);
      const y2 = center + radius * Math.sin(endAngle);

      const largeArcFlag = sweepAngle > Math.PI ? 1 : 0;

      const pathData = [
        `M ${x1} ${y1}`,
        `A ${radius} ${radius} 0 ${largeArcFlag} 1 ${x2} ${y2}`,
      ].join(' ');

      return {
        pathData,
        color: getCategoryColor(cat.icon, cat.name),
        category: cat,
      };
    });

    svgContent = arcs.map((arc, idx) => {
      const dimmed =
        selectedCategoryName !== null &&
        selectedCategoryName !== arc.category.name;
      return (
        <Path
          key={idx}
          d={arc.pathData}
          stroke={arc.color}
          strokeOpacity={dimmed ? 0.25 : 1}
          strokeWidth={strokeWidth}
          fill="none"
          strokeLinecap="butt"
        />
      );
    });
  }

  return (
    <View style={cardStyle}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 14,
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
            Gastos por categoría
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 11,
              color: colors.textMuted,
              marginTop: 1,
            }}
          >
            {onSelectCategory
              ? 'Tocá una categoría para filtrar'
              : `${expensesOnly.length} ${expensesOnly.length === 1 ? 'categoría' : 'categorías'}`}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {selectedCategoryName && onSelectCategory && (
            <TouchableOpacity
              onPress={() => onSelectCategory(null)}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 9,
                backgroundColor: colors.brandLight,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.brand,
                }}
              >
                Ver todas
              </Text>
            </TouchableOpacity>
          )}
          {onOpenAnalytics && (
            <TouchableOpacity
              testID="open-analytics-button"
              onPress={onOpenAnalytics}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 9,
                backgroundColor: colors.brandLight,
              }}
            >
              <BarChart3 size={13} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.brand,
                }}
              >
                Análisis
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        {/* SVG Donut */}
        <View style={{ width: size, height: size }}>
          <Svg width={size} height={size}>
            <G>{svgContent}</G>
          </Svg>
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 14,
            }}
          >
            <Text
              style={{
                fontFamily: 'Outfit_800ExtraBold',
                fontVariant: ['tabular-nums'],
                fontSize: 13,
                color: colors.textPrimary,
              }}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrency(totalExpense)}
            </Text>
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 9,
                color: colors.textMuted,
                marginTop: 1,
              }}
            >
              total
            </Text>
          </View>
        </View>

        {/* Legend with exact amounts and percentage */}
        <View style={{ flex: 1, gap: 6 }}>
          {expensesOnly.slice(0, 5).map((cat) => {
            const color = getCategoryColor(cat.icon, cat.name);
            const pct = Math.round((cat.total / totalExpense) * 100);
            const isActive = selectedCategoryName === cat.name;
            const RowContainer = onSelectCategory ? TouchableOpacity : View;

            return (
              <RowContainer
                key={cat.name}
                {...(onSelectCategory
                  ? {
                      activeOpacity: 0.75,
                      onPress: () =>
                        onSelectCategory(isActive ? null : cat.name),
                    }
                  : {})}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 8,
                  paddingVertical: 5,
                  borderRadius: 9,
                  backgroundColor: isActive ? `${color}16` : 'transparent',
                  borderWidth: isActive ? 1 : 0,
                  borderColor: isActive ? `${color}45` : 'transparent',
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 7,
                    flex: 1,
                    marginRight: 8,
                  }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: color,
                      flexShrink: 0,
                    }}
                  />
                  <Text
                    style={{
                      fontFamily: isActive
                        ? 'Inter_600SemiBold'
                        : 'Inter_500Medium',
                      fontSize: 12,
                      color: isActive ? color : colors.textPrimary,
                      flex: 1,
                    }}
                    numberOfLines={1}
                  >
                    {cat.name}
                  </Text>
                </View>

                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontVariant: ['tabular-nums'],
                      fontSize: 11,
                      color: colors.textPrimary,
                    }}
                  >
                    {formatCurrency(cat.total)}
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 10,
                      color: colors.textMuted,
                    }}
                  >
                    {pct}%
                  </Text>
                </View>
              </RowContainer>
            );
          })}
          {expensesOnly.length > 5 && (
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 11,
                color: colors.textMuted,
                paddingHorizontal: 8,
              }}
            >
              +{expensesOnly.length - 5} más
            </Text>
          )}
        </View>
      </View>
    </View>
  );
};
