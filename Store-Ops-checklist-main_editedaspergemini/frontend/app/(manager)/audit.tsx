// Manager Audit hub: 4 modes - Spot Audit, Reconciliation, Custom Audits, History
import React, { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";

type Store = { id: string; name: string };
type Checklist = { id: string; name: string; store_id: string };
type Task = { id: string; title_en: string };
type ItemResult = { task_id: string; result: "ok" | "fail" | null; note: string };
type Mode = "spot" | "recon" | "custom" | "history";

export default function AuditHub() {
  const { token, user } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("spot");
  const isOwner = user?.role === "owner";

  // shared
  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState("");

  // SPOT
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [checklistId, setChecklistId] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [items, setItems] = useState<Record<string, ItemResult>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // RECONCILIATION
  const [reconDate, setReconDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reconData, setReconData] = useState<any[]>([]);

  // CUSTOM
  const [auditChecklists, setAuditChecklists] = useState<any[]>([]);

  // HISTORY
  const [feed, setFeed] = useState<any[]>([]);

  const loadStores = useCallback(async () => {
    const r = await apiFetch("/stores", token);
    const d = await r.json();
    setStores(d || []);
    if (d?.[0] && !storeId) setStoreId(d[0].id);
  }, [token, storeId]);

  const loadSpot = useCallback(async () => {
    if (!storeId) return;
    const r = await apiFetch(`/manager/checklists?store_id=${storeId}`, token);
    const d = await r.json();
    setChecklists(Array.isArray(d) ? d : []);
    setChecklistId(d?.[0]?.id || "");
  }, [token, storeId]);

  const loadSpotTasks = useCallback(async () => {
    if (!checklistId) { setTasks([]); return; }
    setLoading(true);
    try {
      const r = await apiFetch(`/manager/audit/checklist-tasks?checklist_id=${checklistId}`, token);
      const d = await r.json();
      const ts = (d.tasks || []) as Task[];
      setTasks(ts);
      const seed: Record<string, ItemResult> = {};
      ts.forEach((t) => { seed[t.id] = { task_id: t.id, result: null, note: "" }; });
      setItems(seed);
    } finally { setLoading(false); }
  }, [token, checklistId]);

  const loadRecon = useCallback(async () => {
    if (!storeId || !reconDate) return;
    try {
      const r = await apiFetch(`/manager/reconciliation?store_id=${storeId}&date=${reconDate}`, token);
      const d = await r.json();
      setReconData(d.rows || []);
    } catch (e) { console.warn(e); }
  }, [token, storeId, reconDate]);

  const loadCustom = useCallback(async () => {
    const r = await apiFetch("/audit-checklists", token);
    const d = await r.json();
    setAuditChecklists(Array.isArray(d) ? d : []);
  }, [token]);

  const loadHistory = useCallback(async () => {
    const url = isOwner ? "/audits/all" : `/audits/all`;
    const r = await apiFetch(url, token);
    const d = await r.json();
    setFeed(Array.isArray(d) ? d : []);
  }, [token, isOwner]);

  useEffect(() => { loadStores(); }, [loadStores]);
  useEffect(() => { if (mode === "spot") loadSpot(); }, [loadSpot, mode]);
  useEffect(() => { if (mode === "spot") loadSpotTasks(); }, [loadSpotTasks, mode]);
  useEffect(() => { if (mode === "recon") loadRecon(); }, [loadRecon, mode]);
  useEffect(() => { if (mode === "custom") loadCustom(); }, [loadCustom, mode]);
  useEffect(() => { if (mode === "history") loadHistory(); }, [loadHistory, mode]);
  
  useFocusEffect(useCallback(() => { 
    if (mode === "history") loadHistory(); 
    if (mode === "custom") loadCustom(); 
    if (mode === "recon") loadRecon();
  }, [mode, loadHistory, loadCustom, loadRecon]));

  const setItem = (taskId: string, patch: Partial<ItemResult>) => {
    setItems((p) => ({ ...p, [taskId]: { ...(p[taskId] || { task_id: taskId, result: null, note: "" }), ...patch } }));
  };

  const submitSpot = async () => {
    setMsg(null);
    const answered = Object.values(items).filter((x) => x.result !== null);
    if (answered.length === 0) return setMsg({ type: "err", text: "Mark at least one task" });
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
      const r = await apiFetch("/manager/audit/submit", token, {
        method: "POST",
        body: JSON.stringify({
          store_id: storeId, checklist_id: checklistId,
          latitude: lat, longitude: lng,
          items: answered.map((x) => ({ task_id: x.task_id, result: x.result, note: x.note || null })),
        }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Failed"); }
      setMsg({ type: "ok", text: "AUDIT SUBMITTED" });
      loadSpotTasks();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
    finally { setBusy(false); }
  };

  const formatTs = (iso?: string) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return `${d.toLocaleDateString()} · ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.title}>AUDIT HUB</Text>
        <Pressable testID="open-manage-audits" onPress={() => router.push("/manage-audit-checklists")} style={styles.headBtn}>
          <Ionicons name="construct-outline" size={16} color={theme.colors.brand} />
        </Pressable>
      </View>
      <View style={styles.tabRow}>
        {(["spot", "recon", "custom", "history"] as Mode[]).map((m) => (
          <Pressable key={m} testID={`au-mode-${m}`} onPress={() => setMode(m)}
            style={[styles.tab, mode === m && styles.tabOn]}>
            <Text style={[styles.tabText, mode === m && styles.tabTextOn]}>
              {m === "spot" ? "SPOT" : m === "recon" ? "RECON" : m === "custom" ? "CUSTOM" : "HISTORY"}
            </Text>
          </Pressable>
        ))}
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">

          {/* STORE selector — used by spot + recon + history filter */}
          {(mode === "spot" || mode === "history" || mode === "recon") && (
            <>
              <Text style={styles.label}>STORE</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {stores.map((s) => (
                  <Pressable key={s.id} testID={`au-store-${s.id}`} onPress={() => setStoreId(s.id)}
                    style={[styles.chip, storeId === s.id && styles.chipActive]}>
                    <Text style={[styles.chipText, storeId === s.id && { color: "#fff" }]}>{s.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </>
          )}

          {mode === "recon" && (
            <>
              <Text style={[styles.label, { marginTop: 16 }]}>AUDIT DATE (YYYY-MM-DD)</Text>
              <TextInput 
                value={reconDate} 
                onChangeText={setReconDate} 
                onBlur={loadRecon} 
                style={styles.input} 
                placeholder="2026-06-25"
                placeholderTextColor="#9CA3AF"
              />
              <Text style={[styles.label, { marginTop: 16 }]}>LEDGER RESULTS</Text>
              {reconData.length === 0 ? (
                <Text style={styles.empty}>No reconciliation data found for this date.</Text>
              ) : reconData.map((row, idx) => (
                <View key={idx} style={[styles.taskCard, row.conflict && { borderColor: theme.colors.error, backgroundColor: '#FFEBEE' }]}>
                  <Text style={styles.taskTitle}>{row.task_title}</Text>
                  <Text style={styles.rowMeta}>Staff Logged: {row.staff_status.toUpperCase()} {row.staff_value ? `(${row.staff_value})` : ""}</Text>
                  <Text style={styles.rowMeta}>Manager Audit: {row.audit_status.toUpperCase()}</Text>
                  {row.conflict && <Text style={[styles.hint, { color: theme.colors.error, marginTop: 8 }]}>⚠️ CONFLICT DETECTED</Text>}
                </View>
              ))}
            </>
          )}

          {mode === "spot" && (
            <>
              <Text style={styles.label}>CHECKLIST</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {checklists.map((c) => (
                  <Pressable key={c.id} testID={`au-cl-${c.id}`} onPress={() => setChecklistId(c.id)}
                    style={[styles.chip, checklistId === c.id && styles.chipActive]}>
                    <Text style={[styles.chipText, checklistId === c.id && { color: "#fff" }]}>{c.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>

              {loading ? <ActivityIndicator color={theme.colors.brand} style={{ marginTop: 12 }} /> : tasks.map((task) => {
                const it = items[task.id] || { task_id: task.id, result: null, note: "" };
                const failing = it.result === "fail";
                return (
                  <View key={task.id} style={styles.taskCard} testID={`au-task-${task.id}`}>
                    <Text style={styles.taskTitle}>{task.title_en}</Text>
                    <View style={styles.btnRow}>
                      <Pressable testID={`au-ok-${task.id}`} onPress={() => setItem(task.id, { result: "ok" })}
                        style={[styles.okBtn, it.result === "ok" && styles.okBtnOn]}>
                        <Ionicons name="checkmark-circle" size={18} color={it.result === "ok" ? "#fff" : theme.colors.success} />
                        <Text style={[styles.btnText, it.result === "ok" && { color: "#fff" }]}>OK</Text>
                      </Pressable>
                      <Pressable testID={`au-fail-${task.id}`} onPress={() => setItem(task.id, { result: "fail" })}
                        style={[styles.failBtn, it.result === "fail" && styles.failBtnOn]}>
                        <Ionicons name="close-circle" size={18} color={it.result === "fail" ? "#fff" : theme.colors.error} />
                        <Text style={[styles.btnText, it.result === "fail" && { color: "#fff" }]}>FAIL</Text>
                      </Pressable>
                    </View>
                    {failing && (
                      <TextInput testID={`au-note-${task.id}`}
                        value={it.note} onChangeText={(v) => setItem(task.id, { note: v })}
                        placeholder="Add observation (optional)" placeholderTextColor="#9CA3AF" style={styles.note} />
                    )}
                  </View>
                );
              })}
              {tasks.length > 0 && (
                <Pressable testID="au-spot-submit" onPress={submitSpot} disabled={busy} style={[styles.submit, busy && { opacity: 0.5 }]}>
                  {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>SUBMIT SPOT AUDIT</Text>}
                </Pressable>
              )}
            </>
          )}

          {mode === "custom" && (
            <>
              <Text style={styles.label}>SELECT AUDIT CHECKLIST</Text>
              {auditChecklists.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Ionicons name="clipboard-outline" size={32} color={theme.colors.onSurfaceSecondary} />
                  <Text style={styles.empty}>No custom audit checklists yet.</Text>
                  <Pressable testID="cu-create" onPress={() => router.push("/manage-audit-checklists")} style={styles.createBtn}>
                    <Text style={styles.createBtnText}>+ CREATE ONE</Text>
                  </Pressable>
                </View>
              ) : auditChecklists.map((c) => (
                <Pressable key={c.id} testID={`cu-pick-${c.id}`}
                  onPress={() => router.push({ pathname: "/execute-audit", params: { auditChecklistId: c.id } })}
                  style={styles.customRow}>
                  <View style={[styles.tagBox, { backgroundColor: theme.colors.brand }]}>
                    <Ionicons name="clipboard" size={14} color="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowName}>{c.name}</Text>
                    <Text style={styles.rowMeta}>{(c.items || []).length} items · {c.store_ids?.length ? c.store_ids.length + " stores" : "ALL"}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.colors.brand} />
                </Pressable>
              ))}
            </>
          )}

          {mode === "history" && (
            <>
              <Text style={[styles.label, { marginTop: 16 }]}>ALL AUDITS · TIMESTAMPED FEED ({feed.length})</Text>
              {feed.filter((f) => !storeId || f.store_id === storeId).length === 0 ? (
                <Text style={styles.empty}>No audits performed yet.</Text>
              ) : feed.filter((f) => !storeId || f.store_id === storeId).map((a) => {
                const sName = stores.find((s) => s.id === a.store_id)?.name || a.store_id;
                return (
                  <View key={a.id} style={styles.histRow} testID={`hist-${a.id}`}>
                    <View style={[styles.tagBox, { backgroundColor: a.kind === "standalone" ? theme.colors.brand : theme.colors.accent }]}>
                      <Ionicons name={a.kind === "standalone" ? "clipboard" : "shield-checkmark"} size={14} color="#fff" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowName} numberOfLines={1}>{a.name}</Text>
                      <Text style={styles.rowMeta}>{sName} · {a.item_count} items</Text>
                      <Text style={styles.tsLine}>{formatTs(a.created_at)} · by {a.auditor_name} ({(a.auditor_role || "").toUpperCase()})</Text>
                    </View>
                    <View style={[styles.fence, !a.inside_geofence && { backgroundColor: theme.colors.warning }]}>
                      <Ionicons name={a.inside_geofence ? "location" : "warning"} size={11} color="#fff" />
                    </View>
                  </View>
                );
              })}
            </>
          )}

          {msg && (
            <View style={[styles.msg, msg.type === "ok" ? styles.msgOk : styles.msgErr]}>
              <Text style={styles.msgText}>{msg.text}</Text>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: "row", alignItems: "center", padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong, gap: 12 },
  title: { flex: 1, fontSize: 18, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  headBtn: { padding: 10, borderWidth: 2, borderColor: theme.colors.brand, backgroundColor: theme.colors.brandTint },
  tabRow: { flexDirection: "row", borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  tab: { flex: 1, paddingVertical: 12, alignItems: "center", borderRightWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard },
  tabOn: { backgroundColor: theme.colors.surfaceInverse },
  tabText: { fontSize: 10, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  tabTextOn: { color: "#fff" },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginTop: theme.spacing.md, marginBottom: 6 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, fontSize: 14, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surfaceCard },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard },
  chipActive: { backgroundColor: theme.colors.surfaceInverse, borderColor: theme.colors.surfaceInverse },
  chipText: { fontSize: 12, fontWeight: "800", color: theme.colors.onSurface },
  taskCard: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  taskTitle: { fontSize: 14, fontWeight: "900", color: theme.colors.onSurface, marginBottom: 8 },
  btnRow: { flexDirection: "row", gap: 8 },
  okBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 10, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: "#E8F5E9" },
  okBtnOn: { backgroundColor: theme.colors.success, borderColor: theme.colors.success },
  failBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 10, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: "#FFEBEE" },
  failBtnOn: { backgroundColor: theme.colors.error, borderColor: theme.colors.error },
  btnText: { fontSize: 12, fontWeight: "900", color: theme.colors.onSurface, letterSpacing: 1 },
  note: { marginTop: 8, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 10, fontSize: 13, color: theme.colors.onSurface, fontWeight: "600", backgroundColor: theme.colors.surface },
  submit: { marginTop: theme.spacing.xl, backgroundColor: theme.colors.brand, paddingVertical: 18, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  submitText: { color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 1.5 },
  customRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  rowName: { fontSize: 13, fontWeight: "900", color: theme.colors.onSurface },
  rowMeta: { fontSize: 11, fontWeight: "700", color: theme.colors.brand, marginTop: 2 },
  tsLine: { fontSize: 10, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 4 },
  tagBox: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  emptyBox: { alignItems: "center", padding: theme.spacing.xl, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard },
  empty: { fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 8, fontSize: 12 },
  createBtn: { marginTop: 16, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 2, borderColor: theme.colors.brand, backgroundColor: theme.colors.brand },
  createBtnText: { color: "#fff", fontWeight: "900", letterSpacing: 1, fontSize: 12 },
  histRow: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  fence: { width: 24, height: 24, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.success },
  msg: { marginTop: theme.spacing.lg, padding: 12, borderWidth: 2 },
  msgOk: { backgroundColor: theme.colors.success, borderColor: theme.colors.borderStrong },
  msgErr: { backgroundColor: theme.colors.error, borderColor: theme.colors.borderStrong },
  msgText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  hint: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5 },
});