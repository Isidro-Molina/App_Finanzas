import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  RefreshControl,
  Pressable,
} from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import apiClient from '../../api/client';
import { ArrowLeft, Plus, Pencil, Trash2, X, Eye, EyeOff, Lock } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useCategories, CachedCategory } from '../../context/CategoriesContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { Spinner } from '../../components/Spinner';
import { ColorPicker } from '../../components/ColorPicker';
import { CATEGORY_PRESET_COLORS, getCategoryColor } from '../../utils/categoryColors';
import { extractPlanLimitFeature } from '../../utils/billingErrors';

interface Category {
  id: string;
  name: string;
  icon: string | null; // color hex
  type: 'INCOME' | 'EXPENSE';
  userId: string | null; // null = global category
  isHidden?: boolean;
}

export const ManageCategoriesScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { colors } = useTheme();
  const { toast, showAlert, showConfirm } = useDialog();
  const { isPro, limits, openPaywall, refreshStatus } = useSubscription();
  const {
    categories,
    loading,
    refreshCategories,
    updateCategoriesCache,
  } = useCategories();

  const [refreshing, setRefreshing] = useState(false);
  const [filterType, setFilterType] = useState<'ALL' | 'EXPENSE' | 'INCOME'>('ALL');

  // Edit/create modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState(CATEGORY_PRESET_COLORS[0]);
  const [editType, setEditType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [saving, setSaving] = useState(false);

  const fetchCategories = useCallback(async () => {
    try {
      await refreshCategories();
    } finally {
      setRefreshing(false);
    }
  }, [refreshCategories]);

  useFocusEffect(useCallback(() => { void fetchCategories(); }, [fetchCategories]));

  const totalCustomCategories = categories.filter((c) => c.userId !== null).length;
  const atCategoryLimit =
    !isPro &&
    limits.categoriesMax !== null &&
    totalCustomCategories >= limits.categoriesMax;

  const openCreate = () => {
    if (atCategoryLimit) {
      openPaywall('categories');
      return;
    }
    setEditingCategory(null);
    setEditName('');
    setEditColor(CATEGORY_PRESET_COLORS[0]);
    setEditType('EXPENSE');
    setModalVisible(true);
  };

  const openEdit = (cat: Category) => {
    setEditingCategory(cat);
    setEditName(cat.name);
    setEditColor(cat.icon && cat.icon.startsWith('#') ? cat.icon : CATEGORY_PRESET_COLORS[0]);
    setEditType(cat.type);
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!editName.trim()) {
      await showAlert({ title: 'Nombre requerido', message: 'Ingresá un nombre para la categoría.' });
      return;
    }
    setSaving(true);
    try {
      if (editingCategory) {
        await apiClient.patch(`/categories/${editingCategory.id}`, {
          name: editName.trim(),
          icon: editColor,
          type: editType,
        });
      } else {
        await apiClient.post('/categories', {
          name: editName.trim(),
          icon: editColor,
          type: editType,
        });
      }
      await fetchCategories();
      void refreshStatus();
      setModalVisible(false);
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        setModalVisible(false);
        openPaywall(limitFeature);
        return;
      }
      const msg = e.response?.data?.message || 'Error al guardar';
      await showAlert({ title: 'Error', message: Array.isArray(msg) ? msg[0] : msg });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cat: Category) => {
    const confirmed = await showConfirm({
      title: 'Eliminar categoría',
      message: `¿Estás seguro de que querés eliminar "${cat.name}"? Esta acción no se puede deshacer.`,
      confirmText: 'Eliminar',
      destructive: true,
    });
    if (!confirmed) return;

    try {
      await apiClient.delete(`/categories/${cat.id}`);
      fetchCategories();
      void refreshStatus();
    } catch (e: any) {
      const msg = e.response?.data?.message || 'Error al eliminar';
      await showAlert({ title: 'Error', message: Array.isArray(msg) ? msg[0] : msg });
    }
  };

  const handleToggleVisibility = async (cat: Category) => {
    const nextHidden = !cat.isHidden;
    if (nextHidden) {
      const visibleOfSameType = categories.filter(
        (c) => c.type === cat.type && !c.isHidden,
      );
      if (visibleOfSameType.length <= 1) {
        toast('Debe quedar al menos una categoría visible');
        return;
      }
    }

    Haptics.selectionAsync().catch(() => {});
    updateCategoriesCache((prev) =>
      prev.map((c) => (c.id === cat.id ? { ...c, isHidden: nextHidden } : c)),
    );
    toast(
      nextHidden
        ? `${cat.name} oculta al cargar gastos`
        : `${cat.name} visible al cargar gastos`,
    );

    try {
      await apiClient.patch(`/categories/${cat.id}/visibility`, {
        hidden: nextHidden,
      });
    } catch (e: any) {
      updateCategoriesCache((prev) =>
        prev.map((c) => (c.id === cat.id ? { ...c, isHidden: !nextHidden } : c)),
      );
      const msg = e.response?.data?.message || 'No se pudo actualizar la visibilidad';
      toast(Array.isArray(msg) ? msg[0] : msg);
    }
  };

  const filtered = categories.filter((c) => filterType === 'ALL' || c.type === filterType);
  const personalCategories = filtered.filter((c) => c.userId !== null);
  const baseCategories = filtered.filter((c) => c.userId === null);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', alignItems: 'center' }}>
        <Spinner size="large" color={colors.brand} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 52, paddingBottom: 16, gap: 12 }}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: colors.bgCard, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}
        >
          <ArrowLeft size={18} color={colors.textSecondary} />
        </TouchableOpacity>
        <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 20, color: colors.textPrimary, flex: 1 }}>
          Mis Categorías
        </Text>
        <TouchableOpacity
          onPress={openCreate}
          style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', shadowColor: colors.brand, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.4, shadowRadius: 8, elevation: 4 }}
        >
          {atCategoryLimit ? <Lock size={16} color="#fff" /> : <Plus size={18} color="#fff" />}
        </TouchableOpacity>
      </View>

      {/* Filter tabs */}
      <View style={{ paddingHorizontal: 20, marginBottom: 16 }}>
        <View style={{ flexDirection: 'row', backgroundColor: colors.bgCard, padding: 5, borderRadius: 14, gap: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1 }}>
          {(['ALL', 'EXPENSE', 'INCOME'] as const).map((f) => (
            <TouchableOpacity
              key={f}
              onPress={() => setFilterType(f)}
              style={{ flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center', backgroundColor: filterType === f ? colors.brand : 'transparent' }}
            >
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 12, color: filterType === f ? '#fff' : colors.textMuted }}>
                {f === 'ALL' ? 'Todas' : f === 'EXPENSE' ? 'Gastos' : 'Ingresos'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 8 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchCategories(); }} tintColor={colors.brand} />}
      >
        {filtered.length === 0 ? (
          <View style={{ backgroundColor: colors.bgCard, borderRadius: 18, padding: 32, alignItems: 'center', marginTop: 8 }}>
            <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 15, color: colors.textPrimary, marginBottom: 6 }}>
              Sin categorías aún
            </Text>
            <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textMuted, textAlign: 'center' }}>
              Tocá el "+" para crear tu primera categoría.
            </Text>
          </View>
        ) : (
          <View style={{ gap: 18 }}>
            {/* Mis categorías (editables) */}
            <View style={{ gap: 8 }}>
              <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: 4 }}>
                Mis categorías
              </Text>
              {personalCategories.length === 0 ? (
                <View style={{ backgroundColor: colors.bgCard, borderRadius: 14, padding: 16 }}>
                  <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.textMuted }}>
                    Todavía no creaste categorías propias. Tocá "+" para sumar una.
                  </Text>
                </View>
              ) : (
                personalCategories.map((cat) => {
                  const catColor = getCategoryColor(cat.icon, cat.name);
                  return (
                    <View
                      key={cat.id}
                      style={{ backgroundColor: colors.bgCard, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 3, elevation: 1 }}
                    >
                      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: `${catColor}18`, alignItems: 'center', justifyContent: 'center' }}>
                        <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: catColor }} />
                      </View>

                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: colors.textPrimary, marginBottom: 3 }}>
                          {cat.name}
                        </Text>
                        <View style={{ backgroundColor: cat.type === 'EXPENSE' ? '#FEF2F2' : '#ECFDF5', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, alignSelf: 'flex-start' }}>
                          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 10, color: cat.type === 'EXPENSE' ? '#DC2626' : '#059669' }}>
                            {cat.type === 'EXPENSE' ? 'Gasto' : 'Ingreso'}
                          </Text>
                        </View>
                      </View>

                      <TouchableOpacity
                        onPress={() => openEdit(cat)}
                        style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: colors.bgSubtle, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Pencil size={15} color={colors.textSecondary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleDelete(cat)}
                        style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: '#FEF2F2', alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Trash2 size={15} color="#EF4444" />
                      </TouchableOpacity>
                    </View>
                  );
                })
              )}
            </View>

            {/* Categorías base (no editables, visibilidad configurable) */}
            {baseCategories.length > 0 && (
              <View style={{ gap: 8 }}>
                <View style={{ paddingHorizontal: 4 }}>
                  <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.8 }}>
                    Categorías base
                  </Text>
                  <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                    Vienen por defecto y no se pueden editar. Podés ocultarlas al cargar gastos.
                  </Text>
                </View>

                {baseCategories.map((cat) => {
                  const catColor = getCategoryColor(cat.icon, cat.name);
                  const isHidden = Boolean(cat.isHidden);
                  return (
                    <View
                      key={cat.id}
                      style={{ backgroundColor: colors.bgCard, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 3, elevation: 1 }}
                    >
                      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: isHidden ? 0.4 : 1 }}>
                        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: `${catColor}18`, alignItems: 'center', justifyContent: 'center' }}>
                          <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: catColor }} />
                        </View>

                        <View style={{ flex: 1 }}>
                          <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: colors.textPrimary, marginBottom: 3 }}>
                            {cat.name}
                          </Text>
                          <View style={{ backgroundColor: cat.type === 'EXPENSE' ? '#FEF2F2' : '#ECFDF5', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, alignSelf: 'flex-start' }}>
                            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 10, color: cat.type === 'EXPENSE' ? '#DC2626' : '#059669' }}>
                              {cat.type === 'EXPENSE' ? 'Gasto' : 'Ingreso'}
                            </Text>
                          </View>
                        </View>
                      </View>

                      <TouchableOpacity
                        onPress={() => handleToggleVisibility(cat)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 10,
                          backgroundColor: isHidden ? colors.bgSubtle : colors.brandLight,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {isHidden ? (
                          <EyeOff size={16} color={colors.textMuted} />
                        ) : (
                          <Eye size={16} color={colors.brand} />
                        )}
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Create/Edit Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => { if (!saving) setModalVisible(false); }}
      >
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' }}
          onPress={() => { if (!saving) setModalVisible(false); }}
        >
          <Pressable style={{ backgroundColor: colors.bgCard, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 40, shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.08, shadowRadius: 16, elevation: 10 }} onPress={() => {}}>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <Text style={{ fontFamily: 'Outfit_700Bold', fontSize: 18, color: colors.textPrimary }}>
                {editingCategory ? 'Editar categoría' : 'Nueva categoría'}
              </Text>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                disabled={saving}
                style={{ opacity: saving ? 0.4 : 1 }}
              >
                <X size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Type selector */}
            <View style={{ flexDirection: 'row', backgroundColor: colors.bgInput, padding: 5, borderRadius: 12, marginBottom: 16, gap: 4 }}>
              <TouchableOpacity onPress={() => setEditType('EXPENSE')} style={{ flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center', backgroundColor: editType === 'EXPENSE' ? '#EFF6FF' : 'transparent' }}>
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: editType === 'EXPENSE' ? '#2563EB' : colors.textMuted }}>Gasto</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setEditType('INCOME')} style={{ flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center', backgroundColor: editType === 'INCOME' ? '#ECFDF5' : 'transparent' }}>
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 13, color: editType === 'INCOME' ? '#059669' : colors.textMuted }}>Ingreso</Text>
              </TouchableOpacity>
            </View>

            {/* Name */}
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
              Nombre
            </Text>
            <TextInput
              value={editName}
              onChangeText={setEditName}
              autoFocus
              style={{ borderWidth: 1.5, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontFamily: 'Inter_500Medium', fontSize: 15, color: colors.textPrimary, backgroundColor: colors.bgInput, marginBottom: 16 }}
            />

            {/* Color picker */}
            <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 11, color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 12 }}>
              Color
            </Text>
            <View style={{ marginBottom: 24 }}>
              <ColorPicker
                value={editColor}
                onChange={setEditColor}
                disabled={saving}
              />
            </View>

            <TouchableOpacity
              onPress={handleSave}
              disabled={saving}
              style={{ backgroundColor: colors.brand, borderRadius: 14, paddingVertical: 16, alignItems: 'center', shadowColor: colors.brand, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 4, opacity: saving ? 0.7 : 1 }}
            >
              {saving ? <Spinner size={18} color="#fff" /> : <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 16, color: '#fff' }}>{editingCategory ? 'Guardar cambios' : 'Crear categoría'}</Text>}
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};
