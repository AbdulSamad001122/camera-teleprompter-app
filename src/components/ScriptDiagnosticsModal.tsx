import { useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  getScrollDiagnostics,
  subscribeScrollDiagnostics,
} from '../services/scrollDiagnostics';
import { colors, radii, spacing } from '../theme';

export interface ScriptDiagnosticsModalProps {
  visible: boolean;
  onClose: () => void;
}

function round(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1).replace(/\.0$/, '') : '—';
}

/**
 * Hidden on-device readout opened by long-pressing the brand mark. It shows
 * exactly why the script is (or is not) moving without affecting the normal
 * UI: the panel only subscribes while it is mounted and visible.
 */
function DiagnosticsContent({ onClose }: { onClose: () => void }) {
  // Subscribed only while the panel is open, so the normal UI never re-renders
  // because of diagnostics updates.
  const diagnostics = useSyncExternalStore(
    subscribeScrollDiagnostics,
    getScrollDiagnostics,
    getScrollDiagnostics,
  );

  return (
    <View style={styles.backdrop}>
      <View style={styles.card} testID="scroll-diagnostics">
        <View style={styles.headerRow}>
          <Text style={styles.title}>Scroll diagnostics</Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close diagnostics"
            testID="diagnostics-close"
            hitSlop={12}
            style={styles.closeButton}
          >
            <Text style={styles.closeLabel}>Close</Text>
          </Pressable>
        </View>

        <Text style={styles.caption}>Engine: React state transform · v4</Text>

        <Text testID="diag-scroll" style={styles.primaryValue}>
          {`offset ${round(diagnostics.offset)} / ${round(diagnostics.scrollableHeight)} px`}
        </Text>
        <Text testID="diag-status" style={styles.row}>
          {`status ${diagnostics.status} · recording ${String(diagnostics.recording)}`}
        </Text>
        <Text testID="diag-flags" style={styles.row}>
          {`holding ${String(diagnostics.holding)} · paused ${String(diagnostics.paused)} · end ${String(diagnostics.reachedEnd)}`}
        </Text>
        <Text testID="diag-inputs" style={styles.row}>
          {`wpm ${diagnostics.wpm} · words ${diagnostics.wordCount} (pace ${diagnostics.paceWordCount}) · font ${round(diagnostics.fontSize)}`}
        </Text>
        <Text testID="diag-layout" style={styles.row}>
          {`viewport ${round(diagnostics.viewportWidth)}×${round(diagnostics.viewportHeight)} · text ${round(diagnostics.textHeight)} (est ${round(diagnostics.estimatedTextHeight)})`}
        </Text>
        <Text testID="diag-speed" style={styles.row}>
          {`speed ${round(diagnostics.pxPerSec)} px/s`}
        </Text>
      </View>
    </View>
  );
}

export function ScriptDiagnosticsModal({ visible, onClose }: ScriptDiagnosticsModalProps) {
  if (!visible) return null;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <DiagnosticsContent onClose={onClose} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: 'rgba(4, 5, 10, 0.72)',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    padding: spacing.lg,
    borderRadius: radii.xl,
    backgroundColor: colors.surfaceSolid,
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  title: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  closeButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.overlayEmpty,
  },
  closeLabel: {
    color: colors.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  caption: {
    color: colors.textMuted,
    fontSize: 11.5,
    fontWeight: '600',
    marginBottom: spacing.md,
  },
  primaryValue: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: spacing.sm,
    fontVariant: ['tabular-nums'],
  },
  row: {
    color: colors.textSecondary,
    fontSize: 12.5,
    lineHeight: 19,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
