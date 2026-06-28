import React, { useEffect, useState } from "react";
import { View, Text, Modal, Pressable, TextInput, StyleSheet, ScrollView, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { theme } from "@/src/theme";
import { TimePicker } from "@/src/components/TimePicker";

export type FieldDef =
  | { key: string; label: string; type: "text"; placeholder?: string }
  | { key: string; label: string; type: "time" }
  | { key: string; label: string; type: "bool" }
  | { key: string; label: string; type: "chips"; options: { id: string; label: string }[]; multi?: boolean };

interface Props {
  visible: boolean;
  title: string;
  initial: Record<string, any>;
  fields: FieldDef[];
  onCancel: () => void;
  onSave: (next: Record<string, any>) => Promise<void> | void;
}

export function EditEntityModal({ visible, title, initial, fields, onCancel, onSave }: Props) {
  const [vals, setVals] = useState<Record<string, any>>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { setVals(initial); setErr(null); }, [initial, visible]);

  const set = (k: string, v: any) => setVals((p) => ({ ...p, [k]: v }));

  const submit = async () => {
    setBusy(true); setErr(null);
    try { await onSave(vals); }
    catch (e: any) { setErr(e?.message || "Save failed"); }
    finally { setBusy(false); }
  };

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <Text style={styles.title}>{title}</Text>
            <Pressable testID="edit-modal-close" onPress={onCancel} style={styles.close}>
              <Ionicons name="close" size={22} color={theme.colors.onSurface} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
            {fields.map((f) => {
              if (f.type === "text") {
                return (
                  <View key={f.key} style={{ marginBottom: theme.spacing.md }}>
                    <Text style={styles.label}>{f.label}</Text>
                    <TextInput
                      testID={`edit-field-${f.key}`}
                      value={String(vals[f.key] ?? "")}
                      onChangeText={(v) => set(f.key, v)}
                      placeholder={f.placeholder}
                      placeholderTextColor="#9CA3AF"
                      style={styles.input}
                    />
                  </View>
                );
              }
              if (f.type === "time") {
                return (
                  <View key={f.key} style={{ marginBottom: theme.spacing.md }}>
                    <TimePicker
                      testID={`edit-field-${f.key}`}
                      label={f.label}
                      value={vals[f.key] || "09:00"}
                      onChange={(v) => set(f.key, v)}
                    />
                  </View>
                );
              }
              if (f.type === "bool") {
                const on = !!vals[f.key];
                return (
                  <Pressable
                    key={f.key}
                    testID={`edit-field-${f.key}`}
                    onPress={() => set(f.key, !on)}
                    style={styles.boolRow}>
                    <View style={[styles.checkBox, on && styles.checkBoxOn]}>
                      {on && <Ionicons name="checkmark" size={18} color="#fff" />}
                    </View>
                    <Text style={styles.boolLabel}>{f.label}</Text>
                  </Pressable>
                );
              }
              if (f.type === "chips") {
                const selected: string[] = Array.isArray(vals[f.key]) ? vals[f.key] : (vals[f.key] ? [vals[f.key]] : []);
                return (
                  <View key={f.key} style={{ marginBottom: theme.spacing.md }}>
                    <Text style={styles.label}>{f.label}</Text>
                    <View style={styles.chipWrap}>
                      {f.options.map((o) => {
                        const on = selected.includes(o.id);
                        const toggle = () => {
                          if (f.multi) {
                            const n = on ? selected.filter((x) => x !== o.id) : [...selected, o.id];
                            set(f.key, n);
                          } else {
                            set(f.key, o.id);
                          }
                        };
                        return (
                          <Pressable
                            key={o.id}
                            testID={`edit-chip-${f.key}-${o.id}`}
                            onPress={toggle}
                            style={[styles.chip, on && styles.chipOn]}>
                            <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              }
              return null;
            })}

            {err && <Text testID="edit-modal-err" style={styles.err}>{err}</Text>}

            <View style={styles.btnRow}>
              <Pressable testID="edit-modal-cancel" onPress={onCancel} style={[styles.btn, styles.btnGhost]}>
                <Text style={styles.btnGhostText}>CANCEL</Text>
              </Pressable>
              <Pressable testID="edit-modal-save" onPress={submit} disabled={busy} style={[styles.btn, styles.btnPrimary, busy && { opacity: 0.5 }]}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>SAVE</Text>}
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: theme.colors.overlay, justifyContent: "flex-end" },
  sheet: { backgroundColor: theme.colors.surface, borderTopWidth: 2, borderColor: theme.colors.borderStrong, maxHeight: "90%" },
  sheetHeader: { flexDirection: "row", alignItems: "center", padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  title: { flex: 1, fontSize: 16, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  close: { padding: 4 },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginBottom: 6 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, fontSize: 14, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surfaceCard },
  boolRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: theme.spacing.md },
  checkBox: { width: 28, height: 28, borderWidth: 2, borderColor: theme.colors.borderStrong, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surfaceCard },
  checkBoxOn: { backgroundColor: theme.colors.brand, borderColor: theme.colors.brand },
  boolLabel: { fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard },
  chipOn: { backgroundColor: theme.colors.brand, borderColor: theme.colors.brand },
  chipText: { fontSize: 12, fontWeight: "800", color: theme.colors.onSurface },
  chipTextOn: { color: "#fff" },
  err: { color: "#fff", backgroundColor: theme.colors.error, padding: 10, marginTop: theme.spacing.sm, fontWeight: "800" },
  btnRow: { flexDirection: "row", gap: 8, marginTop: theme.spacing.lg },
  btn: { flex: 1, paddingVertical: 14, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  btnGhost: { backgroundColor: theme.colors.surfaceCard },
  btnGhostText: { color: theme.colors.onSurface, fontWeight: "900", letterSpacing: 1 },
  btnPrimary: { backgroundColor: theme.colors.brand },
  btnText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
});
