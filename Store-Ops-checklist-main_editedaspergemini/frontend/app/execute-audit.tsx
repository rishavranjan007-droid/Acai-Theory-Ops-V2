// Execute a custom audit checklist (boolean / numeric / text items)
import React, { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TextInput, Pressable, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";

type AItem = { id: string; prompt: string; input_type: "boolean" | "numeric" | "text"; numeric_unit?: string | null };
type Store = { id: string; name: string };
type Resp = { item_id: string; value: any; note?: string };

export default function ExecuteAudit() {
  const { auditChecklistId } = useLocalSearchParams<{ auditChecklistId: string }>();
  const { token } = useAuth();
  const router = useRouter();
  const [doc, setDoc] = useState<any | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState("");
  const [responses, setResponses] = useState<Record<string, Resp>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [dr, sr] = await Promise.all([
      apiFetch(`/audit-checklists/${auditChecklistId}`, token).then((r) => r.json()),
      apiFetch("/stores", token).then((r) => r.json()),
    ]);
    setDoc(dr);
    const allowed = dr?.store_ids?.length ? sr.filter((x: Store) => dr.store_ids.includes(x.id)) : sr;
    setStores(allowed);
    if (allowed?.[0]) setStoreId(allowed[0].id);
  }, [auditChecklistId, token]);

  useEffect(() => { load(); }, [load]);

  const setResp = (id: string, patch: Partial<Resp>) =>
    setResponses((p) => ({ ...p, [id]: { ...(p[id] || { item_id: id, value: null }), ...patch } }));

  const submit = async () => {
    setMsg(null);
    const items: AItem[] = doc?.items || [];
    const answered = items.filter((it) => {
      const r = responses[it.id];
      if (!r || r.value === null || r.value === undefined || r.value === "") return false;
      return true;
    });
    if (answered.length === 0) return setMsg({ type: "err", text: "Answer at least one item" });
    setBusy(true);
    let lat = 0, lng = 0;
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === "granted") {
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        lat = loc.coords.latitude; lng = loc.coords.longitude;
      }
    } catch {}
    try {
      const r = await apiFetch("/audit-checklists/submit", token, {
        method: "POST",
        body: JSON.stringify({
          audit_checklist_id: auditChecklistId,
          store_id: storeId,
          latitude: lat, longitude: lng,
          responses: answered.map((it) => ({
            item_id: it.id,
            value: responses[it.id].value,
            note: responses[it.id].note || null,
          })),
        }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Failed"); }
      setMsg({ type: "ok", text: "AUDIT SUBMITTED" });
      setTimeout(() => router.back(), 700);
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
    finally { setBusy(false); }
  };

  if (!doc) {
    return <SafeAreaView style={styles.safe}><ActivityIndicator color={theme.colors.brand} style={{ marginTop: 50 }} /></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable testID="ea-back" onPress={() => router.back()} style={styles.hBtn}>
          <Ionicons name="close" size={22} color={theme.colors.onSurface} />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>{doc.name}</Text>
        <View style={{ width: 40 }} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">

          <Text style={styles.label}>STORE</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {stores.map((s) => (
              <Pressable key={s.id} testID={`ea-store-${s.id}`} onPress={() => setStoreId(s.id)}
                style={[styles.chip, storeId === s.id && styles.chipActive]}>
                <Text style={[styles.chipText, storeId === s.id && { color: "#fff" }]}>{s.name}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {(doc.items as AItem[]).map((it, idx) => {
            const r = responses[it.id] || { item_id: it.id, value: null };
            return (
              <View key={it.id} style={styles.card} testID={`ea-item-${idx}`}>
                <Text style={styles.prompt}>{idx + 1}. {it.prompt}</Text>
                {it.input_type === "boolean" ? (
                  <View style={styles.ynRow}>
                    <Pressable testID={`ea-yes-${idx}`} onPress={() => setResp(it.id, { value: true })}
                      style={[styles.yn, styles.yes, r.value === true && styles.yesOn]}>
                      <Ionicons name="checkmark-circle" size={20} color={r.value === true ? "#fff" : theme.colors.success} />
                      <Text style={[styles.ynLabel, r.value === true && { color: "#fff" }]}>YES</Text>
                    </Pressable>
                    <Pressable testID={`ea-no-${idx}`} onPress={() => setResp(it.id, { value: false })}
                      style={[styles.yn, styles.no, r.value === false && styles.noOn]}>
                      <Ionicons name="close-circle" size={20} color={r.value === false ? "#fff" : theme.colors.error} />
                      <Text style={[styles.ynLabel, r.value === false && { color: "#fff" }]}>NO</Text>
                    </Pressable>
                  </View>
                ) : it.input_type === "numeric" ? (
                  <View style={styles.numWrap}>
                    <TextInput testID={`ea-num-${idx}`}
                      value={r.value === null || r.value === undefined ? "" : String(r.value)}
                      onChangeText={(v) => setResp(it.id, { value: v === "" ? null : Number(v.replace(/[^0-9.\-]/g, "")) })}
                      placeholder="0" placeholderTextColor="#9CA3AF"
                      keyboardType="numeric" style={styles.numInput} />
                    {it.numeric_unit ? <Text style={styles.numUnit}>{it.numeric_unit}</Text> : null}
                  </View>
                ) : (
                  <TextInput testID={`ea-text-${idx}`}
                    value={r.value || ""} onChangeText={(v) => setResp(it.id, { value: v })}
                    placeholder="Type observation..." placeholderTextColor="#9CA3AF"
                    multiline numberOfLines={3} style={styles.textArea} />
                )}
              </View>
            );
          })}

          {msg && (
            <View style={[styles.msg, msg.type === "ok" ? styles.msgOk : styles.msgErr]}>
              <Text style={styles.msgText}>{msg.text}</Text>
            </View>
          )}

          <Pressable testID="ea-submit" onPress={submit} disabled={busy} style={[styles.submit, busy && { opacity: 0.5 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>SUBMIT AUDIT</Text>}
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
  title: { flex: 1, fontSize: 14, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface, textAlign: "center" },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginBottom: 6, marginTop: 6 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard },
  chipActive: { backgroundColor: theme.colors.surfaceInverse, borderColor: theme.colors.surfaceInverse },
  chipText: { fontSize: 12, fontWeight: "800", color: theme.colors.onSurface },
  card: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginTop: theme.spacing.md, backgroundColor: theme.colors.surfaceCard },
  prompt: { fontSize: 14, fontWeight: "900", color: theme.colors.onSurface, marginBottom: 10 },
  ynRow: { flexDirection: "row", gap: 8 },
  yn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12, borderWidth: 2, borderColor: theme.colors.borderStrong },
  yes: { backgroundColor: "#E8F5E9" }, yesOn: { backgroundColor: theme.colors.success, borderColor: theme.colors.success },
  no: { backgroundColor: "#FFEBEE" }, noOn: { backgroundColor: theme.colors.error, borderColor: theme.colors.error },
  ynLabel: { fontSize: 12, fontWeight: "900", color: theme.colors.onSurface, letterSpacing: 1 },
  numWrap: { flexDirection: "row", alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surface },
  numInput: { flex: 1, fontSize: 22, fontWeight: "900", color: theme.colors.onSurface, padding: 12, textAlign: "center" },
  numUnit: { fontSize: 16, fontWeight: "900", color: theme.colors.brand, paddingRight: 12 },
  textArea: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, minHeight: 80, fontSize: 13, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surface, textAlignVertical: "top" },
  msg: { marginTop: theme.spacing.lg, padding: 12, borderWidth: 2 },
  msgOk: { backgroundColor: theme.colors.success, borderColor: theme.colors.borderStrong },
  msgErr: { backgroundColor: theme.colors.error, borderColor: theme.colors.borderStrong },
  msgText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  submit: { marginTop: theme.spacing.xl, backgroundColor: theme.colors.brand, paddingVertical: 18, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  submitText: { color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 1.5 },
});
