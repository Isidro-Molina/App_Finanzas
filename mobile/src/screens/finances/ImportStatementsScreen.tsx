import React, { useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Modal,
  Pressable,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import * as DocumentPicker from 'expo-document-picker';
import {
  ArrowLeft,
  Upload,
  FileText,
  Check,
  AlertTriangle,
  Crown,
  Tag,
  X,
} from 'lucide-react-native';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useCategories } from '../../context/CategoriesContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { Spinner } from '../../components/Spinner';
import { extractPlanLimitFeature } from '../../utils/billingErrors';
import { formatCurrency } from '../../utils/currency';
import { formatForeignAmount } from '../../utils/exchangeRates';
import { getCategoryColor } from '../../utils/categoryColors';
import { awaitDashboardRefresh } from '../../utils/syncEvents';

export interface PreviewMovement {
  tempId: string;
  date: string;
  description: string;
  amount: string;
  currency: string;
  type: 'EXPENSE' | 'INCOME';
  suggestedCategoryId: string | null;
  suggestedCategoryName: string;
  isDuplicate: boolean;
  duplicateReason: string | null;
}

interface ReviewItem extends PreviewMovement {
  selected: boolean;
  categoryId: string | null;
  categoryName: string;
}

function safeDecodeFileName(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name.replace(/%20/g, ' ');
  }
}

export const ImportStatementsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const { showAlert, toast } = useDialog();
  const { categories } = useCategories();
  const { isPro, openPaywall } = useSubscription();
  const insets = useSafeInsetsSafe();

  const [uploading, setUploading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const confirmingRef = useRef(false);
  const [fileMeta, setFileMeta] = useState<{
    fileName: string;
    format: 'PDF' | 'CSV';
    duplicatesCount: number;
  } | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [editingCategoryFor, setEditingCategoryFor] = useState<ReviewItem | null>(
    null,
  );

  const selectedItems = useMemo(
    () => items.filter((it) => it.selected),
    [items],
  );

  const selectionMode = useMemo<'NONE' | 'ALL' | 'NEW' | 'CUSTOM'>(() => {
    if (items.length === 0) return 'NONE';
    const selectedCount = selectedItems.length;
    if (selectedCount === 0) return 'NONE';
    if (selectedCount === items.length) return 'ALL';
    const matchesOnlyNew = items.every((it) => it.selected === !it.isDuplicate);
    if (matchesOnlyNew) return 'NEW';
    return 'CUSTOM';
  }, [items, selectedItems]);

  const selectedExpenseTotalsLabel = useMemo(() => {
    const totals = new Map<string, number>();
    for (const it of selectedItems) {
      if (it.type !== 'EXPENSE') continue;
      const curr = (it.currency || 'ARS').toUpperCase();
      totals.set(curr, (totals.get(curr) ?? 0) + Number(it.amount || 0));
    }
    if (totals.size === 0) return formatCurrency(0);
    return Array.from(totals.entries())
      .map(([curr, sum]) =>
        curr === 'ARS' ? formatCurrency(sum) : formatForeignAmount(sum, curr),
      )
      .join(' + ');
  }, [selectedItems]);

  const applyPreviewResponse = (data: any, fallbackName: string) => {
    const previewItems: PreviewMovement[] = data?.items ?? [];
    setFileMeta({
      fileName: safeDecodeFileName(data?.fileName || fallbackName),
      format: data?.format === 'PDF' ? 'PDF' : 'CSV',
      duplicatesCount: Number(data?.duplicatesCount ?? 0),
    });

    setItems(
      previewItems.map((it) => ({
        ...it,
        selected: !it.isDuplicate,
        categoryId: it.suggestedCategoryId,
        categoryName: it.suggestedCategoryName,
      })),
    );
  };

  const handlePickFile = async () => {
    if (!isPro) {
      openPaywall('pdf_import');
      return;
    }

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'text/csv',
          'text/comma-separated-values',
          'text/plain',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      if (asset.size && asset.size > 5 * 1024 * 1024) {
        await showAlert({
          title: 'Archivo demasiado grande',
          message: 'El tamaño máximo permitido para resúmenes es de 5 MB.',
        });
        return;
      }

      setUploading(true);
      const formData = new FormData();
      formData.append('file', {
        uri: asset.uri,
        name: asset.name || 'resumen.csv',
        type: asset.mimeType || 'application/octet-stream',
      } as any);

      const res = await apiClient.post('/transactions/import/preview', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 30000,
      });

      applyPreviewResponse(res.data, asset.name || 'Resumen');
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        openPaywall(limitFeature);
        return;
      }
      const msg =
        e.response?.data?.message ||
        'No se pudo analizar el archivo seleccionado.';
      await showAlert({
        title: 'Error al analizar resumen',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setUploading(false);
    }
  };

  const toggleItem = (tempId: string) => {
    setItems((prev) =>
      prev.map((it) =>
        it.tempId === tempId ? { ...it, selected: !it.selected } : it,
      ),
    );
  };

  const selectOnlyNew = () => {
    setItems((prev) => prev.map((it) => ({ ...it, selected: !it.isDuplicate })));
  };

  const selectAll = () => {
    setItems((prev) => prev.map((it) => ({ ...it, selected: true })));
  };

  const clearSelection = () => {
    setItems((prev) => prev.map((it) => ({ ...it, selected: false })));
  };

  const handleAssignCategory = (categoryId: string, categoryName: string) => {
    if (!editingCategoryFor) return;
    const targetId = editingCategoryFor.tempId;
    setItems((prev) =>
      prev.map((it) =>
        it.tempId === targetId
          ? { ...it, categoryId, categoryName }
          : it,
      ),
    );
    setEditingCategoryFor(null);
  };

  const handleConfirmImport = async () => {
    if (confirmingRef.current) return;
    if (selectedItems.length === 0) {
      await showAlert({
        title: 'Sin movimientos seleccionados',
        message: 'Marcá al menos un movimiento para importar.',
      });
      return;
    }

    const missingCategory = selectedItems.find((it) => !it.categoryId);
    if (missingCategory) {
      await showAlert({
        title: 'Categoría faltante',
        message: `Elegí una categoría para "${missingCategory.description}" antes de importar.`,
      });
      return;
    }

    confirmingRef.current = true;
    setConfirming(true);
    try {
      const payload = {
        items: selectedItems.map((it) => ({
          amount: it.amount,
          currency: it.currency || 'ARS',
          type: it.type,
          categoryId: it.categoryId,
          description: it.description,
          date: it.date,
        })),
      };

      const res = await apiClient.post('/transactions/import/confirm', payload);
      const count = Number(res.data?.importedCount ?? selectedItems.length);
      await awaitDashboardRefresh();
      toast(
        count === 1
          ? '1 movimiento importado correctamente'
          : `${count} movimientos importados correctamente`,
      );
      navigation.goBack();
    } catch (e: any) {
      const limitFeature = extractPlanLimitFeature(e);
      if (limitFeature) {
        openPaywall(limitFeature);
        return;
      }
      const msg =
        e.response?.data?.message || 'Error al confirmar la importación.';
      await showAlert({
        title: 'Error al importar',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      confirmingRef.current = false;
      setConfirming(false);
    }
  };

  const modalCategories = editingCategoryFor
    ? categories.filter((c) => c.type === editingCategoryFor.type && !c.isHidden)
    : [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: Math.max(insets.top + 10, 44),
          paddingBottom: 16,
          gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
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
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontFamily: 'Outfit_700Bold',
              fontSize: 20,
              color: colors.textPrimary,
            }}
          >
            Importar resumen
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              color: colors.textMuted,
            }}
          >
            Subí el resumen de tu banco o tarjeta
          </Text>
        </View>
      </View>

      <FlatList
        data={isPro ? items : []}
        keyExtractor={(item) => item.tempId}
        showsVerticalScrollIndicator={false}
        initialNumToRender={20}
        maxToRenderPerBatch={20}
        windowSize={7}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: 120 + Math.max(insets.bottom, 16),
        }}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        ListHeaderComponent={
          !isPro ? (
          <View
            testID="import-pro-gate"
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 20,
              padding: 22,
              borderWidth: 1,
              borderColor: colors.border,
              alignItems: 'center',
              gap: 12,
            }}
          >
            <View
              style={{
                width: 52,
                height: 52,
                borderRadius: 16,
                backgroundColor: colors.brandLight,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Crown size={26} color={colors.brand} />
            </View>
            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontSize: 18,
                color: colors.textPrimary,
                textAlign: 'center',
              }}
            >
              Función disponible en Plan Pro y Plan Viaje
            </Text>
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 13,
                color: colors.textSecondary,
                textAlign: 'center',
                lineHeight: 19,
              }}
            >
              Subí el resumen PDF o CSV de tu banco o tarjeta para detectar movimientos automáticamente, asignar categorías y evitar duplicados.
            </Text>
            <TouchableOpacity
              testID="import-open-paywall-button"
              onPress={() => openPaywall('pdf_import')}
              activeOpacity={0.85}
              style={{
                marginTop: 4,
                width: '100%',
                backgroundColor: colors.brand,
                borderRadius: 14,
                paddingVertical: 14,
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
                Ver planes Pro y Viaje
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Selector de archivo */}
            <TouchableOpacity
              testID="import-pick-file-button"
              onPress={handlePickFile}
              disabled={uploading}
              activeOpacity={0.8}
              style={{
                backgroundColor: colors.bgCard,
                borderRadius: 20,
                padding: 20,
                borderWidth: 1.5,
                borderStyle: 'dashed',
                borderColor: colors.brand,
                alignItems: 'center',
                gap: 8,
                marginBottom: 16,
              }}
            >
              {uploading ? (
                <>
                  <Spinner size={28} color={colors.brand} />
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 14,
                      color: colors.textPrimary,
                    }}
                  >
                    Analizando resumen bancario...
                  </Text>
                </>
              ) : (
                <>
                  <View
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 14,
                      backgroundColor: colors.brandLight,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Upload size={22} color={colors.brand} />
                  </View>
                  <Text
                    style={{
                      fontFamily: 'Outfit_700Bold',
                      fontSize: 15,
                      color: colors.textPrimary,
                    }}
                  >
                    {fileMeta ? 'Elegir otro archivo' : 'Elegir archivo PDF o CSV'}
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 12,
                      color: colors.textMuted,
                      textAlign: 'center',
                    }}
                  >
                    Hasta 5 MB. Detectamos fechas, montos, categorías y posibles duplicados.
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {/* Resumen del archivo analizado */}
            {fileMeta && (
              <View
                style={{
                  backgroundColor: colors.bgCard,
                  borderRadius: 16,
                  padding: 14,
                  borderWidth: 1,
                  borderColor: colors.border,
                  marginBottom: 14,
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <FileText size={18} color={colors.brand} />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 13,
                        color: colors.textPrimary,
                      }}
                      numberOfLines={1}
                    >
                      {fileMeta.fileName}
                    </Text>
                    <Text
                      style={{
                        fontFamily: 'Inter_400Regular',
                        fontSize: 11,
                        color: colors.textMuted,
                      }}
                    >
                      Formato {fileMeta.format} · {items.length} detectados
                      {fileMeta.duplicatesCount > 0
                        ? ` · ${fileMeta.duplicatesCount} posibles duplicados`
                        : ''}
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <TouchableOpacity
                    testID="import-filter-new"
                    onPress={selectOnlyNew}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor:
                        selectionMode === 'NEW'
                          ? colors.brandLight
                          : colors.bgSubtle,
                      borderWidth: 1,
                      borderColor:
                        selectionMode === 'NEW' ? colors.brand : 'transparent',
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 11,
                        color:
                          selectionMode === 'NEW'
                            ? colors.brand
                            : colors.textSecondary,
                      }}
                    >
                      Solo nuevos
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="import-filter-all"
                    onPress={selectAll}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor:
                        selectionMode === 'ALL'
                          ? colors.brandLight
                          : colors.bgSubtle,
                      borderWidth: 1,
                      borderColor:
                        selectionMode === 'ALL' ? colors.brand : 'transparent',
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 11,
                        color:
                          selectionMode === 'ALL'
                            ? colors.brand
                            : colors.textSecondary,
                      }}
                    >
                      Todos
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="import-filter-none"
                    onPress={clearSelection}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor:
                        selectionMode === 'NONE'
                          ? colors.brandLight
                          : colors.bgSubtle,
                      borderWidth: 1,
                      borderColor:
                        selectionMode === 'NONE' ? colors.brand : 'transparent',
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 11,
                        color:
                          selectionMode === 'NONE'
                            ? colors.brand
                            : colors.textSecondary,
                      }}
                    >
                      Ninguno
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </>
        )}
        renderItem={({ item }) => {
          const isIncome = item.type === 'INCOME';
          const catObj = categories.find((c) => c.id === item.categoryId);
          const catColor = getCategoryColor(catObj?.icon ?? null, item.categoryName);
          const dateLabel = new Date(item.date).toLocaleDateString('es-AR', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          });

          return (
            <View
              testID={`import-row-${item.tempId}`}
              style={{
                backgroundColor: colors.bgCard,
                borderRadius: 16,
                padding: 14,
                borderWidth: 1.5,
                borderColor: item.selected ? colors.brand : colors.border,
                opacity: item.selected ? 1 : 0.65,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                <TouchableOpacity
                  testID={`import-checkbox-${item.tempId}`}
                  onPress={() => toggleItem(item.tempId)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 7,
                    borderWidth: item.selected ? 0 : 1.5,
                    borderColor: colors.border,
                    backgroundColor: item.selected
                      ? colors.brand
                      : colors.bgInput,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginTop: 2,
                  }}
                >
                  {item.selected && <Check size={14} color="#FFFFFF" />}
                </TouchableOpacity>

                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 14,
                      color: colors.textPrimary,
                    }}
                  >
                    {item.description}
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 11,
                      color: colors.textMuted,
                      marginTop: 2,
                    }}
                  >
                    {dateLabel} · {item.currency}
                  </Text>
                </View>

                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 15,
                    color: isIncome ? colors.income : colors.expense,
                  }}
                >
                  {isIncome ? '+' : '-'}
                  {item.currency && item.currency !== 'ARS'
                    ? formatForeignAmount(item.amount, item.currency)
                    : formatCurrency(item.amount)}
                </Text>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                  paddingLeft: 34,
                }}
              >
                <TouchableOpacity
                  testID={`import-category-${item.tempId}`}
                  onPress={() => setEditingCategoryFor(item)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 8,
                    backgroundColor: `${catColor}18`,
                    borderWidth: 1,
                    borderColor: `${catColor}40`,
                  }}
                >
                  <Tag size={11} color={catColor} />
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 11,
                      color: catColor,
                    }}
                  >
                    {item.categoryName}
                  </Text>
                </TouchableOpacity>

                {item.isDuplicate && (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      backgroundColor: isDark ? '#78350F' : '#FEF3C7',
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 8,
                    }}
                  >
                    <AlertTriangle size={11} color="#D97706" />
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 10,
                        color: isDark ? '#FDE68A' : '#92400E',
                      }}
                    >
                      Posible duplicado
                    </Text>
                  </View>
                )}
              </View>
            </View>
          );
        }}
      />

      {/* Footer de confirmación */}
      {isPro && items.length > 0 && (
        <View
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            backgroundColor: colors.bgCard,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom: Math.max(insets.bottom + 8, 24),
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
            <Text
              style={{
                fontFamily: 'Inter_500Medium',
                fontSize: 12,
                color: colors.textMuted,
              }}
            >
              Seleccionados: {selectedItems.length} de {items.length}
            </Text>
            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontSize: 13,
                color: colors.textPrimary,
                flexShrink: 1,
                textAlign: 'right',
              }}
              numberOfLines={1}
            >
              Gastos: {selectedExpenseTotalsLabel}
            </Text>
          </View>
          <TouchableOpacity
            testID="import-confirm-button"
            onPress={handleConfirmImport}
            disabled={confirming || selectedItems.length === 0}
            activeOpacity={0.85}
            style={{
              backgroundColor: colors.brand,
              opacity: confirming || selectedItems.length === 0 ? 0.5 : 1,
              borderRadius: 14,
              paddingVertical: 15,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
            }}
          >
            {confirming ? (
              <Spinner size={18} color="#FFFFFF" />
            ) : (
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 15,
                  color: '#FFFFFF',
                }}
              >
                Importar {selectedItems.length}{' '}
                {selectedItems.length === 1 ? 'movimiento' : 'movimientos'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* Modal para cambiar categoría de un movimiento */}
      <Modal
        visible={!!editingCategoryFor}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingCategoryFor(null)}
      >
        <Pressable
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            justifyContent: 'center',
            paddingHorizontal: 24,
          }}
          onPress={() => setEditingCategoryFor(null)}
        >
          <Pressable
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 20,
              padding: 20,
              maxHeight: '70%',
            }}
            onPress={() => {}}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 14,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 16,
                  color: colors.textPrimary,
                }}
              >
                Elegir categoría
              </Text>
              <TouchableOpacity
                onPress={() => setEditingCategoryFor(null)}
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

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {modalCategories.map((cat) => {
                  const catColor = getCategoryColor(cat.icon, cat.name);
                  const isSelected = editingCategoryFor?.categoryId === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      onPress={() => handleAssignCategory(cat.id, cat.name)}
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 9,
                        borderRadius: 10,
                        borderWidth: 1.5,
                        borderColor: isSelected ? catColor : `${catColor}35`,
                        backgroundColor: isSelected
                          ? `${catColor}20`
                          : colors.bgInput,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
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
                            : 'Inter_400Regular',
                          fontSize: 13,
                          color: isSelected ? catColor : colors.textPrimary,
                        }}
                      >
                        {cat.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
};
