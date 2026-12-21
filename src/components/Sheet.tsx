import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type KeyboardEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radii, shadows, spacing } from '../theme';
import { IconButton } from './IconButton';

export interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Optional height as a fraction of the available screen height (e.g. 0.8). */
  heightRatio?: number;
  /**
   * Whether a downward swipe anywhere on the sheet closes it (default). Sheets
   * whose body scrolls or edits text pass false: they close from the grab bar
   * / title area only, so scrolling never dismisses them by accident.
   */
  swipeFromBody?: boolean;
  testID?: string;
  /** Override the panel's look (colour, border). */
  sheetStyle?: StyleProp<ViewStyle>;
}

/** Tracks the software keyboard height so sheets can lift above it. */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event: KeyboardEvent) => {
      setHeight(event.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => setHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return height;
}

/** Drag distance (dp) or fling speed past which a swipe closes the sheet. */
export const SHEET_DISMISS_DISTANCE = 90;
const SHEET_DISMISS_VELOCITY = 0.9;

/**
 * Base bottom sheet: a modal with a dimmed, tap-to-dismiss backdrop, a header
 * with title and close button, and a body that scrolls only if its content
 * asks to. Swiping the grabber / header down closes it, like a native sheet;
 * the body keeps its own scrolling and text editing. Sheets are unmounted by their parents while hidden so their local
 * state (for example a script draft) resets on every open.
 */
export function Sheet({
  visible,
  title,
  onClose,
  children,
  heightRatio,
  swipeFromBody = true,
  testID,
  sheetStyle,
}: SheetProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();

  const [translateY] = useState(() => new Animated.Value(0));
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Every open starts from the resting position.
  useEffect(() => {
    if (visible) translateY.setValue(0);
  }, [visible, translateY]);

  // Swipe-down tracking. Plain responder props (rather than PanResponder) so
  // everything stays in event handlers.
  const dragRef = useRef({
    startX: 0,
    startY: 0,
    lastY: 0,
    lastT: 0,
    velocity: 0,
    inHandle: false,
  });
  // Screen position of the sheet's top edge and the grab bar + title height,
  // to tell whether a touch began on the handle.
  const layoutRef = useRef({ sheetTop: 0, handleHeight: 0 });

  const springBack = () => {
    Animated.spring(translateY, { toValue: 0, bounciness: 4, useNativeDriver: true }).start();
  };

  const dragHandlers = {
    onTouchStart: (e: GestureResponderEvent) => {
      const { pageX, pageY, timestamp } = e.nativeEvent;
      dragRef.current = {
        startX: pageX,
        startY: pageY,
        lastY: pageY,
        lastT: timestamp,
        velocity: 0,
        inHandle: pageY - layoutRef.current.sheetTop <= layoutRef.current.handleHeight,
      };
    },
    // Taps still reach the close button; only a downward drag is claimed.
    onMoveShouldSetResponder: (e: GestureResponderEvent) => {
      const dy = e.nativeEvent.pageY - dragRef.current.startY;
      const dx = e.nativeEvent.pageX - dragRef.current.startX;
      if (!swipeFromBody && !dragRef.current.inHandle) return false;
      return dy > 6 && Math.abs(dy) > Math.abs(dx);
    },
    onResponderTerminationRequest: () => false,
    onResponderMove: (e: GestureResponderEvent) => {
      const { pageY, timestamp } = e.nativeEvent;
      const drag = dragRef.current;
      const dt = timestamp - drag.lastT;
      if (dt > 0) drag.velocity = (pageY - drag.lastY) / dt;
      drag.lastY = pageY;
      drag.lastT = timestamp;
      translateY.setValue(Math.max(0, pageY - drag.startY));
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const dy = e.nativeEvent.pageY - dragRef.current.startY;
      if (dy > SHEET_DISMISS_DISTANCE || dragRef.current.velocity > SHEET_DISMISS_VELOCITY) {
        Animated.timing(translateY, {
          toValue: Math.max(dy, 0) + 400,
          duration: 160,
          useNativeDriver: true,
        }).start(() => onCloseRef.current());
      } else {
        springBack();
      }
    },
    onResponderTerminate: springBack,
  };

  const availableHeight = Math.max(0, windowHeight - keyboardHeight);
  const sheetHeight =
    heightRatio !== undefined
      ? Math.max(260, Math.round(Math.min(windowHeight * heightRatio, availableHeight * 0.94)))
      : undefined;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.root, { paddingBottom: keyboardHeight }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          testID={testID ? `${testID}-backdrop` : undefined}
        />
        <Animated.View
          testID={testID}
          // Must stay a real native view: Android flattens layout-only views,
          // and a flattened view never receives the touches for the swipe.
          collapsable={false}
          onLayout={(e) => {
            layoutRef.current.sheetTop = e.nativeEvent.layout.y;
          }}
          {...dragHandlers}
          accessibilityViewIsModal
          style={[
            styles.sheet,
            sheetStyle,
            { transform: [{ translateY }] },
            shadows.sheet,
            sheetHeight !== undefined ? { height: sheetHeight } : null,
            { paddingBottom: Math.max(insets.bottom, spacing.lg) },
          ]}
        >
          <View
            collapsable={false}
            onLayout={(e) => {
              layoutRef.current.handleHeight = e.nativeEvent.layout.height;
            }}
            testID={testID ? `${testID}-handle` : undefined}
          >
            <View style={styles.grabberArea} pointerEvents="none">
              <View style={styles.grabber} />
            </View>
            <View style={styles.header}>
              <Text style={styles.title} accessibilityRole="header">
                {title}
              </Text>
              <IconButton
                name="close"
                onPress={onClose}
                accessibilityLabel="Close"
                size={34}
                iconSize={18}
                testID={testID ? `${testID}-close` : undefined}
              />
            </View>
          </View>
          <View style={styles.body}>{children}</View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surfaceSolid,
    borderTopLeftRadius: radii.xl + 4,
    borderTopRightRadius: radii.xl + 4,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
  },
  grabberArea: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.xl,
    paddingRight: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: {
    flexShrink: 1,
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  body: {
    flexGrow: 1,
    flexShrink: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
  },
});
