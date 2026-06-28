import React, { useState } from "react";
import { View, Text, Modal, Pressable, TextInput, StyleSheet, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { theme } from "@/src/theme";

interface Props {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (pin: string) => Promise<void> | void;
  destructive?: boolean;
}

export function PasswordConfirmModal({
  visible, title, message, confirmLabel = "CONFIRM",
  onCancel, onConfirm, destructive = true,
}: Props) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (pin.length !== 4) { setErr("Enter your 4-digit PIN"); return; }
    setBusy(true); setErr(null);
    try { await onConfirm(pin); setPin(""); }
    catch (e: any) { setErr(e?.message || "Failed"); }
    finally { setBusy(false); }
  };

  const close = () => { setPin(""); setErr(null); onCancel(); };

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.iconRow}>
            <View style={[styles.iconWrap, destructive && { backgroundColor: theme.colors.error }]}>
              <Ionicons name={destructive ? "warning" : "lock-closed"} size={20} color="#fff" />
            </View>
          </View>
          <Text style={styles.title}>{title.toUpperCase()}</Text>
          <Text style={styles.msg}>{message}</Text>

          <Text style={styles.label}>YOUR PIN</Text>
          <TextInput
            testID="confirm-pin-input"
            value={pin}
            onChangeText={(v) => setPin(v.replace(/\D/g, "").slice(0, 4))}
            placeholder="••••"
            placeholderTextColor="#9CA3AF"
            keyboardType="number-pad"
            secureTextEntry
            style={styles.input}
            maxLength={4}
            autoFocus
          />
          {err && <Text testID="confirm-pin-err" style={styles.err}>{err}</Text>}

          <View style={styles.btnRow}>
            <Pressable testID="confirm-cancel" onPress={close} style={[styles.btn, styles.btnGhost]}>
              <Text style={styles.btnTextGhost}>CANCEL</Text>
            </Pressable>
            <Pressable
              testID="confirm-submit"
              onPress={submit}
              disabled={busy}
              style={[styles.btn, destructive ? styles.btnDanger : styles.btnPrimary, busy && { opacity: 0.5 }]}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>{confirmLabel}</Text>}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: theme.colors.overlay, justifyContent: "center", padding: theme.spacing.lg },
  sheet: { backgroundColor: theme.colors.surfaceCard, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.lg },
  iconRow: { alignItems: "center", marginBottom: theme.spacing.md },
  iconWrap: { width: 44, height: 44, borderWidth: 2, borderColor: theme.colors.borderStrong, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.brand },
  title: { fontSize: 16, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface, textAlign: "center" },
  msg: { fontSize: 13, color: theme.colors.onSurfaceSecondary, marginTop: theme.spacing.sm, fontWeight: "600", textAlign: "center", lineHeight: 18 },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginTop: theme.spacing.lg, marginBottom: 6 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 14, fontSize: 22, color: theme.colors.onSurface, fontWeight: "800", textAlign: "center", letterSpacing: 8 },
  err: { color: theme.colors.error, marginTop: theme.spacing.sm, fontWeight: "800", fontSize: 12 },
  btnRow: { flexDirection: "row", gap: 8, marginTop: theme.spacing.lg },
  btn: { flex: 1, paddingVertical: 14, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  btnGhost: { backgroundColor: theme.colors.surfaceCard },
  btnTextGhost: { color: theme.colors.onSurface, fontWeight: "900", letterSpacing: 1 },
  btnPrimary: { backgroundColor: theme.colors.brand },
  btnDanger: { backgroundColor: theme.colors.error },
  btnText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
});
