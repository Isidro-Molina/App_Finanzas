import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { ArrowLeft, Calendar, Download, Lock } from 'lucide-react-native';
import { Paths, File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useDialog } from '../../context/DialogContext';
import { useSubscription } from '../../context/SubscriptionContext';
import { useSafeInsetsSafe } from '../../hooks/useSafeInsetsSafe';
import { Spinner } from '../../components/Spinner';
import { extractPlanLimitFeature } from '../../utils/billingErrors';
import {
  ExportCsvType,
  buildCsvFileName,
  formatCsvDisplayDate,
  formatCsvQueryDate,
} from '../../utils/exportCsv';

type PresetKey =
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'LAST_3_MONTHS'
  | 'THIS_YEAR'
  | 'CUSTOM';

const PRESETS: Array<{ key: PresetKey; label: string }> = [
  { key: 'THIS_MONTH', label: 'Este mes' },
  { key: 'LAST_MONTH', label: 'Mes anterior' },
  { key: 'LAST_3_MONTHS', label: 'Últimos 3 meses' },
  { key: 'THIS_YEAR', label: 'Este año' },
  { key: 'CUSTOM', label: 'Personalizado' },
];

const TYPE_OPTIONS: Array<{ key: ExportCsvType; label: string }> = [
  { key: 'ALL', label: 'Todos' },
  { key: 'EXPENSE', label: 'Gastos' },
  { key: 'INCOME', label: 'Ingresos' },
];

function getPresetRange(preset: PresetKey): { from: Date; to: Date } {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (preset) {
    case 'THIS_MONTH':
      return {
        from: new Date(now.getFullYear(), now.getMonth(), 1),
        to: today,
      };
    case 'LAST_MONTH':
      return {
        from: new Date(now.getFullYear(), now.getMonth() - 1, 1),
        to: new Date(now.getFullYear(), now.getMonth(), 0),
      };
    case 'LAST_3_MONTHS':
      return {
        from: new Date(now.getFullYear(), now.getMonth() - 2, 1),
        to: today,
      };
    case 'THIS_YEAR':
      return {
        from: new Date(now.getFullYear(), 0, 1),
        to: today,
      };
    default:
      return {
        from: new Date(now.getFullYear(), now.getMonth(), 1),
        to: today,
      };
  }
}

function isDateInCurrentMonth(date: Date): boolean {
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth()
  );
}

export const ExportDataScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { colors, isDark } = useTheme();
  const { showAlert, toast } = useDialog();
  const { isPro, openPaywall } = useSubscription();
  const insets = useSafeInsetsSafe();

  const [preset, setPreset] = useState<PresetKey>('THIS_MONTH');
  const [exportType, setExportType] = useState<ExportCsvType>('ALL');
  const [fromDate, setFromDate] = useState<Date>(
    () => getPresetRange('THIS_MONTH').from,
  );
  const [toDate, setToDate] = useState<Date>(
    () => getPresetRange('THIS_MONTH').to,
  );
  const [pickerTarget, setPickerTarget] = useState<'FROM' | 'TO' | null>(null);
  const [maxPickerDate] = useState(() => new Date());

  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [cachedCsv, setCachedCsv] = useState<string>('');
  const [counting, setCounting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const rangeValidationError = useMemo(() => {
    const start = new Date(
      fromDate.getFullYear(),
      fromDate.getMonth(),
      fromDate.getDate(),
    );
    const end = new Date(
      toDate.getFullYear(),
      toDate.getMonth(),
      toDate.getDate(),
    );
    const today = new Date();
    today.setHours(23, 59, 59, 999);

    if (start > end) {
      return 'La fecha "Desde" no puede ser posterior a "Hasta".';
    }
    if (end > today) {
      return 'La fecha "Hasta" no puede superar el día de hoy.';
    }
    const monthsDiff =
      (end.getFullYear() - start.getFullYear()) * 12 +
      (end.getMonth() - start.getMonth());
    if (monthsDiff > 24) {
      return 'El rango máximo permitido es de 24 meses.';
    }
    return null;
  }, [fromDate, toDate]);

  useEffect(() => {
    if (rangeValidationError) {
      setPreviewCount(null);
      setCachedCsv('');
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setCounting(true);
      try {
        const params = new URLSearchParams({
          from: formatCsvQueryDate(fromDate),
          to: formatCsvQueryDate(toDate),
        });
        if (exportType !== 'ALL') {
          params.set('type', exportType);
        }
        const res = await apiClient.get(
          `/transactions/export-csv?${params.toString()}`,
        );
        if (cancelled) return;
        setPreviewCount(
          typeof res.data?.count === 'number' ? res.data.count : 0,
        );
        setCachedCsv(res.data?.csv || '');
      } catch (e: any) {
        if (!cancelled) {
          setPreviewCount(null);
          setCachedCsv('');
          const limitFeature = extractPlanLimitFeature(e);
          if (limitFeature) {
            openPaywall(limitFeature);
          }
        }
      } finally {
        if (!cancelled) setCounting(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fromDate, toDate, exportType, rangeValidationError, openPaywall]);

  const handleSelectPreset = (key: PresetKey) => {
    if (!isPro && key !== 'THIS_MONTH') {
      openPaywall('csv_range');
      return;
    }
    setPreset(key);
    setPickerTarget(null);
    if (key !== 'CUSTOM') {
      const range = getPresetRange(key);
      setFromDate(range.from);
      setToDate(range.to);
    }
  };

  const handleExport = async () => {
    if (rangeValidationError || !cachedCsv || !previewCount) return;

    setExporting(true);
    try {
      const fileName = buildCsvFileName(fromDate, toDate, exportType);
      const file = new File(Paths.document, fileName);
      if (file.exists) {
        file.delete();
      }
      file.create();
      file.write(cachedCsv);

      const isAvailable = await Sharing.isAvailableAsync();
      if (isAvailable) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'text/csv',
          dialogTitle: fileName,
          UTI: 'public.comma-separated-values-text',
        });
        toast('Archivo CSV listo para compartir');
      } else {
        await showAlert({
          title: 'Exportación lista',
          message: `Archivo guardado como "${fileName}".`,
        });
      }
    } catch (e: any) {
      const msg = e.response?.data?.message || 'Error al exportar los datos';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setExporting(false);
    }
  };

  const canExport =
    !rangeValidationError && !counting && !exporting && (previewCount ?? 0) > 0;

  const cardStyle = {
    backgroundColor: colors.bgCard,
    borderRadius: 18,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0.18 : 0.04,
    shadowRadius: 10,
    elevation: 2,
  };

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
          disabled={exporting}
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
            Exportar datos
          </Text>
          <Text
            style={{
              fontFamily: 'Inter_400Regular',
              fontSize: 12,
              color: colors.textMuted,
            }}
          >
            Descargá tus movimientos en formato CSV para Excel o planillas
          </Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 120 }}
      >
        {/* Tipo de movimientos */}
        <View style={cardStyle}>
          <Text
            style={{
              fontFamily: 'Inter_600SemiBold',
              fontSize: 11,
              color: colors.textMuted,
              textTransform: 'uppercase',
              letterSpacing: 0.6,
              marginBottom: 10,
            }}
          >
            Movimientos a incluir
          </Text>
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: colors.bgInput,
              padding: 4,
              borderRadius: 12,
              gap: 4,
            }}
          >
            {TYPE_OPTIONS.map((opt) => {
              const selected = exportType === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  disabled={exporting}
                  onPress={() => setExportType(opt.key)}
                  style={{
                    flex: 1,
                    paddingVertical: 9,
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
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Período y fechas */}
        <View style={cardStyle}>
          <Text
            style={{
              fontFamily: 'Inter_600SemiBold',
              fontSize: 11,
              color: colors.textMuted,
              textTransform: 'uppercase',
              letterSpacing: 0.6,
              marginBottom: 10,
            }}
          >
            Período
          </Text>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 8,
              marginBottom: 16,
            }}
          >
            {PRESETS.map((p) => {
              const selected = preset === p.key;
              const locked = !isPro && p.key !== 'THIS_MONTH';
              return (
                <TouchableOpacity
                  key={p.key}
                  testID={`export-preset-${p.key}`}
                  disabled={exporting}
                  onPress={() => handleSelectPreset(p.key)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 10,
                    borderWidth: 1.5,
                    borderColor: selected ? colors.brand : colors.border,
                    backgroundColor: selected
                      ? colors.brandLight
                      : colors.bgInput,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    opacity: locked ? 0.78 : 1,
                  }}
                >
                  {locked ? (
                    <Lock size={11} color={colors.textMuted} />
                  ) : null}
                  <Text
                    style={{
                      fontFamily: selected
                        ? 'Inter_600SemiBold'
                        : 'Inter_400Regular',
                      fontSize: 12,
                      color: selected ? colors.brand : colors.textSecondary,
                    }}
                  >
                    {p.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              disabled={exporting}
              onPress={() => {
                setPreset('CUSTOM');
                setPickerTarget(pickerTarget === 'FROM' ? null : 'FROM');
              }}
              style={{
                flex: 1,
                backgroundColor: colors.bgInput,
                borderWidth: 1.5,
                borderColor:
                  pickerTarget === 'FROM' ? colors.brand : colors.border,
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 11,
                  color: colors.textMuted,
                  marginBottom: 4,
                }}
              >
                Desde
              </Text>
              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
              >
                <Calendar size={14} color={colors.brand} />
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 13,
                    color: colors.textPrimary,
                  }}
                >
                  {formatCsvDisplayDate(fromDate)}
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={exporting}
              onPress={() => {
                setPreset('CUSTOM');
                setPickerTarget(pickerTarget === 'TO' ? null : 'TO');
              }}
              style={{
                flex: 1,
                backgroundColor: colors.bgInput,
                borderWidth: 1.5,
                borderColor:
                  pickerTarget === 'TO' ? colors.brand : colors.border,
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_500Medium',
                  fontSize: 11,
                  color: colors.textMuted,
                  marginBottom: 4,
                }}
              >
                Hasta
              </Text>
              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
              >
                <Calendar size={14} color={colors.brand} />
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 13,
                    color: colors.textPrimary,
                  }}
                >
                  {formatCsvDisplayDate(toDate)}
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          {pickerTarget ? (
            <View style={{ marginTop: 12 }}>
              <DateTimePicker
                value={pickerTarget === 'FROM' ? fromDate : toDate}
                mode="date"
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                maximumDate={maxPickerDate}
                themeVariant={isDark ? 'dark' : 'light'}
                onChange={(_event, date) => {
                  if (Platform.OS !== 'ios') setPickerTarget(null);
                  if (date) {
                    if (!isPro && !isDateInCurrentMonth(date)) {
                      setPickerTarget(null);
                      openPaywall('csv_range');
                      return;
                    }
                    if (pickerTarget === 'FROM') setFromDate(date);
                    else setToDate(date);
                  }
                }}
              />
            </View>
          ) : null}
        </View>

        {/* Resumen del archivo */}
        <View
          style={{
            ...cardStyle,
            backgroundColor: rangeValidationError ? '#FEF2F2' : colors.bgCard,
            borderColor: rangeValidationError ? '#FCA5A5' : colors.border,
          }}
        >
          {rangeValidationError ? (
            <Text
              style={{
                fontFamily: 'Inter_500Medium',
                fontSize: 13,
                color: '#DC2626',
              }}
            >
              {rangeValidationError}
            </Text>
          ) : counting ? (
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
            >
              <Spinner size={15} color={colors.brand} />
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 13,
                  color: colors.textMuted,
                }}
              >
                Calculando movimientos...
              </Text>
            </View>
          ) : (
            <View style={{ gap: 4 }}>
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 14,
                  color: colors.textPrimary,
                }}
              >
                {previewCount === 0
                  ? 'No hay movimientos en el período seleccionado'
                  : `Se exportarán ${previewCount ?? 0} movimientos`}
              </Text>
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 12,
                  color: colors.textMuted,
                }}
                numberOfLines={1}
              >
                Archivo: {buildCsvFileName(fromDate, toDate, exportType)}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Footer CTA */}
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
          paddingBottom: 28,
        }}
      >
        <TouchableOpacity
          testID="export-confirm-button"
          onPress={handleExport}
          disabled={!canExport}
          activeOpacity={0.85}
          style={{
            backgroundColor: colors.brand,
            borderRadius: 14,
            paddingVertical: 15,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            opacity: canExport ? 1 : 0.45,
          }}
        >
          {exporting ? (
            <>
              <Spinner size={18} color="#FFFFFF" />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 15,
                  color: '#FFFFFF',
                }}
              >
                Exportando...
              </Text>
            </>
          ) : (
            <>
              <Download size={18} color="#FFFFFF" />
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 15,
                  color: '#FFFFFF',
                }}
              >
                Exportar archivo CSV
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};
