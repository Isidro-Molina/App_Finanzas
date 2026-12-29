import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  RefreshControl,
  Pressable,
  Image,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
  AppState,
  AppStateStatus,
} from 'react-native';
import {
  useFocusEffect,
  useRoute,
  useNavigation,
} from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import apiClient from '../../api/client';
import { Spinner } from '../../components/Spinner';
import { UserAvatar } from '../../components/UserAvatar';
import {
  registerGroupDetailRefresh,
  wasGroupJustSynced,
} from '../../utils/syncEvents';
import {
  ArrowLeft,
  UserPlus,
  Receipt,
  Scale,
  ArrowRight,
  CheckCircle2,
  Users,
  Plus,
  X,
  Pencil,
  LogOut,
  Crown,
  Trash2,
  Send,
  Camera,
  ImagePlus,
  Check,
  Clock,
  Eye,
  Wallet,
  List,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useDialog } from '../../context/DialogContext';
import { formatCurrency } from '../../utils/currency';
import {
  getRateMeta,
  formatForeignAmount,
  CurrencyCode,
} from '../../utils/exchangeRates';
import { getCategoryColor } from '../../utils/categoryColors';
import type { PaymentMethod } from '../../utils/paymentApps';
import {
  DefaultSplitEditor,
  EditableDefaultSplitMember,
  GroupDefaultSplitConfig,
  buildDefaultSplitPayload,
} from '../../components/split/DefaultSplitEditor';

interface Member {
  userId: string;
  role: 'ADMIN' | 'MEMBER';
  user: {
    id: string;
    name: string;
    email: string;
    avatarUrl?: string | null;
    paymentAlias?: string | null;
    paymentBank?: string | null;
    paymentMethods?: PaymentMethod[];
  };
}

interface GroupDetail {
  id: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  isSettled: boolean;
  strictPayments?: boolean;
  defaultSplitConfig?: GroupDefaultSplitConfig | null;
  members: Member[];
  createdBy: { id?: string; name: string; email?: string };
}

interface SplitItem {
  id: string;
  userId: string;
  amountOwed: string;
  isPaid: boolean;
  paidCurrency?: CurrencyCode | null;
  user: { id: string; name: string; email?: string; avatarUrl?: string | null };
}

interface GroupExpenseItemRow {
  id: string;
  name: string;
  quantity: string | number;
  unitPrice: string | number;
  total: string | number;
}

interface ExpenseCategory {
  id: string;
  name: string;
  icon: string | null;
  type: 'INCOME' | 'EXPENSE';
}

interface Expense {
  id: string;
  description: string;
  amount: string;
  currency?: string;
  originalAmount?: string | number | null;
  exchangeRate?: string | number | null;
  rateType?: string | null;
  date: string;
  paidById?: string;
  categoryId?: string | null;
  category?: ExpenseCategory | null;
  paidBy: {
    id: string;
    name: string;
    paymentAlias?: string | null;
    paymentBank?: string | null;
    paymentMethods?: PaymentMethod[];
  };
  splits?: SplitItem[];
  items?: GroupExpenseItemRow[];
}

interface DebtTransaction {
  from: { id: string; name: string };
  to: {
    id: string;
    name: string;
    paymentAlias?: string | null;
    paymentBank?: string | null;
    paymentMethods?: PaymentMethod[];
  };
  amount: number;
}

interface BalanceData {
  isSettled: boolean;
  balances: Array<{
    userId: string;
    name: string;
    avatarUrl?: string | null;
    net: number;
  }>;
  transactions: DebtTransaction[];
}

interface ConfirmingPaymentState {
  split: SplitItem;
  currency: CurrencyCode;
}

const AVATAR_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];

export const GroupDetailScreen = () => {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const { groupId, refreshTimestamp } = route.params || {};
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const { showAlert, showConfirm, toast } = useDialog();

  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [balance, setBalance] = useState<BalanceData | null>(null);
  const [activeTab, setActiveTab] = useState<'EXPENSES' | 'BALANCE'>(
    'EXPENSES',
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  // Modal invitar / sugerir miembro
  const [isAddMemberOpen, setIsAddMemberOpen] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [inviting, setInviting] = useState(false);

  // Modal editar grupo (solo Admin)
  const [isEditGroupOpen, setIsEditGroupOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editIcon, setEditIcon] = useState<string | null>(null);
  const [editStrictPayments, setEditStrictPayments] = useState(false);
  const [editDefaultSplitEnabled, setEditDefaultSplitEnabled] = useState(false);
  const [editDefaultSplitMode, setEditDefaultSplitMode] = useState<
    'EQUAL' | 'PERCENTAGE'
  >('EQUAL');
  const [editDefaultSplitMembers, setEditDefaultSplitMembers] = useState<
    EditableDefaultSplitMember[]
  >([]);
  const [savingGroup, setSavingGroup] = useState(false);

  // Bottom sheet detalle de gasto
  const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);
  const [togglingSplitId, setTogglingSplitId] = useState<string | null>(null);
  const [deletingExpense, setDeletingExpense] = useState(false);
  const expenseActionBusyRef = useRef(false);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const [confirmingPayment, setConfirmingPayment] =
    useState<ConfirmingPaymentState | null>(null);

  const isExpenseActionBusy = togglingSplitId !== null || deletingExpense;

  // Bottom sheet detalles del grupo / miembros
  const [isManageMembersOpen, setIsManageMembersOpen] = useState(false);
  const [leavingGroup, setLeavingGroup] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<
    Array<{ userId: string; user: { name: string; email: string } }>
  >([]);

  const currentMember = group?.members.find((m) => m.userId === user?.id);
  const isAdmin = currentMember?.role === 'ADMIN';

  const closeExpenseSheet = (force = false) => {
    if (!force && (isExpenseActionBusy || expenseActionBusyRef.current)) return;
    setConfirmingPayment(null);
    setSelectedExpense(null);
  };

  const fetchData = useCallback(
    async (showLoadingOverlay = false) => {
      if (showLoadingOverlay) setIsUpdating(true);
      try {
        const [groupRes, expRes, balRes] = await Promise.all([
          apiClient.get(`/groups/${groupId}`),
          apiClient.get(`/groups/${groupId}/expenses`),
          apiClient.get(`/groups/${groupId}/balance`),
        ]);
        setGroup(groupRes.data);
        setExpenses(expRes.data);
        setBalance(balRes.data);

        setSelectedExpense((prev) => {
          if (!prev) return null;
          const updatedExp = (expRes.data as Expense[]).find(
            (e) => e.id === prev.id,
          );
          return updatedExp ?? prev;
        });
      } catch (e) {
        console.error('Error al cargar grupo:', e);
      } finally {
        setLoading(false);
        setRefreshing(false);
        setIsUpdating(false);
      }
    },
    [groupId],
  );

  useEffect(() => {
    return registerGroupDetailRefresh(groupId, () => fetchData(false));
  }, [groupId, fetchData]);

  useFocusEffect(
    useCallback(() => {
      if (!wasGroupJustSynced(groupId)) {
        fetchData(false);
      }

      appStateRef.current = AppState.currentState;
      const subscription = AppState.addEventListener(
        'change',
        (nextState: AppStateStatus) => {
          const prev = appStateRef.current;
          appStateRef.current = nextState;
          if (
            (prev === 'background' || prev === 'inactive') &&
            nextState === 'active' &&
            !expenseActionBusyRef.current
          ) {
            fetchData(false);
          }
        },
      );

      return () => {
        subscription.remove();
      };
    }, [groupId, refreshTimestamp, fetchData]),
  );

  const handleOpenEdit = () => {
    if (!group) return;
    setEditName(group.name);
    setEditDesc(group.description || '');
    setEditIcon(group.icon || null);
    setEditStrictPayments(group.strictPayments ?? false);

    const existingRule = group.defaultSplitConfig;
    const hasRule = Boolean(
      existingRule &&
        Array.isArray(existingRule.participants) &&
        existingRule.participants.length > 0,
    );
    setEditDefaultSplitEnabled(hasRule);
    setEditDefaultSplitMode(
      existingRule?.mode === 'PERCENTAGE' ? 'PERCENTAGE' : 'EQUAL',
    );

    const ruleByUser = new Map(
      (existingRule?.participants ?? []).map((p) => [p.userId, p]),
    );
    const memberCount = Math.max(1, group.members.length);
    const equalPct = +(100 / memberCount).toFixed(2);

    setEditDefaultSplitMembers(
      group.members.map((m, idx) => {
        const saved = ruleByUser.get(m.userId);
        const fallbackPct =
          idx === 0
            ? +(100 - equalPct * (memberCount - 1)).toFixed(2)
            : equalPct;
        const pct =
          saved && typeof saved.percentage === 'number'
            ? saved.percentage
            : fallbackPct;
        return {
          userId: m.userId,
          name: m.user.name,
          avatarUrl: m.user.avatarUrl ?? null,
          included: saved ? Boolean(saved.included) : true,
          percentageText: String(pct),
        };
      }),
    );

    setIsEditGroupOpen(true);
  };

  const distributeDefaultPercentagesEqually = (
    list: EditableDefaultSplitMember[],
  ) => {
    const includedIndices = list
      .map((m, idx) => (m.included ? idx : -1))
      .filter((idx) => idx >= 0);
    if (includedIndices.length === 0) return list;

    const base = Math.floor((100 / includedIndices.length) * 100) / 100;
    const remainder = +(100 - base * includedIndices.length).toFixed(2);
    return list.map((m, idx) => {
      if (!m.included) return { ...m, percentageText: '0' };
      const isFirstIncluded = idx === includedIndices[0];
      const val = isFirstIncluded ? +(base + remainder).toFixed(2) : base;
      return { ...m, percentageText: String(val) };
    });
  };

  const handlePickImage = async () => {
    try {
      const { status } =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        await showAlert({
          title: 'Permiso necesario',
          message:
            'Requerimos acceso a tus fotos para elegir una foto del grupo.',
        });
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.3,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets[0].base64) {
        setEditIcon(`data:image/jpeg;base64,${result.assets[0].base64}`);
      }
    } catch (e) {
      console.error('Error al seleccionar imagen:', e);
      await showAlert({
        title: 'Error',
        message: 'No se pudo cargar la imagen seleccionada.',
      });
    }
  };

  const handleSaveGroup = async () => {
    if (!editName.trim()) {
      await showAlert({
        title: 'Nombre requerido',
        message: 'El grupo debe tener un nombre.',
      });
      return;
    }

    const splitValidation = buildDefaultSplitPayload(
      editDefaultSplitEnabled,
      editDefaultSplitMode,
      editDefaultSplitMembers,
    );
    if (!splitValidation.valid) {
      await showAlert({
        title: 'División por defecto inválida',
        message:
          splitValidation.error || 'Revisá los porcentajes y participantes.',
      });
      return;
    }

    setSavingGroup(true);
    try {
      await apiClient.patch(`/groups/${groupId}`, {
        name: editName.trim(),
        description: editDesc.trim() || null,
        icon: editIcon || null,
        strictPayments: editStrictPayments,
        defaultSplitConfig: splitValidation.payload,
      });
      setIsEditGroupOpen(false);
      fetchData(true);
      toast('Grupo actualizado correctamente');
    } catch (e: any) {
      const msg = e.response?.data?.message || 'Error al actualizar grupo';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setSavingGroup(false);
    }
  };

  const handleInviteOrSuggest = async () => {
    if (!memberEmail || !memberEmail.includes('@')) {
      await showAlert({
        title: 'Email inválido',
        message: 'Ingresá un correo electrónico válido.',
      });
      return;
    }
    setInviting(true);
    try {
      if (isAdmin) {
        await apiClient.post(`/groups/${groupId}/members`, {
          email: memberEmail.trim(),
        });
        setMemberEmail('');
        setIsAddMemberOpen(false);
        fetchData();
        await showAlert({
          title: 'Invitación enviada',
          message:
            'El usuario formará parte del grupo cuando acepte la invitación.',
        });
      } else {
        await apiClient.post(`/groups/${groupId}/suggest-member`, {
          email: memberEmail.trim(),
        });
        setMemberEmail('');
        setIsAddMemberOpen(false);
        fetchData();
        await showAlert({
          title: 'Sugerencia enviada',
          message:
            'Le notificamos al administrador para que invite a esta persona.',
        });
      }
    } catch (e: any) {
      const msg =
        e.response?.data?.message || 'Error al procesar la solicitud';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setInviting(false);
    }
  };

  const handleRemoveMember = async (
    targetUserId: string,
    targetName: string,
  ) => {
    const confirmed = await showConfirm({
      title: 'Remover miembro',
      message: `¿Seguro que querés remover a ${targetName} del grupo?`,
      confirmText: 'Remover',
      destructive: true,
    });
    if (!confirmed) return;

    try {
      await apiClient.delete(`/groups/${groupId}/members/${targetUserId}`);
      toast(`${targetName} fue removido del grupo`);
      fetchData();
    } catch (e: any) {
      const msg =
        e.response?.data?.message ||
        'No se puede remover al miembro en este momento.';
      await showAlert({
        title: 'No se pudo remover',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    }
  };

  const handleLeaveGroup = async () => {
    const confirmed = await showConfirm({
      title: 'Abandonar grupo',
      message:
        '¿Estás seguro de que querés salir de este grupo? Recordá que si tenés gastos o deudas pendientes no podrás salir hasta saldarlas.',
      confirmText: 'Abandonar',
      destructive: true,
    });
    if (!confirmed) return;

    setLeavingGroup(true);
    try {
      await apiClient.post(`/groups/${groupId}/leave`);
      await showAlert({
        title: 'Grupo abandonado',
        message: 'Has salido del grupo correctamente.',
        confirmText: 'Aceptar',
      });
      navigation.goBack();
    } catch (e: any) {
      const msg =
        e.response?.data?.message ||
        'No podés abandonar el grupo en este momento. Verificá tu saldo pendiente.';
      await showAlert({
        title: 'No se pudo abandonar',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      setLeavingGroup(false);
    }
  };

  const getCreditorPaymentInfo = (
    creditorId: string,
    fallbackAlias?: string | null,
    fallbackBank?: string | null,
    fallbackMethods?: PaymentMethod[],
  ) => {
    const memberUser = group?.members.find((m) => m.userId === creditorId)
      ?.user;
    const methods =
      fallbackMethods && fallbackMethods.length > 0
        ? fallbackMethods
        : (memberUser?.paymentMethods ?? []);
    return {
      paymentAlias: fallbackAlias ?? memberUser?.paymentAlias ?? null,
      paymentBank: fallbackBank ?? memberUser?.paymentBank ?? null,
      paymentMethods: methods,
    };
  };

  const openSettleForSplit = (expense: Expense, split: SplitItem) => {
    const paymentInfo = getCreditorPaymentInfo(
      expense.paidBy.id,
      expense.paidBy.paymentAlias,
      expense.paidBy.paymentBank,
      expense.paidBy.paymentMethods,
    );
    closeExpenseSheet();
    navigation.navigate('SettleDebt', {
      groupId,
      groupName: group?.name,
      strictPayments: group?.strictPayments ?? false,
      creditor: {
        id: expense.paidBy.id,
        name: expense.paidBy.name,
        paymentAlias: paymentInfo.paymentAlias,
        paymentBank: paymentInfo.paymentBank,
        paymentMethods: paymentInfo.paymentMethods,
      },
      amountArs: Number(split.amountOwed),
      splits: [
        {
          expenseId: expense.id,
          splitId: split.id,
          description: expense.description,
          amountOwed: Number(split.amountOwed),
          currency: (expense.currency || 'ARS') as CurrencyCode,
          exchangeRate: expense.exchangeRate
            ? Number(expense.exchangeRate)
            : null,
          rateType: expense.rateType ?? null,
        },
      ],
    });
  };

  const openSettleForTransfer = (tx: DebtTransaction) => {
    const paymentInfo = getCreditorPaymentInfo(
      tx.to.id,
      tx.to.paymentAlias,
      tx.to.paymentBank,
      tx.to.paymentMethods,
    );
    const matchingSplits = expenses
      .filter((exp) => exp.paidBy.id === tx.to.id)
      .flatMap((exp) =>
        (exp.splits ?? [])
          .filter((s) => s.userId === user?.id && !s.isPaid)
          .map((s) => ({
            expenseId: exp.id,
            splitId: s.id,
            description: exp.description,
            amountOwed: Number(s.amountOwed),
            currency: (exp.currency || 'ARS') as CurrencyCode,
            exchangeRate: exp.exchangeRate ? Number(exp.exchangeRate) : null,
            rateType: exp.rateType ?? null,
          })),
      );

    navigation.navigate('SettleDebt', {
      groupId,
      groupName: group?.name,
      strictPayments: group?.strictPayments ?? false,
      creditor: {
        id: tx.to.id,
        name: tx.to.name,
        paymentAlias: paymentInfo.paymentAlias,
        paymentBank: paymentInfo.paymentBank,
        paymentMethods: paymentInfo.paymentMethods,
      },
      amountArs: tx.amount,
      splits: matchingSplits,
    });
  };

  const handleToggleSplit = async (
    splitId: string,
    paidCurrency?: CurrencyCode,
  ) => {
    if (!selectedExpense || expenseActionBusyRef.current) return;
    expenseActionBusyRef.current = true;
    setTogglingSplitId(splitId);
    try {
      const res = await apiClient.patch(
        `/groups/${groupId}/expenses/${selectedExpense.id}/splits/${splitId}/toggle-paid`,
        paidCurrency ? { paidCurrency } : {},
      );
      setSelectedExpense((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          splits: prev.splits?.map((s) =>
            s.id === splitId
              ? {
                  ...s,
                  isPaid: res.data.isPaid,
                  paidCurrency: res.data.paidCurrency ?? null,
                }
              : s,
          ),
        };
      });
      setConfirmingPayment(null);
      fetchData(false);
    } catch (e: any) {
      const msg =
        e.response?.data?.message ||
        'No se pudo actualizar el estado del pago';
      await showAlert({
        title: 'Error',
        message: Array.isArray(msg) ? msg[0] : msg,
      });
    } finally {
      expenseActionBusyRef.current = false;
      setTogglingSplitId(null);
    }
  };

  const handleOpenEditExpense = () => {
    if (!selectedExpense || isExpenseActionBusy) return;
    const target = selectedExpense;
    closeExpenseSheet();
    navigation.navigate('AddGroupExpense', { groupId, expense: target });
  };

  const loadInvites = async () => {
    if (!isAdmin) return;
    try {
      const res = await apiClient.get(`/groups/${groupId}/invitations`);
      setPendingInvites(res.data);
    } catch (e) {
      console.error('Error al cargar invitaciones:', e);
    }
  };

  const apiError = (e: any, fallback: string) => {
    const msg = e.response?.data?.message || fallback;
    return Array.isArray(msg) ? msg[0] : msg;
  };

  const handleToggleRole = async (
    targetId: string,
    name: string,
    isTargetAdmin: boolean,
  ) => {
    const confirmed = await showConfirm({
      title: isTargetAdmin ? 'Quitar administrador' : 'Hacer administrador',
      message: isTargetAdmin
        ? `¿Quitarle el rol de administrador a ${name}?`
        : `¿Dar rol de administrador a ${name}? Podrá gestionar el grupo.`,
      confirmText: 'Confirmar',
    });
    if (!confirmed) return;

    try {
      await apiClient.patch(`/groups/${groupId}/members/${targetId}/role`, {
        role: isTargetAdmin ? 'MEMBER' : 'ADMIN',
      });
      fetchData();
    } catch (e: any) {
      await showAlert({
        title: 'No se pudo cambiar el rol',
        message: apiError(e, 'Error al cambiar el rol'),
      });
    }
  };

  const handleCancelInvite = async (targetId: string, name: string) => {
    const confirmed = await showConfirm({
      title: 'Cancelar invitación',
      message: `¿Cancelar la invitación a ${name}?`,
      confirmText: 'Cancelar invitación',
      cancelText: 'No',
      destructive: true,
    });
    if (!confirmed) return;

    try {
      await apiClient.delete(`/groups/${groupId}/invitations/${targetId}`);
      setPendingInvites((prev) => prev.filter((i) => i.userId !== targetId));
    } catch (e: any) {
      await showAlert({
        title: 'Error',
        message: apiError(e, 'No se pudo cancelar la invitación'),
      });
    }
  };

  const handleDeleteExpense = async () => {
    if (!selectedExpense || expenseActionBusyRef.current) return;
    const expenseId = selectedExpense.id;
    const confirmed = await showConfirm({
      title: 'Eliminar gasto',
      message:
        '¿Seguro que querés eliminar este gasto? Se recalcularán los saldos.',
      confirmText: 'Eliminar',
      destructive: true,
    });
    if (!confirmed) return;

    expenseActionBusyRef.current = true;
    setDeletingExpense(true);
    try {
      await apiClient.delete(`/groups/${groupId}/expenses/${expenseId}`);
      closeExpenseSheet(true);
      fetchData(true);
    } catch (e: any) {
      await showAlert({
        title: 'Error',
        message: apiError(e, 'No se pudo eliminar el gasto'),
      });
    } finally {
      expenseActionBusyRef.current = false;
      setDeletingExpense(false);
    }
  };

  const handleDeleteGroup = async () => {
    const confirmed = await showConfirm({
      title: 'Eliminar grupo',
      message:
        'Se eliminará el grupo con todos sus gastos para todos los integrantes. Esta acción no se puede deshacer.',
      confirmText: 'Eliminar',
      destructive: true,
    });
    if (!confirmed) return;

    try {
      await apiClient.delete(`/groups/${groupId}`);
      setIsManageMembersOpen(false);
      navigation.goBack();
    } catch (e: any) {
      await showAlert({
        title: 'No se pudo eliminar',
        message: apiError(e, 'Error al eliminar el grupo'),
      });
    }
  };

  if (loading && !refreshing) {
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

  const tabActive = { backgroundColor: colors.brand };
  const tabInactive = { backgroundColor: 'transparent' };

  const cardSurface = {
    backgroundColor: colors.bgCard,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    shadowColor: '#000' as string,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: isDark ? 0.2 : 0.035,
    shadowRadius: 8,
    elevation: 1,
  };

  const myBalanceEntry = balance?.balances.find((b) => b.userId === user?.id);
  const myNet = myBalanceEntry?.net ?? 0;
  const isOwedToMe = myNet > 0.01;
  const iOwe = myNet < -0.01;

  const selectedExpSplits = selectedExpense?.splits ?? [];
  const selectedPaidCount = selectedExpSplits.filter((s) => s.isPaid).length;
  const selectedTotalSplits = selectedExpSplits.length;
  const selectedProgressPct =
    selectedTotalSplits > 0
      ? Math.round((selectedPaidCount / selectedTotalSplits) * 100)
      : 0;
  const selectedExpCurrency = (selectedExpense?.currency ||
    'ARS') as CurrencyCode;
  const selectedExpRate = Number(selectedExpense?.exchangeRate) || 0;
  const selectedIsForeign = selectedExpCurrency !== 'ARS' && selectedExpRate > 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 20,
          paddingTop: 52,
          paddingBottom: 16,
          gap: 10,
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

        <View
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
        >
          {group?.icon ? (
            <Image
              source={{ uri: group.icon }}
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.border,
              }}
              resizeMode="cover"
            />
          ) : (
            <View
              style={{
                width: 38,
                height: 38,
                borderRadius: 12,
                backgroundColor: colors.brandLight,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: `${colors.brand}30`,
              }}
            >
              <Users size={18} color={colors.brand} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontFamily: 'Outfit_700Bold',
                fontSize: 17,
                color: colors.textPrimary,
              }}
              numberOfLines={1}
            >
              {group?.name}
            </Text>
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 11,
                color: colors.textMuted,
              }}
            >
              {group?.members.length} integrantes {isAdmin && '· Admin'}
            </Text>
          </View>
        </View>

        {/* Botón Editar Grupo (Solo Admin) */}
        {isAdmin && (
          <TouchableOpacity
            testID="edit-group-button"
            onPress={handleOpenEdit}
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
            <Pencil size={17} color={colors.textSecondary} />
          </TouchableOpacity>
        )}

        {/* Botón Invitar (Admin) o Sugerir (Miembro) */}
        <TouchableOpacity
          testID="invite-member-button"
          onPress={() => setIsAddMemberOpen(true)}
          style={{
            width: 38,
            height: 38,
            borderRadius: 12,
            backgroundColor: colors.brandLight,
            borderWidth: 1,
            borderColor: `${colors.brand}30`,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {isAdmin ? (
            <UserPlus size={18} color={colors.brand} />
          ) : (
            <Send size={16} color={colors.brand} />
          )}
        </TouchableOpacity>

        {/* Botón Detalles del grupo */}
        <TouchableOpacity
          testID="group-details-button"
          onPress={() => {
            setIsManageMembersOpen(true);
            loadInvites();
          }}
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
          <Eye size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* Botón Agregar gasto (ancho completo) */}
      <View style={{ paddingHorizontal: 20, marginBottom: 14 }}>
        <TouchableOpacity
          testID="add-group-expense-button"
          onPress={() => navigation.navigate('AddGroupExpense', { groupId })}
          activeOpacity={0.85}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingVertical: 14,
            borderRadius: 14,
            backgroundColor: colors.brand,
            shadowColor: colors.brand,
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3,
            shadowRadius: 12,
            elevation: 4,
          }}
        >
          <Plus size={18} color="#fff" />
          <Text
            style={{
              fontFamily: 'Inter_600SemiBold',
              fontSize: 15,
              color: '#fff',
            }}
          >
            Agregar gasto
          </Text>
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={{ paddingHorizontal: 20, marginBottom: 16 }}>
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: colors.bgCard,
            padding: 5,
            borderRadius: 14,
            gap: 4,
            borderWidth: 1,
            borderColor: colors.borderSubtle,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: isDark ? 0.2 : 0.04,
            shadowRadius: 4,
            elevation: 1,
          }}
        >
          <TouchableOpacity
            testID="tab-expenses"
            onPress={() => setActiveTab('EXPENSES')}
            style={{
              flex: 1,
              paddingVertical: 9,
              borderRadius: 10,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              ...(activeTab === 'EXPENSES' ? tabActive : tabInactive),
            }}
          >
            <Receipt
              size={15}
              color={activeTab === 'EXPENSES' ? '#fff' : colors.textMuted}
            />
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 12,
                color: activeTab === 'EXPENSES' ? '#fff' : colors.textMuted,
              }}
            >
              Gastos ({expenses.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="tab-balance"
            onPress={() => setActiveTab('BALANCE')}
            style={{
              flex: 1,
              paddingVertical: 9,
              borderRadius: 10,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              ...(activeTab === 'BALANCE' ? tabActive : tabInactive),
            }}
          >
            <Scale
              size={15}
              color={activeTab === 'BALANCE' ? '#fff' : colors.textMuted}
            />
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 12,
                color: activeTab === 'BALANCE' ? '#fff' : colors.textMuted,
              }}
            >
              Saldos
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        testID="group-detail-scroll"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 110 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchData(false);
            }}
            tintColor={colors.brand}
          />
        }
      >
        {/* Indicador de actualización (nunca se muestra junto al pull-to-refresh nativo) */}
        {isUpdating && !refreshing && (
          <View
            testID="group-updating-banner"
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 14,
              padding: 14,
              marginBottom: 10,
              borderWidth: 1,
              borderColor: `${colors.brand}30`,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Spinner size="small" color={colors.brand} />
            <Text
              style={{
                fontFamily: 'Inter_500Medium',
                fontSize: 13,
                color: colors.textSecondary,
              }}
            >
              Actualizando gastos del grupo...
            </Text>
          </View>
        )}

        {activeTab === 'EXPENSES' ? (
          <View style={{ gap: 10 }}>
            {expenses.length === 0 ? (
              <View
                style={{
                  ...cardSurface,
                  borderRadius: 20,
                  padding: 32,
                  alignItems: 'center',
                }}
              >
                <Receipt size={32} color={colors.textMuted} />
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 15,
                    color: colors.textPrimary,
                    marginTop: 12,
                    marginBottom: 4,
                  }}
                >
                  Sin gastos aún
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 13,
                    color: colors.textMuted,
                    textAlign: 'center',
                  }}
                >
                  Tocá "Agregar gasto" para cargar el primer gasto del grupo.
                </Text>
              </View>
            ) : (
              expenses.map((exp) => {
                const isMe = exp.paidBy.id === user?.id;
                const isForeign = Boolean(
                  exp.currency && exp.currency !== 'ARS' && exp.originalAmount,
                );
                const rateMeta = isForeign
                  ? getRateMeta(exp.rateType, exp.currency)
                  : null;
                const splits = exp.splits ?? [];
                const totalSplits = splits.length;
                const paidCount = splits.filter((s) => s.isPaid).length;
                const progressPct =
                  totalSplits > 0
                    ? Math.round((paidCount / totalSplits) * 100)
                    : 0;
                const allPaid = totalSplits > 0 && paidCount === totalSplits;
                const catColor = exp.category
                  ? getCategoryColor(exp.category.icon, exp.category.name)
                  : colors.brand;

                return (
                  <TouchableOpacity
                    key={exp.id}
                    testID={`expense-card-${exp.id}`}
                    activeOpacity={0.75}
                    onPress={() => {
                      setConfirmingPayment(null);
                      setSelectedExpense(exp);
                    }}
                    style={{
                      ...cardSurface,
                      borderRadius: 16,
                      paddingVertical: 14,
                      paddingHorizontal: 15,
                      flexDirection: 'row',
                      gap: 12,
                    }}
                  >
                    {/* Slim category accent bar (Block 4 visual language) */}
                    <View
                      style={{
                        width: 4,
                        borderRadius: 99,
                        backgroundColor: catColor,
                        alignSelf: 'stretch',
                      }}
                    />

                    <View style={{ flex: 1 }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          marginBottom: 5,
                        }}
                      >
                        <View style={{ flex: 1, marginRight: 10 }}>
                          {isForeign && rateMeta && (
                            <View
                              style={{
                                alignSelf: 'flex-start',
                                backgroundColor: colors.brandLight,
                                paddingHorizontal: 7,
                                paddingVertical: 2,
                                borderRadius: 6,
                                marginBottom: 4,
                                borderWidth: 1,
                                borderColor: `${colors.brand}25`,
                              }}
                            >
                              <Text
                                style={{
                                  fontFamily: 'Inter_600SemiBold',
                                  fontSize: 10,
                                  color: colors.brand,
                                }}
                              >
                                {rateMeta.badge} ·{' '}
                                {formatForeignAmount(
                                  exp.originalAmount,
                                  exp.currency,
                                )}
                              </Text>
                            </View>
                          )}
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 15,
                              color: colors.textPrimary,
                            }}
                            numberOfLines={1}
                          >
                            {exp.description}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text
                            style={{
                              fontFamily: 'Outfit_700Bold',
                              fontVariant: ['tabular-nums'],
                              fontSize: 16,
                              color: colors.brand,
                            }}
                          >
                            {formatCurrency(exp.amount)}
                          </Text>
                          {isForeign && exp.exchangeRate ? (
                            <Text
                              style={{
                                fontFamily: 'Inter_400Regular',
                                fontSize: 11,
                                color: colors.textMuted,
                                marginTop: 1,
                              }}
                            >
                              TC $
                              {Math.round(
                                Number(exp.exchangeRate),
                              ).toLocaleString('es-AR')}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginBottom: totalSplits > 0 ? 10 : 0,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                            flex: 1,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: 'Inter_400Regular',
                              fontSize: 12,
                              color: colors.textMuted,
                            }}
                            numberOfLines={1}
                          >
                            {isMe ? (
                              <Text
                                style={{
                                  fontFamily: 'Inter_600SemiBold',
                                  color: colors.brand,
                                }}
                              >
                                Pagaste vos
                              </Text>
                            ) : (
                              <>
                                Pagó{' '}
                                <Text
                                  style={{
                                    fontFamily: 'Inter_600SemiBold',
                                    color: colors.textSecondary,
                                  }}
                                >
                                  {exp.paidBy.name}
                                </Text>
                              </>
                            )}
                            {' · '}
                            {new Date(exp.date).toLocaleDateString('es-AR', {
                              day: '2-digit',
                              month: 'short',
                            })}
                          </Text>
                          {exp.items && exp.items.length > 0 && (
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 3,
                                backgroundColor: colors.bgSubtle,
                                paddingHorizontal: 6,
                                paddingVertical: 2,
                                borderRadius: 6,
                              }}
                            >
                              <List size={10} color={colors.textSecondary} />
                              <Text
                                style={{
                                  fontFamily: 'Inter_600SemiBold',
                                  fontSize: 10,
                                  color: colors.textSecondary,
                                }}
                              >
                                {exp.items.length}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>

                      {/* Payment progress indicator */}
                      {totalSplits > 0 && (
                        <View
                          testID={`expense-progress-${exp.id}`}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 10,
                          }}
                        >
                          <View
                            style={{
                              flex: 1,
                              height: 5,
                              borderRadius: 99,
                              backgroundColor: isDark ? '#334155' : '#E2E8F0',
                              overflow: 'hidden',
                            }}
                          >
                            <View
                              style={{
                                width: `${progressPct}%`,
                                height: '100%',
                                borderRadius: 99,
                                backgroundColor: allPaid
                                  ? colors.income
                                  : colors.brand,
                              }}
                            />
                          </View>
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            {allPaid && (
                              <Check size={11} color={colors.income} />
                            )}
                            <Text
                              style={{
                                fontFamily: 'Inter_600SemiBold',
                                fontVariant: ['tabular-nums'],
                                fontSize: 11,
                                color: allPaid
                                  ? colors.income
                                  : colors.textSecondary,
                              }}
                            >
                              {paidCount}/{totalSplits} pagados
                            </Text>
                          </View>
                        </View>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            {/* Personal balance summary card */}
            <View
              testID="personal-balance-summary-card"
              style={{
                backgroundColor: colors.bgCard,
                borderRadius: 20,
                padding: 18,
                borderWidth: 1,
                borderColor: iOwe
                  ? `${colors.expense}35`
                  : isOwedToMe
                    ? `${colors.income}35`
                    : colors.borderSubtle,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 3 },
                shadowOpacity: isDark ? 0.2 : 0.04,
                shadowRadius: 12,
                elevation: 2,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                  letterSpacing: 0.6,
                  marginBottom: 6,
                }}
              >
                Tu resumen en este grupo
              </Text>
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontVariant: ['tabular-nums'],
                  fontSize: 24,
                  color: iOwe
                    ? colors.expense
                    : isOwedToMe
                      ? colors.income
                      : colors.income,
                  marginBottom: 4,
                }}
              >
                {iOwe
                  ? `Debés ${formatCurrency(Math.abs(myNet))}`
                  : isOwedToMe
                    ? `Te deben ${formatCurrency(myNet)}`
                    : 'Estás al día'}
              </Text>
              <Text
                style={{
                  fontFamily: 'Inter_400Regular',
                  fontSize: 13,
                  color: colors.textSecondary,
                }}
              >
                {iOwe
                  ? 'Tenés un saldo pendiente por transferir en este grupo.'
                  : isOwedToMe
                    ? 'Tenés saldo a tu favor pendiente de cobro.'
                    : 'No tenés deudas ni cobros pendientes en este grupo.'}
              </Text>
            </View>

            {/* Settled status or Suggested transfers */}
            {balance?.isSettled ? (
              <View
                style={{
                  backgroundColor: isDark
                    ? 'rgba(52, 211, 153, 0.12)'
                    : '#ECFDF5',
                  borderRadius: 18,
                  padding: 22,
                  alignItems: 'center',
                  borderWidth: 1,
                  borderColor: isDark
                    ? 'rgba(52, 211, 153, 0.3)'
                    : '#A7F3D0',
                }}
              >
                <CheckCircle2 size={34} color={colors.income} />
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 16,
                    color: colors.income,
                    marginTop: 8,
                    marginBottom: 4,
                  }}
                >
                  Grupo completamente saldado
                </Text>
                <Text
                  style={{
                    fontFamily: 'Inter_400Regular',
                    fontSize: 13,
                    color: isDark ? colors.textSecondary : '#065F46',
                    textAlign: 'center',
                  }}
                >
                  Nadie le debe nada a nadie en este momento.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <View>
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 11,
                      color: colors.textMuted,
                      textTransform: 'uppercase',
                      letterSpacing: 0.8,
                      marginBottom: 4,
                    }}
                  >
                    Transferencias sugeridas
                  </Text>
                  <Text
                    testID="suggested-transfers-explanation"
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 12,
                      color: colors.textMuted,
                      lineHeight: 17,
                    }}
                  >
                    Estas transferencias simplifican las deudas del grupo para
                    saldar todo en la menor cantidad de pagos.
                  </Text>
                </View>

                {balance?.transactions.map((tx, idx) => {
                  const isMyDebt = tx.from.id === user?.id;
                  const RowWrapper: any = isMyDebt ? TouchableOpacity : View;
                  return (
                    <RowWrapper
                      key={idx}
                      activeOpacity={0.75}
                      onPress={
                        isMyDebt ? () => openSettleForTransfer(tx) : undefined
                      }
                      style={{
                        ...cardSurface,
                        borderRadius: 16,
                        padding: 15,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            marginBottom: 4,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 14,
                              color: colors.expense,
                            }}
                          >
                            {tx.from.name}
                          </Text>
                          <ArrowRight size={14} color={colors.textMuted} />
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 14,
                              color: colors.income,
                            }}
                          >
                            {tx.to.name}
                          </Text>
                        </View>
                        <Text
                          style={{
                            fontFamily: 'Inter_400Regular',
                            fontSize: 12,
                            color: colors.textMuted,
                          }}
                        >
                          {isMyDebt
                            ? 'Tocá para ver Alias y pagar'
                            : 'Le debe transferir'}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <Text
                          style={{
                            fontFamily: 'Outfit_700Bold',
                            fontVariant: ['tabular-nums'],
                            fontSize: 18,
                            color: colors.textPrimary,
                          }}
                        >
                          {formatCurrency(tx.amount)}
                        </Text>
                        {isMyDebt && (
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              backgroundColor: colors.brandLight,
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 8,
                            }}
                          >
                            <Wallet size={11} color={colors.brand} />
                            <Text
                              style={{
                                fontFamily: 'Inter_600SemiBold',
                                fontSize: 11,
                                color: colors.brand,
                              }}
                            >
                              Saldar
                            </Text>
                          </View>
                        )}
                      </View>
                    </RowWrapper>
                  );
                })}
              </View>
            )}

            {/* Individual balances */}
            <View
              style={{
                ...cardSurface,
                borderRadius: 18,
                padding: 16,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 10,
                }}
              >
                <Users size={15} color={colors.brand} />
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    fontSize: 11,
                    color: colors.textMuted,
                    textTransform: 'uppercase',
                    letterSpacing: 0.8,
                  }}
                >
                  Saldos individuales
                </Text>
              </View>
              {balance?.balances.map((b, i) => {
                const isPositive = b.net > 0;
                const isZero = Math.abs(b.net) <= 0.01;
                return (
                  <View
                    key={b.userId}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingVertical: 11,
                      borderBottomWidth:
                        i < balance.balances.length - 1 ? 1 : 0,
                      borderBottomColor: colors.borderSubtle,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        flex: 1,
                        marginRight: 8,
                      }}
                    >
                      <UserAvatar
                        name={b.name}
                        avatarUrl={
                          b.avatarUrl ??
                          group?.members.find((m) => m.userId === b.userId)
                            ?.user.avatarUrl
                        }
                        size={28}
                        backgroundColor={AVATAR_COLORS[i % AVATAR_COLORS.length]}
                        fontSize={11}
                        fontFamily="Inter_700Bold"
                      />
                      <Text
                        style={{
                          fontFamily: 'Inter_500Medium',
                          fontSize: 14,
                          color: colors.textPrimary,
                          flexShrink: 1,
                        }}
                        numberOfLines={1}
                      >
                        {b.name}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontFamily: 'Inter_700Bold',
                        fontVariant: ['tabular-nums'],
                        fontSize: 13,
                        color: isZero
                          ? colors.textMuted
                          : isPositive
                            ? colors.income
                            : colors.expense,
                      }}
                    >
                      {isZero
                        ? 'Saldado'
                        : isPositive
                          ? `Le deben +${formatCurrency(b.net)}`
                          : `Debe -${formatCurrency(Math.abs(b.net))}`}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Modal Invitar / Sugerir Miembro */}
      <Modal
        visible={isAddMemberOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsAddMemberOpen(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: 'rgba(0,0,0,0.5)' },
            ]}
            onPress={() => setIsAddMemberOpen(false)}
          />
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderRadius: 24,
              padding: 24,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 10 },
              shadowOpacity: 0.15,
              shadowRadius: 20,
              elevation: 10,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 6,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 18,
                  color: colors.textPrimary,
                }}
              >
                {isAdmin ? 'Invitar al grupo' : 'Sugerir miembro'}
              </Text>
              <TouchableOpacity
                onPress={() => setIsAddMemberOpen(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <Text
              style={{
                fontFamily: 'Inter_400Regular',
                fontSize: 13,
                color: colors.textMuted,
                marginBottom: 18,
              }}
            >
              {isAdmin
                ? 'Ingresá el correo de la persona para invitarla directamente.'
                : 'Ingresá el correo y le avisaremos al administrador del grupo para que lo sume.'}
            </Text>
            <Text
              style={{
                fontFamily: 'Inter_600SemiBold',
                fontSize: 11,
                color: colors.textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
                marginBottom: 8,
              }}
            >
              Correo electrónico
            </Text>
            <TextInput
              testID="invite-member-email-input"
              value={memberEmail}
              onChangeText={setMemberEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              style={{
                borderWidth: 1.5,
                borderColor: colors.border,
                borderRadius: 14,
                paddingHorizontal: 16,
                paddingVertical: 13,
                fontSize: 15,
                fontFamily: 'Inter_400Regular',
                color: colors.textPrimary,
                backgroundColor: colors.bgInput,
                marginBottom: 20,
              }}
            />
            <TouchableOpacity
              onPress={handleInviteOrSuggest}
              disabled={inviting}
              style={{
                width: '100%',
                paddingVertical: 14,
                backgroundColor: colors.brand,
                borderRadius: 14,
                alignItems: 'center',
              }}
            >
              {inviting ? (
                <Spinner size={18} color="#fff" />
              ) : (
                <Text
                  style={{
                    fontFamily: 'Inter_600SemiBold',
                    color: '#fff',
                    fontSize: 15,
                  }}
                >
                  {isAdmin ? 'Invitar integrante' : 'Enviar sugerencia'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Bottom Sheet Editar Grupo (Solo Admin) */}
      <Modal
        visible={isEditGroupOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!savingGroup) setIsEditGroupOpen(false);
        }}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, justifyContent: 'flex-end' }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            disabled={savingGroup}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: 'rgba(0,0,0,0.5)' },
            ]}
            onPress={() => setIsEditGroupOpen(false)}
          />
          <View
            testID="edit-group-sheet"
            style={{
              backgroundColor: colors.bgCard,
              borderTopLeftRadius: 26,
              borderTopRightRadius: 26,
              maxHeight: '90%',
              paddingTop: 10,
              paddingBottom: Platform.OS === 'ios' ? 30 : 18,
              borderTopWidth: 1,
              borderColor: colors.borderSubtle,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: -4 },
              shadowOpacity: 0.15,
              shadowRadius: 18,
              elevation: 12,
            }}
          >
            {/* Grabber */}
            <View
              style={{
                width: 38,
                height: 4,
                borderRadius: 99,
                backgroundColor: colors.border,
                alignSelf: 'center',
                marginBottom: 12,
              }}
            />

            {/* Sticky Header */}
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingHorizontal: 20,
                paddingBottom: 14,
                borderBottomWidth: 1,
                borderBottomColor: colors.borderSubtle,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Outfit_700Bold',
                  fontSize: 19,
                  color: colors.textPrimary,
                }}
              >
                Editar grupo
              </Text>
              <TouchableOpacity
                onPress={() => setIsEditGroupOpen(false)}
                disabled={savingGroup}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  backgroundColor: colors.bgInput,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: savingGroup ? 0.5 : 1,
                }}
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                paddingHorizontal: 20,
                paddingTop: 18,
                paddingBottom: 12,
              }}
            >
              {/* Selector de foto */}
              <View style={{ alignItems: 'center', marginBottom: 18 }}>
                <TouchableOpacity
                  onPress={handlePickImage}
                  style={{
                    width: 84,
                    height: 84,
                    borderRadius: 42,
                    backgroundColor: colors.bgInput,
                    borderWidth: 2,
                    borderColor: colors.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    marginBottom: 8,
                  }}
                >
                  {editIcon ? (
                    <Image
                      source={{ uri: editIcon }}
                      style={{ width: '100%', height: '100%' }}
                      resizeMode="cover"
                    />
                  ) : (
                    <View
                      style={{ alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Camera size={26} color={colors.textMuted} />
                    </View>
                  )}
                </TouchableOpacity>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <TouchableOpacity
                    onPress={handlePickImage}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <ImagePlus size={14} color={colors.brand} />
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 12,
                        color: colors.brand,
                      }}
                    >
                      {editIcon ? 'Cambiar foto' : 'Subir foto del celular'}
                    </Text>
                  </TouchableOpacity>
                  {editIcon && (
                    <TouchableOpacity onPress={() => setEditIcon(null)}>
                      <Text
                        style={{
                          fontFamily: 'Inter_500Medium',
                          fontSize: 12,
                          color: colors.expense,
                        }}
                      >
                        Quitar foto
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* Nombre */}
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                  marginBottom: 6,
                }}
              >
                Nombre del grupo
              </Text>
              <TextInput
                testID="edit-group-name-input"
                value={editName}
                onChangeText={setEditName}
                style={{
                  borderWidth: 1.5,
                  borderColor: colors.border,
                  borderRadius: 14,
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  fontSize: 15,
                  fontFamily: 'Inter_400Regular',
                  color: colors.textPrimary,
                  backgroundColor: colors.bgInput,
                  marginBottom: 14,
                }}
              />

              {/* Descripción */}
              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 11,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                  marginBottom: 6,
                }}
              >
                Descripción (Opcional)
              </Text>
              <TextInput
                testID="edit-group-desc-input"
                value={editDesc}
                onChangeText={setEditDesc}
                multiline
                numberOfLines={3}
                style={{
                  borderWidth: 1.5,
                  borderColor: colors.border,
                  borderRadius: 14,
                  paddingHorizontal: 16,
                  paddingVertical: 12,
                  fontSize: 14,
                  fontFamily: 'Inter_400Regular',
                  color: colors.textPrimary,
                  backgroundColor: colors.bgInput,
                  marginBottom: 18,
                  height: 70,
                  textAlignVertical: 'top',
                }}
              />

              {/* Modo estricto */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: colors.bgInput,
                  borderRadius: 14,
                  padding: 14,
                  marginBottom: 20,
                  borderWidth: 1,
                  borderColor: colors.borderSubtle,
                }}
              >
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 13,
                      color: colors.textPrimary,
                      marginBottom: 2,
                    }}
                  >
                    Solo quien pagó confirma cobros
                  </Text>
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 11,
                      color: colors.textMuted,
                    }}
                  >
                    Los participantes no podrán marcarse como pagados por su
                    cuenta.
                  </Text>
                </View>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setEditStrictPayments((prev) => !prev)}
                  style={{
                    width: 44,
                    height: 24,
                    borderRadius: 12,
                    backgroundColor: editStrictPayments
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
                      backgroundColor: '#fff',
                      position: 'absolute',
                      left: editStrictPayments ? 23 : 3,
                    }}
                  />
                </TouchableOpacity>
              </View>

              {/* División por defecto configurable */}
              <DefaultSplitEditor
                enabled={editDefaultSplitEnabled}
                mode={editDefaultSplitMode}
                members={editDefaultSplitMembers}
                onToggleEnabled={setEditDefaultSplitEnabled}
                onChangeMode={(nextMode) => {
                  setEditDefaultSplitMode(nextMode);
                  if (nextMode === 'PERCENTAGE') {
                    setEditDefaultSplitMembers((prev) =>
                      distributeDefaultPercentagesEqually(prev),
                    );
                  }
                }}
                onToggleMember={(uid) => {
                  setEditDefaultSplitMembers((prev) => {
                    const toggled = prev.map((m) =>
                      m.userId === uid ? { ...m, included: !m.included } : m,
                    );
                    return editDefaultSplitMode === 'PERCENTAGE'
                      ? distributeDefaultPercentagesEqually(toggled)
                      : toggled;
                  });
                }}
                onChangePercentage={(uid, val) => {
                  setEditDefaultSplitMembers((prev) =>
                    prev.map((m) =>
                      m.userId === uid ? { ...m, percentageText: val } : m,
                    ),
                  );
                }}
                onDistributeEqually={() => {
                  setEditDefaultSplitMembers((prev) =>
                    distributeDefaultPercentagesEqually(prev),
                  );
                }}
              />
            </ScrollView>

            {/* Sticky Footer Save */}
            <View
              style={{
                paddingHorizontal: 20,
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: colors.borderSubtle,
              }}
            >
              <TouchableOpacity
                onPress={handleSaveGroup}
                disabled={savingGroup}
                activeOpacity={0.85}
                style={{
                  width: '100%',
                  paddingVertical: 15,
                  backgroundColor: colors.brand,
                  borderRadius: 14,
                  alignItems: 'center',
                }}
              >
                {savingGroup ? (
                  <Spinner size={18} color="#fff" />
                ) : (
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      color: '#fff',
                      fontSize: 15,
                    }}
                  >
                    Guardar cambios
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Bottom Sheet Detalle de Gasto (scrolleable sin Pressable bloqueando gestos en iOS) */}
      <Modal
        visible={!!selectedExpense}
        transparent
        animationType="slide"
        onRequestClose={() => closeExpenseSheet()}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          {/* Sibling backdrop: nunca envuelve al sheet ni al ScrollView */}
          <Pressable
            testID="expense-detail-backdrop"
            disabled={isExpenseActionBusy}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: 'rgba(0,0,0,0.5)' },
            ]}
            onPress={() => closeExpenseSheet()}
          />
          <View
            testID="expense-detail-sheet"
            style={{
              backgroundColor: colors.bgCard,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              maxHeight: '88%',
              paddingTop: 10,
              paddingBottom: Platform.OS === 'ios' ? 30 : 18,
              borderTopWidth: 1,
              borderColor: colors.borderSubtle,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: -4 },
              shadowOpacity: 0.15,
              shadowRadius: 18,
              elevation: 12,
            }}
          >
            {/* Grabber */}
            <View
              style={{
                width: 38,
                height: 4,
                borderRadius: 99,
                backgroundColor: colors.border,
                alignSelf: 'center',
                marginBottom: 12,
              }}
            />

            {selectedExpense && (
              <>
                {/* Sticky Sheet Header */}
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    paddingHorizontal: 20,
                    paddingBottom: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.borderSubtle,
                  }}
                >
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 12,
                        color: colors.brand,
                        marginBottom: 3,
                      }}
                    >
                      Gasto cargado por{' '}
                      {selectedExpense.paidBy.id === user?.id
                        ? 'vos'
                        : selectedExpense.paidBy.name}
                    </Text>
                    <Text
                      style={{
                        fontFamily: 'Outfit_700Bold',
                        fontSize: 19,
                        color: colors.textPrimary,
                      }}
                    >
                      {selectedExpense.description}
                    </Text>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 8,
                        marginTop: 4,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: 'Inter_400Regular',
                          fontSize: 12,
                          color: colors.textMuted,
                        }}
                      >
                        {new Date(selectedExpense.date).toLocaleDateString(
                          'es-AR',
                          {
                            day: '2-digit',
                            month: 'long',
                            year: 'numeric',
                          },
                        )}
                      </Text>
                      {selectedExpense.category && (
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                            backgroundColor: `${getCategoryColor(selectedExpense.category.icon, selectedExpense.category.name)}18`,
                            paddingHorizontal: 8,
                            paddingVertical: 2,
                            borderRadius: 6,
                          }}
                        >
                          <View
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: 3,
                              backgroundColor: getCategoryColor(
                                selectedExpense.category.icon,
                                selectedExpense.category.name,
                              ),
                            }}
                          />
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 11,
                              color: getCategoryColor(
                                selectedExpense.category.icon,
                                selectedExpense.category.name,
                              ),
                            }}
                          >
                            {selectedExpense.category.name}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                  <TouchableOpacity
                    testID="expense-detail-close-button"
                    onPress={() => closeExpenseSheet()}
                    disabled={isExpenseActionBusy}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 10,
                      backgroundColor: colors.bgInput,
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: isExpenseActionBusy ? 0.45 : 1,
                    }}
                  >
                    <X size={18} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                {/* Scrollable Body (or Focused Foreign Currency Confirmation Selector) */}
                {confirmingPayment && selectedIsForeign ? (
                  <View
                    testID="confirm-payment-currency-panel"
                    style={{ paddingHorizontal: 20, paddingTop: 18, gap: 14 }}
                  >
                    <View>
                      <Text
                        style={{
                          fontFamily: 'Outfit_700Bold',
                          fontSize: 17,
                          color: colors.textPrimary,
                          marginBottom: 4,
                        }}
                      >
                        Confirmar cobro de {confirmingPayment.split.user.name}
                      </Text>
                      <Text
                        style={{
                          fontFamily: 'Inter_400Regular',
                          fontSize: 13,
                          color: colors.textMuted,
                        }}
                      >
                        Elegí en qué moneda recibiste el pago para registrarlo
                        correctamente.
                      </Text>
                    </View>

                    <View style={{ gap: 10 }}>
                      {(
                        [
                          {
                            code: 'ARS' as CurrencyCode,
                            title: 'Pesos argentinos (ARS)',
                            amountLabel: formatCurrency(
                              confirmingPayment.split.amountOwed,
                            ),
                          },
                          {
                            code: selectedExpCurrency,
                            title: `${getRateMeta(selectedExpense.rateType, selectedExpCurrency).badge} (${selectedExpCurrency})`,
                            amountLabel: formatForeignAmount(
                              Number(confirmingPayment.split.amountOwed) /
                                selectedExpRate,
                              selectedExpCurrency,
                            ),
                          },
                        ] as const
                      ).map((opt) => {
                        const selected =
                          confirmingPayment.currency === opt.code;
                        return (
                          <TouchableOpacity
                            key={opt.code}
                            testID={`confirm-currency-option-${opt.code}`}
                            disabled={isExpenseActionBusy}
                            onPress={() =>
                              setConfirmingPayment((prev) =>
                                prev ? { ...prev, currency: opt.code } : null,
                              )
                            }
                            activeOpacity={0.8}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: 14,
                              borderRadius: 14,
                              borderWidth: 1.5,
                              borderColor: selected
                                ? colors.brand
                                : colors.border,
                              backgroundColor: selected
                                ? colors.brandLight
                                : colors.bgInput,
                              opacity: isExpenseActionBusy ? 0.6 : 1,
                            }}
                          >
                            <View>
                              <Text
                                style={{
                                  fontFamily: 'Inter_600SemiBold',
                                  fontSize: 14,
                                  color: selected
                                    ? colors.brand
                                    : colors.textPrimary,
                                }}
                              >
                                {opt.title}
                              </Text>
                            </View>
                            <Text
                              style={{
                                fontFamily: 'Outfit_700Bold',
                                fontVariant: ['tabular-nums'],
                                fontSize: 16,
                                color: selected
                                  ? colors.brand
                                  : colors.textPrimary,
                              }}
                            >
                              {opt.amountLabel}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <View
                      style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}
                    >
                      <TouchableOpacity
                        onPress={() => setConfirmingPayment(null)}
                        disabled={isExpenseActionBusy}
                        style={{
                          flex: 1,
                          paddingVertical: 13,
                          borderRadius: 13,
                          backgroundColor: colors.bgInput,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: 'center',
                          opacity: isExpenseActionBusy ? 0.5 : 1,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: 'Inter_600SemiBold',
                            fontSize: 14,
                            color: colors.textSecondary,
                          }}
                        >
                          Volver
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        testID="confirm-payment-submit-button"
                        onPress={() =>
                          handleToggleSplit(
                            confirmingPayment.split.id,
                            confirmingPayment.currency,
                          )
                        }
                        disabled={isExpenseActionBusy}
                        style={{
                          flex: 1.4,
                          paddingVertical: 13,
                          borderRadius: 13,
                          backgroundColor: colors.brand,
                          alignItems: 'center',
                          justifyContent: 'center',
                          opacity: isExpenseActionBusy ? 0.8 : 1,
                        }}
                      >
                        {togglingSplitId === confirmingPayment.split.id ? (
                          <Spinner size={18} color="#fff" />
                        ) : (
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 14,
                              color: '#fff',
                            }}
                          >
                            Confirmar cobro
                          </Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <>
                    <ScrollView
                      testID="expense-detail-scrollview"
                      style={{ flexShrink: 1 }}
                      contentContainerStyle={{
                        paddingHorizontal: 20,
                        paddingTop: 14,
                        paddingBottom: 16,
                      }}
                      showsVerticalScrollIndicator
                      bounces
                    >
                      {/* Tarjeta de resumen */}
                      <View
                        style={{
                          backgroundColor: colors.bgInput,
                          borderRadius: 16,
                          padding: 14,
                          marginBottom: 14,
                          borderWidth: 1,
                          borderColor: colors.borderSubtle,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <View>
                            <Text
                              style={{
                                fontFamily: 'Inter_400Regular',
                                fontSize: 12,
                                color: colors.textMuted,
                              }}
                            >
                              Monto total (ARS)
                            </Text>
                            <Text
                              style={{
                                fontFamily: 'Outfit_700Bold',
                                fontVariant: ['tabular-nums'],
                                fontSize: 21,
                                color: colors.brand,
                              }}
                            >
                              {formatCurrency(selectedExpense.amount)}
                            </Text>
                          </View>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text
                              style={{
                                fontFamily: 'Inter_400Regular',
                                fontSize: 12,
                                color: colors.textMuted,
                              }}
                            >
                              Pagado por
                            </Text>
                            <Text
                              style={{
                                fontFamily: 'Inter_600SemiBold',
                                fontSize: 14,
                                color: colors.textPrimary,
                              }}
                            >
                              {selectedExpense.paidBy.id === user?.id
                                ? 'Vos'
                                : selectedExpense.paidBy.name}
                            </Text>
                          </View>
                        </View>

                        {selectedExpense.currency &&
                        selectedExpense.currency !== 'ARS' &&
                        selectedExpense.originalAmount ? (
                          <View
                            style={{
                              marginTop: 10,
                              paddingTop: 10,
                              borderTopWidth: 1,
                              borderTopColor: colors.borderSubtle,
                              flexDirection: 'row',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                            }}
                          >
                            <Text
                              style={{
                                fontFamily: 'Inter_600SemiBold',
                                fontSize: 12,
                                color: colors.brand,
                              }}
                            >
                              {
                                getRateMeta(
                                  selectedExpense.rateType,
                                  selectedExpense.currency,
                                ).badge
                              }
                              :{' '}
                              {formatForeignAmount(
                                selectedExpense.originalAmount,
                                selectedExpense.currency,
                              )}
                            </Text>
                            {selectedExpense.exchangeRate ? (
                              <Text
                                style={{
                                  fontFamily: 'Inter_500Medium',
                                  fontSize: 12,
                                  color: colors.textMuted,
                                }}
                              >
                                Cotización: $
                                {Number(
                                  selectedExpense.exchangeRate,
                                ).toLocaleString('es-AR', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </Text>
                            ) : null}
                          </View>
                        ) : null}

                        {selectedTotalSplits > 0 && (
                          <View
                            style={{
                              marginTop: 10,
                              paddingTop: 10,
                              borderTopWidth: 1,
                              borderTopColor: colors.borderSubtle,
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 10,
                            }}
                          >
                            <View
                              style={{
                                flex: 1,
                                height: 6,
                                borderRadius: 99,
                                backgroundColor: isDark
                                  ? '#334155'
                                  : '#E2E8F0',
                                overflow: 'hidden',
                              }}
                            >
                              <View
                                style={{
                                  width: `${selectedProgressPct}%`,
                                  height: '100%',
                                  borderRadius: 99,
                                  backgroundColor:
                                    selectedPaidCount === selectedTotalSplits
                                      ? colors.income
                                      : colors.brand,
                                }}
                              />
                            </View>
                            <Text
                              style={{
                                fontFamily: 'Inter_600SemiBold',
                                fontVariant: ['tabular-nums'],
                                fontSize: 11,
                                color:
                                  selectedPaidCount === selectedTotalSplits
                                    ? colors.income
                                    : colors.textSecondary,
                              }}
                            >
                              {selectedPaidCount}/{selectedTotalSplits} pagados
                            </Text>
                          </View>
                        )}
                      </View>

                      {/* Desglose de ítems */}
                      {selectedExpense.items &&
                        selectedExpense.items.length > 0 && (
                          <View
                            style={{
                              backgroundColor: colors.bgInput,
                              borderRadius: 14,
                              padding: 12,
                              marginBottom: 14,
                              gap: 6,
                              borderWidth: 1,
                              borderColor: colors.borderSubtle,
                            }}
                          >
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 6,
                                marginBottom: 2,
                              }}
                            >
                              <List size={13} color={colors.brand} />
                              <Text
                                style={{
                                  fontFamily: 'Inter_600SemiBold',
                                  fontSize: 12,
                                  color: colors.textSecondary,
                                }}
                              >
                                Desglose de ítems (
                                {selectedExpense.items.length})
                              </Text>
                            </View>
                            {selectedExpense.items.map((it) => (
                              <View
                                key={it.id}
                                style={{
                                  flexDirection: 'row',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 8,
                                }}
                              >
                                <Text
                                  style={{
                                    fontFamily: 'Inter_400Regular',
                                    fontSize: 12,
                                    color: colors.textPrimary,
                                    flex: 1,
                                  }}
                                  numberOfLines={1}
                                >
                                  {Number(it.quantity) !== 1
                                    ? `${Number(it.quantity)}x `
                                    : ''}
                                  {it.name}
                                </Text>
                                <Text
                                  style={{
                                    fontFamily: 'Inter_600SemiBold',
                                    fontVariant: ['tabular-nums'],
                                    fontSize: 12,
                                    color: colors.textSecondary,
                                  }}
                                >
                                  {selectedExpense.currency &&
                                  selectedExpense.currency !== 'ARS'
                                    ? formatForeignAmount(
                                        it.total,
                                        selectedExpense.currency,
                                      )
                                    : formatCurrency(it.total)}
                                </Text>
                              </View>
                            ))}
                          </View>
                        )}

                      <Text
                        style={{
                          fontFamily: 'Inter_600SemiBold',
                          fontSize: 12,
                          color: colors.textMuted,
                          textTransform: 'uppercase',
                          letterSpacing: 0.5,
                          marginBottom: 10,
                        }}
                      >
                        División entre participantes ({selectedTotalSplits})
                      </Text>

                      {/* Lista de splits */}
                      <View style={{ gap: 8 }}>
                        {selectedExpSplits.map((split) => {
                          const isSplitMe = split.userId === user?.id;
                          const isSplitPayer =
                            split.userId === selectedExpense.paidBy.id;
                          const isStrict = group?.strictPayments ?? false;
                          const isPayerOfExpense =
                            selectedExpense.paidBy.id === user?.id;
                          const canUndoPaid =
                            !isSplitPayer &&
                            split.isPaid &&
                            (isStrict
                              ? isPayerOfExpense
                              : isSplitMe || isPayerOfExpense);

                          const foreignShare = selectedIsForeign
                            ? Number(split.amountOwed) / selectedExpRate
                            : 0;

                          const paidBadgeLabel = split.isPaid
                            ? isSplitPayer
                              ? 'Pagó el gasto'
                              : split.paidCurrency && selectedIsForeign
                                ? `Pagado en ${split.paidCurrency}`
                                : 'Pagado'
                            : 'Pendiente';

                          return (
                            <View
                              key={split.id}
                              testID={`split-row-${split.id}`}
                              style={{
                                backgroundColor: colors.bgCard,
                                borderWidth: 1,
                                borderColor: colors.borderSubtle,
                                borderRadius: 14,
                                padding: 12,
                                gap: 10,
                              }}
                            >
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                }}
                              >
                                <View style={{ flex: 1, marginRight: 8 }}>
                                  <Text
                                    style={{
                                      fontFamily: 'Inter_600SemiBold',
                                      fontSize: 14,
                                      color: colors.textPrimary,
                                    }}
                                  >
                                    {split.user.name} {isSplitMe && '(Vos)'}
                                  </Text>
                                  {selectedIsForeign ? (
                                    <View style={{ marginTop: 3, gap: 1 }}>
                                      <Text
                                        style={{
                                          fontFamily: 'Inter_600SemiBold',
                                          fontVariant: ['tabular-nums'],
                                          fontSize: 12,
                                          color: colors.brand,
                                        }}
                                      >
                                        {formatForeignAmount(
                                          foreignShare,
                                          selectedExpCurrency,
                                        )}{' '}
                                        · {formatCurrency(split.amountOwed)}
                                      </Text>
                                    </View>
                                  ) : (
                                    <Text
                                      style={{
                                        fontFamily: 'Inter_500Medium',
                                        fontVariant: ['tabular-nums'],
                                        fontSize: 12,
                                        color: colors.textMuted,
                                        marginTop: 2,
                                      }}
                                    >
                                      Le corresponde:{' '}
                                      {formatCurrency(split.amountOwed)}
                                    </Text>
                                  )}
                                </View>

                                <View
                                  style={{ alignItems: 'flex-end', gap: 4 }}
                                >
                                  <View
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: 4,
                                      paddingHorizontal: 8,
                                      paddingVertical: 4,
                                      borderRadius: 8,
                                      backgroundColor: split.isPaid
                                        ? isDark
                                          ? 'rgba(52, 211, 153, 0.16)'
                                          : '#ECFDF5'
                                        : isDark
                                          ? 'rgba(245, 158, 11, 0.16)'
                                          : '#FEF3C7',
                                    }}
                                  >
                                    {split.isPaid ? (
                                      <Check size={12} color={colors.income} />
                                    ) : (
                                      <Clock size={12} color="#D97706" />
                                    )}
                                    <Text
                                      style={{
                                        fontFamily: 'Inter_600SemiBold',
                                        fontSize: 11,
                                        color: split.isPaid
                                          ? colors.income
                                          : '#D97706',
                                      }}
                                    >
                                      {paidBadgeLabel}
                                    </Text>
                                  </View>

                                  {canUndoPaid && (
                                    <TouchableOpacity
                                      testID={`mark-pending-button-${split.id}`}
                                      onPress={() =>
                                        handleToggleSplit(split.id, 'ARS')
                                      }
                                      disabled={isExpenseActionBusy}
                                      style={{
                                        paddingVertical: 2,
                                        paddingHorizontal: 4,
                                        opacity:
                                          isExpenseActionBusy &&
                                          togglingSplitId !== split.id
                                            ? 0.45
                                            : 1,
                                      }}
                                    >
                                      {togglingSplitId === split.id ? (
                                        <Spinner
                                          size="small"
                                          color={colors.brand}
                                        />
                                      ) : (
                                        <Text
                                          style={{
                                            fontFamily: 'Inter_600SemiBold',
                                            fontSize: 11,
                                            color: colors.textMuted,
                                          }}
                                        >
                                          Marcar pendiente
                                        </Text>
                                      )}
                                    </TouchableOpacity>
                                  )}
                                </View>
                              </View>

                              {/* Flujo único para el deudor: botón Saldar -> SettleDebtScreen */}
                              {isSplitMe && !split.isPaid && !isSplitPayer && (
                                <View style={{ gap: 4 }}>
                                  <TouchableOpacity
                                    testID={`settle-split-button-${split.id}`}
                                    disabled={isExpenseActionBusy}
                                    onPress={() =>
                                      openSettleForSplit(selectedExpense, split)
                                    }
                                    activeOpacity={0.8}
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: 6,
                                      backgroundColor: colors.brand,
                                      borderRadius: 10,
                                      paddingVertical: 10,
                                      opacity: isExpenseActionBusy ? 0.5 : 1,
                                    }}
                                  >
                                    <Wallet size={14} color="#fff" />
                                    <Text
                                      style={{
                                        fontFamily: 'Inter_600SemiBold',
                                        fontSize: 13,
                                        color: '#fff',
                                      }}
                                    >
                                      Saldar
                                    </Text>
                                  </TouchableOpacity>
                                  {isStrict && (
                                    <Text
                                      style={{
                                        fontFamily: 'Inter_400Regular',
                                        fontSize: 11,
                                        color: colors.textMuted,
                                        textAlign: 'center',
                                      }}
                                    >
                                      Luego de transferir,{' '}
                                      {selectedExpense.paidBy.name} confirmará
                                      el cobro.
                                    </Text>
                                  )}
                                </View>
                              )}

                              {/* Flujo único para el pagador: botón Confirmar cobro */}
                              {isPayerOfExpense &&
                                !split.isPaid &&
                                !isSplitPayer && (
                                  <TouchableOpacity
                                    testID={`confirm-collection-button-${split.id}`}
                                    onPress={() => {
                                      if (selectedIsForeign) {
                                        setConfirmingPayment({
                                          split,
                                          currency: selectedExpCurrency,
                                        });
                                      } else {
                                        handleToggleSplit(split.id, 'ARS');
                                      }
                                    }}
                                    disabled={isExpenseActionBusy}
                                    activeOpacity={0.8}
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: 6,
                                      backgroundColor: colors.brandLight,
                                      borderWidth: 1,
                                      borderColor: `${colors.brand}35`,
                                      borderRadius: 10,
                                      paddingVertical: 10,
                                      opacity:
                                        isExpenseActionBusy &&
                                        togglingSplitId !== split.id
                                          ? 0.45
                                          : 1,
                                    }}
                                  >
                                    {togglingSplitId === split.id ? (
                                      <Spinner
                                        size={15}
                                        color={colors.brand}
                                      />
                                    ) : (
                                      <>
                                        <Check size={14} color={colors.brand} />
                                        <Text
                                          style={{
                                            fontFamily: 'Inter_600SemiBold',
                                            fontSize: 13,
                                            color: colors.brand,
                                          }}
                                        >
                                          Confirmar cobro
                                        </Text>
                                      </>
                                    )}
                                  </TouchableOpacity>
                                )}
                            </View>
                          );
                        })}
                      </View>
                    </ScrollView>

                    {/* Footer actions for payer: Edit + Delete */}
                    {selectedExpense.paidBy.id === user?.id && (
                      <View
                        style={{
                          flexDirection: 'row',
                          gap: 10,
                          paddingHorizontal: 20,
                          paddingTop: 12,
                          borderTopWidth: 1,
                          borderTopColor: colors.borderSubtle,
                        }}
                      >
                        <TouchableOpacity
                          testID="edit-expense-button"
                          onPress={handleOpenEditExpense}
                          disabled={isExpenseActionBusy}
                          activeOpacity={0.8}
                          style={{
                            flex: 1,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 7,
                            paddingVertical: 12,
                            borderRadius: 13,
                            backgroundColor: colors.brandLight,
                            borderWidth: 1,
                            borderColor: `${colors.brand}30`,
                            opacity: isExpenseActionBusy ? 0.5 : 1,
                          }}
                        >
                          <Pencil size={15} color={colors.brand} />
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 14,
                              color: colors.brand,
                            }}
                          >
                            Editar gasto
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          testID="delete-expense-button"
                          onPress={handleDeleteExpense}
                          disabled={isExpenseActionBusy}
                          activeOpacity={0.8}
                          style={{
                            paddingHorizontal: 16,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            paddingVertical: 12,
                            borderRadius: 13,
                            backgroundColor: isDark ? '#EF444415' : '#FEF2F2',
                            borderWidth: 1,
                            borderColor: '#EF444430',
                            opacity: isExpenseActionBusy ? 0.6 : 1,
                          }}
                        >
                          {deletingExpense ? (
                            <Spinner size={15} color={colors.expense} />
                          ) : (
                            <>
                              <Trash2 size={15} color={colors.expense} />
                              <Text
                                style={{
                                  fontFamily: 'Inter_600SemiBold',
                                  fontSize: 14,
                                  color: colors.expense,
                                }}
                              >
                                Eliminar
                              </Text>
                            </>
                          )}
                        </TouchableOpacity>
                      </View>
                    )}
                  </>
                )}
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Bottom Sheet Detalles del grupo / Miembros */}
      <Modal
        visible={isManageMembersOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsManageMembersOpen(false)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: 'rgba(0,0,0,0.5)' },
            ]}
            onPress={() => setIsManageMembersOpen(false)}
          />
          <View
            style={{
              backgroundColor: colors.bgCard,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingTop: 10,
              paddingHorizontal: 22,
              paddingBottom: Platform.OS === 'ios' ? 32 : 20,
              maxHeight: '85%',
              borderTopWidth: 1,
              borderColor: colors.borderSubtle,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: -4 },
              shadowOpacity: 0.15,
              shadowRadius: 18,
              elevation: 12,
            }}
          >
            <View
              style={{
                width: 38,
                height: 4,
                borderRadius: 99,
                backgroundColor: colors.border,
                alignSelf: 'center',
                marginBottom: 12,
              }}
            />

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
                  fontSize: 18,
                  color: colors.textPrimary,
                }}
              >
                Detalles del grupo
              </Text>
              <TouchableOpacity
                onPress={() => setIsManageMembersOpen(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ flexShrink: 1 }}
              showsVerticalScrollIndicator={false}
              bounces
            >
              {/* Foto, nombre y descripción */}
              <View style={{ alignItems: 'center', marginBottom: 16 }}>
                {group?.icon ? (
                  <Image
                    source={{ uri: group.icon }}
                    style={{
                      width: 88,
                      height: 88,
                      borderRadius: 44,
                      marginBottom: 10,
                    }}
                    resizeMode="cover"
                  />
                ) : (
                  <View
                    style={{
                      width: 88,
                      height: 88,
                      borderRadius: 44,
                      backgroundColor: colors.brandLight,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginBottom: 10,
                    }}
                  >
                    <Users size={34} color={colors.brand} />
                  </View>
                )}
                <Text
                  style={{
                    fontFamily: 'Outfit_700Bold',
                    fontSize: 18,
                    color: colors.textPrimary,
                  }}
                >
                  {group?.name}
                </Text>
                {group?.description ? (
                  <Text
                    style={{
                      fontFamily: 'Inter_400Regular',
                      fontSize: 13,
                      color: colors.textSecondary,
                      textAlign: 'center',
                      marginTop: 6,
                    }}
                  >
                    {group.description}
                  </Text>
                ) : null}
              </View>

              <Text
                style={{
                  fontFamily: 'Inter_600SemiBold',
                  fontSize: 12,
                  color: colors.textMuted,
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                  marginBottom: 4,
                }}
              >
                Integrantes ({group?.members.length ?? 0})
              </Text>
              {group?.members.map((m, idx) => {
                const isMemberAdmin = m.role === 'ADMIN';
                const isMe = m.userId === user?.id;
                return (
                  <View
                    key={m.userId}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 12,
                      borderBottomWidth: idx < group.members.length - 1 ? 1 : 0,
                      borderBottomColor: colors.borderSubtle,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        flex: 1,
                      }}
                    >
                      <UserAvatar
                        name={m.user.name}
                        avatarUrl={m.user.avatarUrl}
                        size={34}
                        backgroundColor={
                          AVATAR_COLORS[idx % AVATAR_COLORS.length]
                        }
                        fontSize={12}
                        fontFamily="Inter_700Bold"
                      />
                      <View style={{ flex: 1 }}>
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: 'Inter_600SemiBold',
                              fontSize: 14,
                              color: colors.textPrimary,
                            }}
                          >
                            {m.user.name} {isMe && '(Vos)'}
                          </Text>
                          {isMemberAdmin && <Crown size={13} color="#F59E0B" />}
                        </View>
                        <Text
                          style={{
                            fontFamily: 'Inter_400Regular',
                            fontSize: 12,
                            color: colors.textMuted,
                          }}
                        >
                          {m.user.email}
                        </Text>
                      </View>
                    </View>

                    {isAdmin && !isMe && (
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() =>
                            handleToggleRole(
                              m.userId,
                              m.user.name,
                              isMemberAdmin,
                            )
                          }
                          style={{
                            padding: 8,
                            backgroundColor: isDark ? '#F59E0B20' : '#FFFBEB',
                            borderRadius: 8,
                          }}
                        >
                          <Crown size={15} color="#F59E0B" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() =>
                            handleRemoveMember(m.userId, m.user.name)
                          }
                          style={{
                            padding: 8,
                            backgroundColor: isDark ? '#EF444420' : '#FEF2F2',
                            borderRadius: 8,
                          }}
                        >
                          <Trash2 size={15} color="#EF4444" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              })}

              {/* Invitaciones pendientes (solo admin) */}
              {isAdmin && pendingInvites.length > 0 && (
                <View style={{ marginTop: 16 }}>
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 12,
                      color: colors.textMuted,
                      textTransform: 'uppercase',
                      letterSpacing: 0.5,
                      marginBottom: 4,
                    }}
                  >
                    Invitaciones pendientes ({pendingInvites.length})
                  </Text>
                  {pendingInvites.map((inv) => (
                    <View
                      key={inv.userId}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingVertical: 10,
                      }}
                    >
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text
                          style={{
                            fontFamily: 'Inter_600SemiBold',
                            fontSize: 13,
                            color: colors.textPrimary,
                          }}
                        >
                          {inv.user.name}
                        </Text>
                        <Text
                          style={{
                            fontFamily: 'Inter_400Regular',
                            fontSize: 11,
                            color: colors.textMuted,
                          }}
                        >
                          {inv.user.email}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() =>
                          handleCancelInvite(inv.userId, inv.user.name)
                        }
                      >
                        <Text
                          style={{
                            fontFamily: 'Inter_600SemiBold',
                            fontSize: 12,
                            color: colors.expense,
                          }}
                        >
                          Cancelar
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}

              {/* Eliminar grupo (solo admin) */}
              {isAdmin && (
                <TouchableOpacity
                  onPress={handleDeleteGroup}
                  style={{
                    marginTop: 20,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    paddingVertical: 14,
                    borderRadius: 14,
                    backgroundColor: '#EF4444',
                  }}
                >
                  <Trash2 size={16} color="#fff" />
                  <Text
                    style={{
                      fontFamily: 'Inter_600SemiBold',
                      fontSize: 14,
                      color: '#fff',
                    }}
                  >
                    Eliminar grupo
                  </Text>
                </TouchableOpacity>
              )}

              {/* Abandonar grupo */}
              <TouchableOpacity
                onPress={handleLeaveGroup}
                disabled={leavingGroup}
                style={{
                  marginTop: 12,
                  marginBottom: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  paddingVertical: 14,
                  borderRadius: 14,
                  borderWidth: 1.5,
                  borderColor: '#EF444430',
                  backgroundColor: isDark ? '#EF444415' : '#FEF2F2',
                }}
              >
                {leavingGroup ? (
                  <Spinner size={18} color="#EF4444" />
                ) : (
                  <>
                    <LogOut size={16} color="#EF4444" />
                    <Text
                      style={{
                        fontFamily: 'Inter_600SemiBold',
                        fontSize: 14,
                        color: '#EF4444',
                      }}
                    >
                      Abandonar grupo
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};
