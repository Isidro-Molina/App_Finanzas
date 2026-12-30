import React from 'react';
import { View, Text, TouchableOpacity, TextInput } from 'react-native';
import { Check, RotateCcw } from 'lucide-react-native';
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
  members: EditableDefaultSplitMember[];
  onToggleEnabled: (enabled: boolean) => void;
  onToggleMember: (userId: string) => void;
  onChangePercentage: (userId: string, value: string) => void;
  onDistributeEqually: () => void;
}

export function buildDefaultSplitPayload(
  enabled: boolean,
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
      error: 'Incluí al menos un integrante en la división por porcentajes.',
      payload: null,
    };
  }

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

export const DefaultSplitEditor: React.FC<DefaultSplitEditorProps> = ({
  enabled,
  members,
  onToggleEnabled,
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
    <View testID="default-split-editor" style={{ gap: 14 }}>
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
              fontSize: 14,
              color: colors.textPrimary,
              marginBottom: 3,
            }}
          >
            División por porcentajes
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              lineHeight: 17,
              color: colors.textMuted,
            }}
          >
            Definí un porcentaje fijo para cada integrante (ej. 60% / 40%). Se
            aplica solo a los gastos nuevos; los anteriores no se modifican.
          </Text>
        </View>
        <TouchableOpacity
          testID="default-split-toggle"
          activeOpacity={0.8}
          onPress={() => onToggleEnabled(!enabled)}
          style={{
            width: 46,
            height: 26,
            borderRadius: 13,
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
              width: 20,
              height: 20,
              borderRadius: 10,
              backgroundColor: '#FFFFFF',
              position: 'absolute',
              left: enabled ? 23 : 3,
            }}
          />
        </TouchableOpacity>
      </View>

      {enabled && (
        <>
          {/* Lista de integrantes con porcentaje */}
          <View style={{ gap: 8 }}>
            {members.map((m) => (
              <View
                key={m.userId}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: colors.bgInput,
                  borderRadius: 14,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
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
                    size={28}
                    backgroundColor={colors.brandLight}
                    textColor={colors.brand}
                  />
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      fontFamily: 'Inter_500Medium',
                      fontSize: 14,
                      color: m.included
                        ? colors.textPrimary
                        : colors.textMuted,
                    }}
                  >
                    {m.name}
                  </Text>
                </TouchableOpacity>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: colors.bgCard,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: m.included ? colors.border : 'transparent',
                    paddingHorizontal: 9,
                    width: 82,
                    height: 36,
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
                      fontSize: 14,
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
              </View>
            ))}
          </View>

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
              Suma: {pctSum.toFixed(1)}%{' '}
              {pctValid ? '(Listo)' : '(Debe ser 100%)'}
            </Text>
            <TouchableOpacity
              testID="default-split-distribute-equal"
              onPress={onDistributeEqually}
              disabled={includedCount === 0}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 9,
                backgroundColor: colors.brandLight,
              }}
            >
              <RotateCcw size={12} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: colors.brand,
                }}
              >
                Repartir igual
              </Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </View>
  );
};
