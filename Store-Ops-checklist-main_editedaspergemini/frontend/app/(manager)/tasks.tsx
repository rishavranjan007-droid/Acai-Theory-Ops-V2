import React, { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TextInput, Pressable,
  KeyboardAvoidingView, Platform, ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";
import { TimePicker, formatTime12 } from "@/src/components/TimePicker";
import { EditEntityModal, FieldDef } from "@/src/components/EditEntityModal";

type Store = { id: string; name: string };
type Checklist = { id: string; name: string; store_id: string };

export default function CreateTask() {
  const { token } = useAuth();
  const [stores, setStores] = useState<Store[]>([]);
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [storeId, setStoreId] = useState<string>("");
  const [checklistId, setChecklistId] = useState<string>("");
  const [newChecklist, setNewChecklist] = useState("");

  const [titleEn, setTitleEn] = useState("");
  const [titleLocal, setTitleLocal] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("12:00");
  const [mustPhoto, setMustPhoto] = useState(true);
  const [taskType, setTaskType] = useState<"photo" | "boolean" | "numeric">("photo");
  const [numericUnit, setNumericUnit] = useState("");
  const [busy, setBusy] = useState(false);
  const [creatingCl, setCreatingCl] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [existingTasks, setExistingTasks] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);

  const loadExisting = useCallback(async () => {
    if (!checklistId) { setExistingTasks([]); return; }
    const r = await apiFetch(`/manager/tasks?checklist_id=${checklistId}`, token);
    const d = await r.json();
    setExistingTasks(Array.isArray(d) ? d : []);
  }, [token, checklistId]);

  const loadStores = useCallback(async () => {
    const r = await apiFetch("/stores", token);
    const d = await r.json();
    setStores(d || []);
    if (d?.[0] && !storeId) setStoreId(d[0].id);
  }, [token, storeId]);

  const loadChecklists = useCallback(async () => {
    if (!storeId) return;
    const r = await apiFetch(`/manager/checklists?store_id=${storeId}`, token);
    const d = await r.json();
    setChecklists(Array.isArray(d) ? d : []);
    if (d?.[0]) setChecklistId(d[0].id); else setChecklistId("");
  }, [token, storeId]);

  useEffect(() => { loadStores(); }, [loadStores]);
  useEffect(() => { loadChecklists(); }, [loadChecklists]);
  useEffect(() => { loadExisting(); }, [loadExisting]);

  const editFields: FieldDef[] = [
    { key: "title_en", label: "TITLE (ENGLISH)", type: "text" },
    { key: "title_local", label: "LOCAL TITLE (OPTIONAL)", type: "text" },
    { key: "start_time", label: "START TIME", type: "time" },
    { key: "end_time", label: "END TIME", type: "time" },
    { key: "mandatory_photo", label: "MANDATORY PHOTO", type: "bool" },
    { key: "active", label: "ACTIVE", type: "bool" },
  ];

  const saveTask = async (next: Record<string, any>) => {
    if (!editing) return;
    const r = await apiFetch(`/manager/tasks/${editing.id}`, token, {
      method: "PATCH",
      body: JSON.stringify({
        title_en: next.title_en,
        title_local: next.title_local || null,
        start_time: next.start_time,
        end_time: next.end_time,
        mandatory_photo: next.mandatory_photo,
        active: next.active,
      }),
    });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Update failed"); }
    setEditing(null);
    await loadExisting();
  };

  const createChecklist = async () => {
    if (!newChecklist.trim() || !storeId) return;
    setCreatingCl(true);
    try {
      const r = await apiFetch("/manager/checklists", token, {
        method: "POST",
        body: JSON.stringify({ name: newChecklist.trim(), store_id: storeId }),
      });
      const d = await r.json();
      if (r.ok) { setNewChecklist(""); setChecklists((cs) => [...cs, d]); setChecklistId(d.id); }
    } finally { setCreatingCl(false); }
  };

  const submit = async () => {
    setMsg(null);
    if (!titleEn || !storeId || !checklistId) {
      setMsg({ type: "err", text: "Title, store, and checklist required" }); return;
    }
    if (startTime === endTime) {
      setMsg({ type: "err", text: "Start and end time cannot be equal" }); return;
    }
    setBusy(true);
    try {
      const r = await apiFetch("/manager/tasks", token, {
        method: "POST",
        body: JSON.stringify({
          checklist_id: checklistId,
          title_en: titleEn, title_local: titleLocal || null,
          description_en: "", description_local: null,
          start_time: startTime, end_time: endTime,
          store_id: storeId, mandatory_photo: taskType === "photo" ? mustPhoto : false,
          task_type: taskType,
          numeric_unit: taskType === "numeric" ? (numericUnit || null) : null,
        }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.detail || "Create failed");
      }
      setMsg({ type: "ok", text: "TASK CREATED" });
      setTitleEn(""); setTitleLocal("");
      await loadExisting();
    } catch (err: any) {
      setMsg({ type: "err", text: err.message });
    } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}><Text style={styles.title}>CREATE TASK</Text></View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">

          <Text style={styles.label}>STORE</Text>
          <View style={{ gap: 6 }}>
            {stores.map((s) => (
              <Pressable key={s.id} testID={`select-store-${s.id}`} onPress={() => setStoreId(s.id)}
                style={[styles.opt, storeId === s.id && styles.optActive]}>
                <Ionicons name={storeId === s.id ? "radio-button-on" : "radio-button-off"} size={20} color={storeId === s.id ? theme.colors.brand : theme.colors.onSurface} />
                <Text style={[styles.optText, storeId === s.id && { fontWeight: "900" }]}>{s.name}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>CHECKLIST</Text>
          <View style={{ gap: 6 }}>
            {checklists.map((c) => (
              <Pressable key={c.id} testID={`select-checklist-${c.id}`} onPress={() => setChecklistId(c.id)}
                style={[styles.opt, checklistId === c.id && styles.optActive]}>
                <Ionicons name={checklistId === c.id ? "radio-button-on" : "radio-button-off"} size={20} color={checklistId === c.id ? theme.colors.brand : theme.colors.onSurface} />
                <Text style={[styles.optText, checklistId === c.id && { fontWeight: "900" }]}>{c.name}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.newClRow}>
            <TextInput testID="new-checklist-name" value={newChecklist} onChangeText={setNewChecklist}
              placeholder="+ New checklist name" style={[styles.input, { flex: 1 }]} placeholderTextColor="#9CA3AF" />
            <Pressable testID="new-checklist-add" onPress={createChecklist}
              disabled={creatingCl || !newChecklist.trim()}
              style={[styles.addBtn, (creatingCl || !newChecklist.trim()) && { opacity: 0.4 }]}>
              {creatingCl ? <ActivityIndicator color="#fff" /> : <Ionicons name="add" size={20} color="#fff" />}
            </Pressable>
          </View>

          <Text style={styles.label}>TITLE (ENGLISH) *</Text>
          <TextInput testID="task-title-en" value={titleEn} onChangeText={setTitleEn}
            placeholder="Clean prep station" style={styles.input} placeholderTextColor="#9CA3AF" />

          <Text style={styles.label}>LOCAL TITLE (OPTIONAL)</Text>
          <TextInput testID="task-title-hi" value={titleLocal} onChangeText={setTitleLocal}
            placeholder="प्रेप स्टेशन साफ़ करें (optional)" style={styles.input} placeholderTextColor="#9CA3AF" />

          <View style={styles.timesRow}>
            <View style={{ flex: 1 }}>
              <TimePicker testID="task-start-time" label="START TIME" value={startTime} onChange={setStartTime} />
            </View>
            <View style={{ flex: 1 }}>
              <TimePicker testID="task-end-time" label="END TIME" value={endTime} onChange={setEndTime} />
            </View>
          </View>
          <Text style={styles.hint}>Tip: 11 PM → 1 AM wraps past midnight for closing tasks.</Text>

          <Pressable testID="toggle-mandatory-photo" onPress={() => setMustPhoto((v) => !v)} style={styles.checkRow}>
            <View style={[styles.checkBox, mustPhoto && styles.checkBoxOn]}>
              {mustPhoto && <Ionicons name="checkmark" size={18} color="#fff" />}
            </View>
            <Text style={styles.checkLabel}>MANDATORY PHOTO {taskType !== "photo" ? "(N/A)" : ""}</Text>
          </Pressable>

          <Text style={styles.label}>TASK TYPE</Text>
          <View style={styles.segRow}>
            {(["photo", "boolean", "numeric"] as const).map((tt) => (
              <Pressable key={tt} testID={`task-type-${tt}`} onPress={() => setTaskType(tt)}
                style={[styles.seg, taskType === tt && styles.segActive]}>
                <Text style={[styles.segText, taskType === tt && styles.segTextActive]}>{tt.toUpperCase()}</Text>
              </Pressable>
            ))}
          </View>
          {taskType === "numeric" && (
            <View style={{ marginTop: 6 }}>
              <Text style={styles.label}>UNIT (OPTIONAL)</Text>
              <TextInput testID="task-numeric-unit" value={numericUnit} onChangeText={setNumericUnit}
                placeholder="e.g. °C, ₹, kg"
                style={styles.input} placeholderTextColor="#9CA3AF" />
            </View>
          )}

          {msg && (
            <View style={[styles.msg, msg.type === "ok" ? styles.msgOk : styles.msgErr]}>
              <Text style={styles.msgText}>{msg.text}</Text>
            </View>
          )}

          <Pressable testID="create-task-submit" onPress={submit} disabled={busy} style={[styles.submit, busy && { opacity: 0.6 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>CREATE TASK</Text>}
          </Pressable>

          {existingTasks.length > 0 && (
            <>
              <Text style={[styles.label, { marginTop: 32, borderTopWidth: 2, borderColor: theme.colors.borderStrong, paddingTop: 16 }]}>
                EXISTING TASKS ({existingTasks.length})
              </Text>
              {existingTasks.map((t) => (
                <View key={t.id} style={styles.existRow} testID={`existing-task-${t.id}`}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.existTitle} numberOfLines={1}>{t.title_en}</Text>
                    <Text style={styles.existMeta}>
                      {formatTime12(t.start_time)} – {formatTime12(t.end_time)}
                      {t.mandatory_photo ? "  ·  PHOTO" : ""}
                      {!t.active ? "  ·  INACTIVE" : ""}
                    </Text>
                  </View>
                  <Pressable testID={`task-edit-${t.id}`} onPress={() => setEditing(t)} style={styles.editBtn}>
                    <Ionicons name="create-outline" size={18} color={theme.colors.brand} />
                  </Pressable>
                </View>
              ))}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <EditEntityModal
        visible={!!editing}
        title="EDIT TASK"
        initial={editing || {}}
        fields={editFields}
        onCancel={() => setEditing(null)}
        onSave={saveTask}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  title: { fontSize: 18, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginTop: theme.spacing.md, marginBottom: 6 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, fontSize: 14, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surfaceCard },
  opt: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, backgroundColor: theme.colors.surfaceCard },
  optActive: { backgroundColor: theme.colors.brandTint },
  optText: { fontSize: 14, color: theme.colors.onSurface, fontWeight: "700" },
  newClRow: { flexDirection: "row", marginTop: 6, gap: 6 },
  addBtn: { width: 48, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.brand, borderWidth: 2, borderColor: theme.colors.borderStrong },
  timesRow: { flexDirection: "row", gap: 12, marginTop: theme.spacing.md },
  hint: { fontSize: 11, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 8 },
  checkRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: theme.spacing.lg },
  checkBox: { width: 28, height: 28, borderWidth: 2, borderColor: theme.colors.borderStrong, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surfaceCard },
  checkBoxOn: { backgroundColor: theme.colors.brand, borderColor: theme.colors.brand },
  checkLabel: { fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  segRow: { flexDirection: "row" },
  seg: { flex: 1, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingVertical: 12, alignItems: "center", marginRight: -2, backgroundColor: theme.colors.surfaceCard },
  segActive: { backgroundColor: theme.colors.surfaceInverse },
  segText: { fontSize: 11, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  segTextActive: { color: "#fff" },
  msg: { marginTop: theme.spacing.lg, padding: 12, borderWidth: 2 },
  msgOk: { backgroundColor: theme.colors.success, borderColor: theme.colors.borderStrong },
  msgErr: { backgroundColor: theme.colors.error, borderColor: theme.colors.borderStrong },
  msgText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  submit: { marginTop: theme.spacing.xl, backgroundColor: theme.colors.brand, paddingVertical: 18, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  submitText: { color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 1.5 },
  existRow: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  existTitle: { fontSize: 13, fontWeight: "900", color: theme.colors.onSurface },
  existMeta: { fontSize: 11, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 2 },
  editBtn: { padding: 8, borderWidth: 2, borderColor: theme.colors.brand, backgroundColor: theme.colors.brandTint },
});
