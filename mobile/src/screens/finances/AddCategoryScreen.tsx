import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { ArrowLeft } from 'lucide-react-native';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useCategories } from '../../context/CategoriesContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import { Spinner } from '../../components/Spinner';
import { ColorPicker } from '../../components/ColorPicker';
import { CATEGORY_PRESET_COLORS } from '../../utils/categoryColors';
import { extractPlanLimitFeature } from '../../utils/billingErrors';

interface EditableCategoryParam {
  id: string;
  name: string;
  icon: string | null;
  type: 'EXPENSE' | 'INCOME';
}

export const AddCategoryScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const editingCategory: EditableCategoryParam | null =
    route.params?.category ?? null;
  const isEditing = Boolean(editingCategory?.id);

  const defaultType: 'EXPENSE' | 'INCOME' =
    editingCategory?.type === 'INCOME' || route.params?.defaultType === 'INCOME'
      ? 'INCOME'
      : 'EXPENSE';
  const lockType = Boolean(route.params?.lockType);
  const { colors, isDark } = useTheme();
  const { showAlert } = useDialog();
  const { refreshCategories } = useCategories();
  const { openPaywall, refreshStatus } = useSubscription();
  const insets = useSafeInsetsSafe();

  const [name, setName] = useState(editingCategory?.name ?? '');
  const [type, setType] = useState<'EXPENSE' | 'INCOME'>(defaultType);
  const [selectedColor, setSelectedColor] = useState(
    editingCategory?.icon && editingCategory.icon.startsWith('#')
      ? editingCategory.icon
      : CATEGORY_PRESET_COLORS[0],
  );
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);

  const handleSubmit = async () => {
    if (submittingRef.current || loading) return;
    if (!name.trim()) {
      await showAlert({
        title: 'Nombre requerido',
        message: 'Por favor ingresá un nombre para la categoría.',
      });
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    try {
      if (isEditing && editingCategory) {
        await apiClient.patch(`/categories/${editingCategory.id}`, {
          name: name.trim(),
          type,
          icon: selectedColor,
        });
      } else {
        await apiClient.post('/categories', {
          name: name.trim(),
          type,
          icon: selectedColor,
        });
      }
      await refreshCategories().catch(() => {});
      void refreshStatus();
      navigation.goBack();
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        openPaywall(limitFeature);
        return;
      }
      const msg = e.response?.data?.message || 'Error al guardar la categoría';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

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
          paddingHorizontal: 20,
          paddingTop: Math.max(insets.top + 10, 44),
          paddingBottom: 14,
          gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          disabled={loading}
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            backgroundColor: colors.bgCard,
            borderWidth: 1,
            borderColor: colors.border,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: loading ? 0.5 : 1,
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
        >
          {isEditing ? 'Editar categoría' : 'Nueva categoría'}
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }}
      >
        <View
          pointerEvents={loading ? 'none' : 'auto'}
          style={{ opacity: loading ? 0.65 : 1 }}
        >
          {/* Large centered live tag preview (floating, no outer input-like box) */}
          <View
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              paddingTop: 10,
              paddingBottom: 22,
            }}
          >
            <View
              testID="category-tag-preview"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 9,
                backgroundColor: `${selectedColor}20`,
                borderWidth: 1.5,
                borderColor: selectedColor,
                paddingHorizontal: 22,
                paddingVertical: 11,
                borderRadius: 999,
                maxWidth: '90%',
              }}
            >
              <View
                style={{
                  width: 11,
                  height: 11,
                  borderRadius: 6,
                  backgroundColor: selectedColor,
                }}
              />
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 18,
                  color: selectedColor,
                  flexShrink: 1,
                }}
              >
                {name.trim() ||
                  (isEditing ? editingCategory?.name : 'Nueva categoría')}
              </Text>
            </View>
          </View>

          {/* Type selector (dark-mode safe; oculto si lockType=true desde gastos grupales) */}
          {!lockType && (
            <View
              style={{
                flexDirection: 'row',
                backgroundColor: colors.bgCard,
                padding: 4,
                borderRadius: 14,
                marginBottom: 16,
                borderWidth: 1,
                borderColor: colors.borderSubtle,
              }}
            >
              <TouchableOpacity
                disabled={loading}
                onPress={() => setType('EXPENSE')}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  alignItems: 'center',
                  borderRadius: 10,
                  backgroundColor:
                    type === 'EXPENSE' ? colors.brandLight : 'transparent',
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
                disabled={loading}
                onPress={() => setType('INCOME')}
                style={{
                  flex: 1,
                  paddingVertical: 10,
                  alignItems: 'center',
                  borderRadius: 10,
                  backgroundColor:
                    type === 'INCOME' ? `${colors.income}20` : 'transparent',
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
          )}

          {/* Name input card */}
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 18,
              padding: 16,
              marginBottom: 16,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 3 },
              shadowOpacity: isDark ? 0.2 : 0.035,
              shadowRadius: 12,
              elevation: 2,
            }}
          >
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                marginBottom: 8,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}
            >
              Nombre
            </Text>
            <View
              style={{
                height: 46,
                justifyContent: 'center',
                backgroundColor: colors.bgInput,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 12,
                paddingHorizontal: 14,
                overflow: 'hidden',
              }}
            >
              <TextInput
                testID="category-name-input"
                value={name}
                onChangeText={setName}
                editable={!loading}
                autoFocus={!isEditing}
                returnKeyType="done"
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 15,
                  color: colors.textPrimary,
                  paddingVertical: 0,
                }}
              />
            </View>
          </View>

          {/* Color picker card */}
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 18,
              padding: 16,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 3 },
              shadowOpacity: isDark ? 0.2 : 0.035,
              shadowRadius: 12,
              elevation: 2,
            }}
          >
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                marginBottom: 12,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}
            >
              Color
            </Text>

            <ColorPicker
              value={selectedColor}
              onChange={setSelectedColor}
              disabled={loading}
            />
          </View>
        </View>
      </ScrollView>

      {/* Sticky Bottom Save Bar */}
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
          testID="save-category-button"
          onPress={handleSubmit}
          disabled={loading}
          activeOpacity={0.85}
          style={{
            backgroundColor: colors.brand,
            opacity: loading ? 0.8 : 1,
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
                {isEditing ? 'Guardando cambios...' : 'Creando categoría...'}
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
              {isEditing ? 'Guardar cambios' : 'Crear categoría'}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};
