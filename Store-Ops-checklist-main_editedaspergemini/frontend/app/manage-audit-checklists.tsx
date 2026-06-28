// Manage Audit Checklists - Owner/Manager creates standalone audit templates
// with dynamic items (boolean / numeric / text).
import React, { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TextInput, Pressable, ActivityIndicator,
  KeyboardAvoidingView, Platform, Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";

type ItemDraft = { id: string; prompt: string; input_type: "boolean" | "numeric" | "text"; numeric_unit?: string };
type Store = { id: string; name: string };

const newDraftId = () => `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export default function ManageAuditChecklists() {
  const { token, user } = useAuth();
  const router = useRouter();
  const isOwner = user?.role === "owner";

  const [stores, setStores] = useState<Store[]>([]);
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [scope, setScope] = useState<Set<string>>(new Set());
  const [items, setItems] = useState<ItemDraft[]>([{ id: newDraftId(), prompt: "", input_type: "boolean" }]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [sr, lr] = await Promise.all([
        apiFetch("/stores", token).then((r) => r.json()),
        apiFetch("/audit-checklists", token).then((r) => r.json()),
      ]);
      setStores(sr || []);
      setList(Array.isArray(lr) ? lr : []);
    } finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const toggleScope = (id: string) => {
    const n = new Set(scope); n.has(id) ? n.delete(id) : n.add(id);
    setScope(n);
  };

  const addItem = () => setItems((p) => [...p, { id: newDraftId(), prompt: "", input_type: "boolean" }]);
  const updateItem = (id: string, patch: Partial<ItemDraft>) =>
    setItems((p) => p.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const removeItem = (id: string) => setItems((p) => p.filter((x) => x.id !== id));

  const submit = async () => {
    setMsg(null);
    if (!name.trim()) return setMsg({ type: "err", text: "Name required" });
    const valid = items.filter((x) => x.prompt.trim().length > 0);
    if (valid.length === 0) return setMsg({ type: "err", text: "Add at least one item" });
    if (!isOwner && scope.size === 0) return setMsg({ type: "err", text: "Manager must pick at least one store" });
    setBusy(true);
    try {
      const r = await apiFetch("/audit-checklists", token, {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          store_ids: Array.from(scope),
          items: valid.map((x) => ({
            prompt: x.prompt.trim(),
            input_type: x.input_type,
            numeric_unit: x.input_type === "numeric" ? (x.numeric_unit || null) : null,
            required: true,
          })),
        }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Failed"); }
      setMsg({ type: "ok", text: "CHECKLIST CREATED" });
      setName(""); setScope(new Set()); setItems([{ id: newDraftId(), prompt: "", input_type: "boolean" }]);
      await load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
    finally { setBusy(false); }
  };

  const del = async (id: string) => {
    const ok = await new Promise<boolean>((res) =>
      Alert.alert("Delete?", "Remove this audit checklist?", [
        { text: "Cancel", onPress: () => res(false) },
        { text: "Delete", style: "destructive", onPress: () => res(true) },
      ])
    );
    if (!ok) return;
    const r = await apiFetch(`/audit-checklists/${id}`, token, { method: "DELETE" });
    if (r.ok) await load();
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable testID="ac-back" onPress={() => router.back()} style={styles.hBtn}>
          <Ionicons name="arrow-back" size={22} color={theme.colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>AUDIT CHECKLISTS</Text>
        <View style={{ width: 40 }} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">

          <Text style={styles.sectionTitle}>EXISTING ({list.length})</Text>
          {loading ? <ActivityIndicator color={theme.colors.brand} /> : list.length === 0 ? (
            <Text style={styles.empty}>No audit checklists yet.</Text>
          ) : list.map((c) => (
            <View key={c.id} style={styles.row} testID={`ac-row-${c.id}`}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowName}>{c.name}</Text>
                <Text style={styles.rowMeta}>{(c.items || []).length} items · {c.store_ids?.length ? c.store_ids.length + " stores" : "ALL STORES"}</Text>
                <Text style={styles.rowSub}>by {c.created_by_name} · {(c.created_by_role || "").toUpperCase()}</Text>
              </View>
              <Pressable testID={`ac-del-${c.id}`} onPress={() => del(c.id)} style={styles.delBtn}>
                <Ionicons name="trash" size={14} color="#fff" />
              </Pressable>
            </View>
          ))}

          <Text style={styles.sectionTitle}>NEW AUDIT CHECKLIST</Text>
          <Text style={styles.label}>NAME *</Text>
          <TextInput testID="ac-name" value={name} onChangeText={setName} placeholder="Weekly Cleanliness Audit"
            placeholderTextColor="#9CA3AF" style={styles.input} />

          <Text style={styles.label}>APPLIES TO STORE(S) {isOwner ? "(empty = ALL)" : "*"}</Text>
          {stores.map((s) => {
            const on = scope.has(s.id);
            return (
              <Pressable key={s.id} testID={`ac-scope-${s.id}`} onPress={() => toggleScope(s.id)}
                style={[styles.opt, on && styles.optActive]}>
                <Ionicons name={on ? "checkbox" : "square-outline"} size={20} color={on ? theme.colors.brand : theme.colors.onSurface} />
                <Text style={[styles.optText, on && { fontWeight: "900" }]}>{s.name}</Text>
              </Pressable>
            );
          })}

          <Text style={[styles.label, { marginTop: 18 }]}>ITEMS</Text>
          {items.map((it, idx) => (
            <View key={it.id} style={styles.itemCard} testID={`ac-item-${idx}`}>
              <View style={styles.itemHead}>
                <Text style={styles.itemNum}>#{idx + 1}</Text>
                {items.length > 1 && (
                  <Pressable onPress={() => removeItem(it.id)} testID={`ac-rm-${idx}`} style={styles.rmBtn}>
                    <Ionicons name="close" size={14} color="#fff" />
                  </Pressable>
                )}
              </View>
              <TextInput
                testID={`ac-prompt-${idx}`}
                value={it.prompt}
                onChangeText={(v) => updateItem(it.id, { prompt: v })}
                placeholder="e.g. Is the freezer clean?"
                placeholderTextColor="#9CA3AF"
                style={styles.input}
              />
              <View style={styles.segRow}>
                {(["boolean", "numeric", "text"] as const).map((t) => (
                  <Pressable key={t} testID={`ac-type-${idx}-${t}`}
                    onPress={() => updateItem(it.id, { input_type: t })}
                    style={[styles.seg, it.input_type === t && styles.segActive]}>
                    <Text style={[styles.segText, it.input_type === t && styles.segTextActive]}>{t.toUpperCase()}</Text>
                  </Pressable>
                ))}
              </View>
              {it.input_type === "numeric" && (
                <TextInput
                  testID={`ac-unit-${idx}`}
                  value={it.numeric_unit || ""}
                  onChangeText={(v) => updateItem(it.id, { numeric_unit: v })}
                  placeholder="Unit (optional) — e.g. °C, ₹"
                  placeholderTextColor="#9CA3AF"
                  style={[styles.input, { marginTop: 6 }]}
                />
              )}
            </View>
          ))}

          <Pressable testID="ac-add" onPress={addItem} style={styles.addBtn}>
            <Ionicons name="add-circle-outline" size={18} color={theme.colors.brand} />
            <Text style={styles.addText}>ADD ITEM</Text>
          </Pressable>

          {msg && (
            <View style={[styles.msg, msg.type === "ok" ? styles.msgOk : styles.msgErr]}>
              <Text style={styles.msgText}>{msg.text}</Text>
            </View>
          )}

          <Pressable testID="ac-submit" onPress={submit} disabled={busy} style={[styles.submit, busy && { opacity: 0.5 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>CREATE</Text>}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: "row", alignItems: "center", padding: theme.spacing.md, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  hBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 16, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface, textAlign: "center" },
  sectionTitle: { fontSize: 12, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurfaceSecondary, marginTop: theme.spacing.md, marginBottom: theme.spacing.sm, borderBottomWidth: 2, borderColor: theme.colors.borderStrong, paddingBottom: 4 },
  empty: { fontSize: 12, fontWeight: "700", color: theme.colors.onSurfaceSecondary, padding: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  rowName: { fontSize: 14, fontWeight: "900", color: theme.colors.onSurface },
  rowMeta: { fontSize: 11, fontWeight: "700", color: theme.colors.brand, marginTop: 2 },
  rowSub: { fontSize: 10, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 2 },
  delBtn: { padding: 8, backgroundColor: theme.colors.error },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginTop: theme.spacing.md, marginBottom: 6 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, fontSize: 14, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surfaceCard },
  opt: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 10, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  optActive: { backgroundColor: theme.colors.brandTint },
  optText: { fontSize: 13, color: theme.colors.onSurface, fontWeight: "700" },
  itemCard: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 10, marginBottom: 8, backgroundColor: theme.colors.surfaceCard },
  itemHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  itemNum: { fontSize: 11, fontWeight: "900", color: theme.colors.brand, letterSpacing: 1 },
  rmBtn: { padding: 4, backgroundColor: theme.colors.error },
  segRow: { flexDirection: "row", marginTop: 6 },
  seg: { flex: 1, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingVertical: 8, alignItems: "center", marginRight: -2, backgroundColor: theme.colors.surface },
  segActive: { backgroundColor: theme.colors.surfaceInverse },
  segText: { fontSize: 10, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  segTextActive: { color: "#fff" },
  addBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 6, paddingVertical: 12, borderWidth: 2, borderColor: theme.colors.brand, backgroundColor: theme.colors.brandTint, borderStyle: "dashed" as const },
  addText: { color: theme.colors.brand, fontWeight: "900", letterSpacing: 1, fontSize: 12 },
  msg: { marginTop: theme.spacing.lg, padding: 12, borderWidth: 2 },
  msgOk: { backgroundColor: theme.colors.success, borderColor: theme.colors.borderStrong },
  msgErr: { backgroundColor: theme.colors.error, borderColor: theme.colors.borderStrong },
  msgText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  submit: { marginTop: theme.spacing.xl, backgroundColor: theme.colors.brand, paddingVertical: 18, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  submitText: { color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 1.5 },
});
