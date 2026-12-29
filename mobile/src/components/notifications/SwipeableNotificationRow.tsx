import React, { useCallback, useEffect, useRef } from 'react';
import {
  Animated,
  Dimensions,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Trash2 } from 'lucide-react-native';

const ACTION_WIDTH = 86;
const OPEN_THRESHOLD = 46;
const AUTO_DELETE_THRESHOLD = 136;
const SCREEN_WIDTH = Dimensions.get('window').width;

export interface SwipeableNotificationRowProps {
  id: string;
  isOpen: boolean;
  disabled?: boolean;
  onOpen: (id: string) => void;
  onClose: (id: string) => void;
  onSwipeActiveChange?: (active: boolean) => void;
  onDelete: () => void;
  children: React.ReactNode;
}

function triggerLightHaptic() {
  try {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    // Haptics es opcional en simulador o dispositivos sin soporte
  }
}

export const SwipeableNotificationRow: React.FC<SwipeableNotificationRowProps> = ({
  id,
  isOpen,
  disabled = false,
  onOpen,
  onClose,
  onSwipeActiveChange,
  onDelete,
  children,
}) => {
  const translateX = useRef(new Animated.Value(0)).current;
  const rowOpacity = useRef(new Animated.Value(1)).current;

  const isOpenRef = useRef(isOpen);
  const disabledRef = useRef(disabled);
  const deletingRef = useRef(false);
  const crossedDeleteHapticRef = useRef(false);
  const startOffsetRef = useRef(0);

  const onOpenRef = useRef(onOpen);
  const onCloseRef = useRef(onClose);
  const onSwipeActiveChangeRef = useRef(onSwipeActiveChange);
  const onDeleteRef = useRef(onDelete);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  useEffect(() => {
    onOpenRef.current = onOpen;
    onCloseRef.current = onClose;
    onSwipeActiveChangeRef.current = onSwipeActiveChange;
    onDeleteRef.current = onDelete;
  }, [onOpen, onClose, onSwipeActiveChange, onDelete]);

  const animateTo = useCallback(
    (toValue: number) => {
      Animated.spring(translateX, {
        toValue,
        useNativeDriver: true,
        bounciness: 3,
        speed: 18,
      }).start();
    },
    [translateX],
  );

  // Cierra la fila cuando otra fila se abre o el padre solicita cerrar
  useEffect(() => {
    if (!isOpen && !deletingRef.current) {
      animateTo(0);
    }
  }, [isOpen, animateTo]);

  const executeDelete = useCallback(() => {
    if (deletingRef.current || disabledRef.current) return;
    deletingRef.current = true;
    onSwipeActiveChangeRef.current?.(false);
    triggerLightHaptic();

    Animated.parallel([
      Animated.timing(translateX, {
        toValue: -SCREEN_WIDTH,
        duration: 150,
        useNativeDriver: true,
      }),
      Animated.timing(rowOpacity, {
        toValue: 0,
        duration: 140,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onDeleteRef.current();
    });
  }, [rowOpacity, translateX]);

  const executeDeleteRef = useRef(executeDelete);
  useEffect(() => {
    executeDeleteRef.current = executeDelete;
  }, [executeDelete]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, gestureState) => {
        if (disabledRef.current || deletingRef.current) return false;
        const { dx, dy } = gestureState;
        const isHorizontal = Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.5;
        if (!isHorizontal) return false;
        return dx < 0 || isOpenRef.current;
      },
      onPanResponderGrant: () => {
        startOffsetRef.current = isOpenRef.current ? -ACTION_WIDTH : 0;
        crossedDeleteHapticRef.current = false;
        onSwipeActiveChangeRef.current?.(true);
      },
      onPanResponderMove: (_evt, gestureState) => {
        if (deletingRef.current) return;
        const raw = startOffsetRef.current + gestureState.dx;
        const clamped = Math.min(0, Math.max(-SCREEN_WIDTH * 0.72, raw));
        translateX.setValue(clamped);

        if (clamped <= -AUTO_DELETE_THRESHOLD && !crossedDeleteHapticRef.current) {
          crossedDeleteHapticRef.current = true;
          triggerLightHaptic();
        } else if (
          clamped > -AUTO_DELETE_THRESHOLD + 12 &&
          crossedDeleteHapticRef.current
        ) {
          crossedDeleteHapticRef.current = false;
        }
      },
      onPanResponderRelease: (_evt, gestureState) => {
        onSwipeActiveChangeRef.current?.(false);
        if (deletingRef.current) return;

        const finalX = startOffsetRef.current + gestureState.dx;
        const fastLeftFlick = gestureState.vx < -0.75 && finalX < -54;

        if (finalX <= -AUTO_DELETE_THRESHOLD || fastLeftFlick) {
          executeDeleteRef.current();
          return;
        }

        if (finalX <= -OPEN_THRESHOLD && gestureState.vx <= 0.3) {
          animateTo(-ACTION_WIDTH);
          onOpenRef.current(id);
        } else {
          animateTo(0);
          if (isOpenRef.current) {
            onCloseRef.current(id);
          }
        }
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => {
        onSwipeActiveChangeRef.current?.(false);
        if (!deletingRef.current) {
          animateTo(isOpenRef.current ? -ACTION_WIDTH : 0);
        }
      },
    }),
  ).current;

  const actionOpacity = translateX.interpolate({
    inputRange: [-32, -8, 0],
    outputRange: [1, 0.35, 0],
    extrapolate: 'clamp',
  });

  const actionScale = translateX.interpolate({
    inputRange: [-AUTO_DELETE_THRESHOLD, -ACTION_WIDTH, 0],
    outputRange: [1.08, 1, 0.85],
    extrapolate: 'clamp',
  });

  return (
    <Animated.View
      testID={`swipeable-row-${id}`}
      style={[styles.container, { opacity: rowOpacity }]}
      accessibilityActions={[{ name: 'delete', label: 'Eliminar notificación' }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'delete') {
          executeDelete();
        }
      }}
    >
      {/* Fondo rojo de eliminación revelado al deslizar hacia la izquierda */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.deleteBackdrop,
          { opacity: actionOpacity },
        ]}
      >
        <TouchableOpacity
          testID={`swipe-delete-btn-${id}`}
          onPress={executeDelete}
          disabled={disabled}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Eliminar notificación"
          style={styles.deleteActionButton}
        >
          <Animated.View
            style={[
              styles.deleteActionContent,
              { transform: [{ scale: actionScale }] },
            ]}
          >
            <Trash2 size={18} color="#FFFFFF" strokeWidth={2.2} />
            <Text style={styles.deleteActionLabel}>Eliminar</Text>
          </Animated.View>
        </TouchableOpacity>
      </Animated.View>

      {/* Tarjeta deslizable */}
      <Animated.View
        {...panResponder.panHandlers}
        style={{ transform: [{ translateX }] }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 8,
    position: 'relative',
  },
  deleteBackdrop: {
    backgroundColor: '#EF4444',
    borderRadius: 16,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'stretch',
    overflow: 'hidden',
  },
  deleteActionButton: {
    width: ACTION_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  deleteActionContent: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  deleteActionLabel: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 11,
    color: '#FFFFFF',
  },
});
