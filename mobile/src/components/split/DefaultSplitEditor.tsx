import React from 'react';
import { View, Text, TouchableOpacity, TextInput } from 'react-native';
import { Check, Percent, Users, RotateCcw } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { UserAvatar } from '../UserAvatar';

export interface GroupDefaultSplitParticipant {
  userId: string;
  included: boolean;
  percentage?: number;
}

export interface GroupDefaultSplitConfig {
  mode: 'EQUAL' | 'PERCENTAGE';
  participants: GroupDefaultSplitParticipant[];
}

export interface EditableDefaultSplitMember {
  userId: string;
  name: string;
  avatarUrl?: string | null;
  included: boolean;
  percentageText: string;
}

interface DefaultSplitEditorProps {
  enabled: boolean;
  mode: 'EQUAL' | 'PERCENTAGE';
  members: EditableDefaultSplitMember[];
  onToggleEnabled: (enabled: boolean) => void;
  onChangeMode: (mode: 'EQUAL' | 'PERCENTAGE') => void;
  onToggleMember: (userId: string) => void;
  onChangePercentage: (userId: string, value: string) => void;
  onDistributeEqually: () => void;
}

export function buildDefaultSplitPayload(
  enabled: boolean,
  mode: 'EQUAL' | 'PERCENTAGE',
  members: EditableDefaultSplitMember[],
): {
  valid: boolean;
  error?: string;
  payload: GroupDefaultSplitConfig | null;
} {
  if (!enabled) {
    return { valid: true, payload: null };
  }

  const included = members.filter((m) => m.included);
  if (included.length === 0) {
    return {
      valid: false,
      error: 'Incluí al menos un participante en la división por defecto.',
      payload: null,
    };
  }

  if (mode === 'PERCENTAGE') {
    const participants = members.map((m) => {
      const parsed = parseFloat(m.percentageText.replace(',', '.'));
      const pct =
        m.included && Number.isFinite(parsed) && parsed >= 0
          ? Number(parsed.toFixed(2))
          : 0;
      return {
        userId: m.userId,
        included: m.included,
        percentage: pct,
      };
    });

    const sum = participants
      .filter((p) => p.included)
      .reduce((acc, p) => acc + p.percentage, 0);

    if (Math.abs(sum - 100) > 0.05) {
      return {
        valid: false,
        error: `Los porcentajes deben sumar 100% (actualmente suman ${sum.toFixed(1)}%).`,
        payload: null,
      };
    }

    return {
      valid: true,
      payload: { mode: 'PERCENTAGE', participants },
    };
  }

  return {
    valid: true,
    payload: {
      mode: 'EQUAL',
      participants: members.map((m) => ({
        userId: m.userId,
        included: m.included,
      })),
    },
  };
}

export const DefaultSplitEditor: React.FC<DefaultSplitEditorProps> = ({
  enabled,
  mode,
  members,
  onToggleEnabled,
  onChangeMode,
  onToggleMember,
  onChangePercentage,
  onDistributeEqually,
}) => {
  const { colors, isDark } = useTheme();

  const includedCount = members.filter((m) => m.included).length;
  const pctSum = members
    .filter((m) => m.included)
    .reduce((acc, m) => {
      const v = parseFloat(m.percentageText.replace(',', '.'));
      return acc + (Number.isFinite(v) ? v : 0);
    }, 0);
  const pctValid = Math.abs(pctSum - 100) <= 0.05;

  return (
    <View
      testID="default-split-editor"
      style={{
        backgroundColor: colors.bgInput,
        borderRadius: 14,
        padding: 14,
        marginBottom: 18,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        gap: 12,
      }}
    >
      {/* Header con toggle */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontFamily: 'Inter_600SemiBold',
              fontSize: 13,
              color: colors.textPrimary,
              marginBottom: 2,
            }}
          >
            Reparto automático de gastos
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 11,
              lineHeight: 16,
              color: colors.textMuted,
            }}
          >
            Ideal para pareja o convivencia: precargá porcentajes fijos (ej.
            60/40) o quiénes participan siempre al cargar un gasto nuevo.
          </Text>
        </View>
        <TouchableOpacity
          testID="default-split-toggle"
          activeOpacity={0.8}
          onPress={() => onToggleEnabled(!enabled)}
          style={{
            width: 44,
            height: 24,
            borderRadius: 12,
            backgroundColor: enabled
              ? colors.brand
              : isDark
                ? '#475569'
                : '#CBD5E1',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 18,
              height: 18,
              borderRadius: 9,
              backgroundColor: '#FFFFFF',
              position: 'absolute',
              left: enabled ? 23 : 3,
            }}
          />
        </TouchableOpacity>
      </View>

      {enabled && (
        <>
          {/* Selector modo */}
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: colors.bgCard,
              borderRadius: 10,
              padding: 3,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <TouchableOpacity
              testID="default-split-mode-equal"
              onPress={() => onChangeMode('EQUAL')}
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                paddingVertical: 7,
                borderRadius: 8,
                backgroundColor:
                  mode === 'EQUAL' ? colors.brandLight : 'transparent',
              }}
            >
              <Users
                size={13}
                color={mode === 'EQUAL' ? colors.brand : colors.textMuted}
              />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: mode === 'EQUAL' ? colors.brand : colors.textMuted,
                }}
              >
                Partes iguales
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="default-split-mode-percentage"
              onPress={() => onChangeMode('PERCENTAGE')}
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                paddingVertical: 7,
                borderRadius: 8,
                backgroundColor:
                  mode === 'PERCENTAGE' ? colors.brandLight : 'transparent',
              }}
            >
              <Percent
                size={13}
                color={mode === 'PERCENTAGE' ? colors.brand : colors.textMuted}
              />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color:
                    mode === 'PERCENTAGE' ? colors.brand : colors.textMuted,
                }}
              >
                Porcentajes
              </Text>
            </TouchableOpacity>
          </View>

          {/* Lista de participantes */}
          <View style={{ gap: 8 }}>
            {members.map((m) => (
              <View
                key={m.userId}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: colors.bgCard,
                  borderRadius: 12,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderWidth: 1,
                  borderColor: m.included
                    ? `${colors.brand}35`
                    : colors.borderSubtle,
                  gap: 10,
                }}
              >
                <TouchableOpacity
                  testID={`default-split-member-toggle-${m.userId}`}
                  onPress={() => onToggleMember(m.userId)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    flex: 1,
                  }}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 7,
                      backgroundColor: m.included
                        ? colors.brand
                        : 'transparent',
                      borderWidth: 1.5,
                      borderColor: m.included ? colors.brand : colors.border,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {m.included && <Check size={13} color="#FFFFFF" />}
                  </View>
                  <UserAvatar
                    name={m.name}
                    avatarUrl={m.avatarUrl}
                    size={26}
                    backgroundColor={colors.brandLight}
                    textColor={colors.brand}
                  />
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      fontFamily: 'Inter_500Medium',
                      fontSize: 13,
                      color: m.included
                        ? colors.textPrimary
                        : colors.textMuted,
                    }}
                  >
                    {m.name}
                  </Text>
                </TouchableOpacity>

                {mode === 'PERCENTAGE' && (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: colors.bgInput,
                      borderRadius: 9,
                      borderWidth: 1,
                      borderColor: m.included ? colors.border : 'transparent',
                      paddingHorizontal: 8,
                      width: 78,
                      height: 34,
                      opacity: m.included ? 1 : 0.4,
                    }}
                  >
                    <TextInput
                      testID={`default-split-pct-${m.userId}`}
                      value={m.included ? m.percentageText : '0'}
                      onChangeText={(txt) =>
                        onChangePercentage(
                          m.userId,
                          txt.replace(/[^0-9.,]/g, ''),
                        )
                      }
                      editable={m.included}
                      keyboardType="decimal-pad"
                      style={{
                        flex: 1,
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 13,
                        color: colors.textPrimary,
                        textAlign: 'right',
                        padding: 0,
                      }}
                    />
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 12,
                        color: colors.textMuted,
                        marginLeft: 3,
                      }}
                    >
                      %
                    </Text>
                  </View>
                )}
              </View>
            ))}
          </View>

          {mode === 'PERCENTAGE' && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingTop: 2,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: pctValid ? colors.income : colors.expense,
                  fontVariant: ['tabular-nums'],
                }}
              >
                Suma: {pctSum.toFixed(1)}% {pctValid ? '(Listo)' : '(Debe ser 100%)'}
              </Text>
              <TouchableOpacity
                onPress={onDistributeEqually}
                disabled={includedCount === 0}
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
                <RotateCcw size={12} color={colors.brand} />
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: colors.brand,
                  }}
                >
                  Repartir igual
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </>
      )}
    </View>
  );
};
