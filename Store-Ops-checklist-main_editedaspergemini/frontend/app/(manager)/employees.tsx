import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TextInput, Pressable, KeyboardAvoidingView, Platform, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";
import { EditEntityModal, FieldDef } from "@/src/components/EditEntityModal";

const DESIGNATIONS = ["Store Partner", "Store Manager"] as const;
type Designation = typeof DESIGNATIONS[number];

export default function StaffLedger() {
  const { token } = useAuth();
  const [staff, setStaff] = useState<any[]>([]);
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+91");
  const [pin, setPin] = useState("");
  const [designation, setDesignation] = useState<Designation>("Store Partner");
  const [selectedStores, setSelectedStores] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [editing, setEditing] = useState<any | null>(null);

  const editFields: FieldDef[] = [
    { key: "name", label: "NAME", type: "text" },
    { key: "designation", label: "DESIGNATION", type: "chips",
      options: DESIGNATIONS.map((d) => ({ id: d, label: d.toUpperCase() })) },
    { key: "store_ids", label: "STORE ASSIGNMENT", type: "chips", multi: true,
      options: stores.map((s) => ({ id: s.id, label: s.name })) },
  ];

  const saveStaff = async (next: Record<string, any>) => {
    if (!editing) return;
    const r = await apiFetch(`/manager/staff/${editing.id}`, token, {
      method: "PATCH",
      body: JSON.stringify({ name: next.name, designation: next.designation, store_ids: next.store_ids }),
    });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Update failed"); }
    setEditing(null);
    await load();
  };

  const load = useCallback(async () => {
    try {
      const [sr, str] = await Promise.all([
        apiFetch("/manager/staff", token).then((r) => r.json()),
        apiFetch("/stores", token).then((r) => r.json()),
      ]);
      setStaff(sr || []); setStores(str || []);
    } catch (e) { console.warn(e); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggleStore = (sid: string) => {
    const next = new Set(selectedStores);
    if (next.has(sid)) next.delete(sid); else next.add(sid);
    setSelectedStores(next);
  };

  const submit = async () => {
    setMsg(null);
    if (!name.trim()) return setMsg({ type: "err", text: "Name required" });
    if (!/^\+?\d{10,15}$/.test(phone)) return setMsg({ type: "err", text: "Invalid phone (E.164)" });
    if (!/^\d{4}$/.test(pin)) return setMsg({ type: "err", text: "PIN must be 4 digits" });
    if (selectedStores.size === 0) return setMsg({ type: "err", text: "Assign at least one store" });

    setBusy(true);
    try {
      const r = await apiFetch("/manager/staff", token, {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(), phone, pin, designation,
          store_ids: Array.from(selectedStores),
        }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Create failed"); }
      setMsg({ type: "ok", text: "STAFF ADDED" });
      setName(""); setPhone("+91"); setPin(""); setSelectedStores(new Set());
      await load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
    finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}><Text style={styles.title}>STAFF LEDGER</Text></View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">

          <Text style={styles.sectionTitle}>EXISTING STAFF ({staff.length})</Text>
          {loading ? <ActivityIndicator color={theme.colors.brand} />
            : staff.length === 0 ? <Text style={styles.empty}>No staff yet.</Text>
            : staff.map((s) => {
              const storeNames = (s.store_ids || [])
                .map((id: string) => stores.find((x) => x.id === id)?.name).filter(Boolean).join(", ") || "—";
              return (
                <View key={s.id} style={styles.row} testID={`staff-row-${s.id}`}>
                  <View style={styles.avatar}><Text style={styles.avatarText}>{s.name[0]?.toUpperCase()}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowName}>{s.name}</Text>
                    <Text style={styles.rowMeta}>{s.phone} · {s.designation || "Staff"}</Text>
                    <Text style={styles.rowStores} numberOfLines={2}>{storeNames}</Text>
                  </View>
                  <Pressable testID={`staff-edit-${s.id}`} onPress={() => setEditing(s)} style={{ padding: 8, borderWidth: 2, borderColor: theme.colors.brand }}>
                    <Ionicons name="create-outline" size={16} color={theme.colors.brand} />
                  </Pressable>
                </View>
              );
            })}

          <Text style={styles.sectionTitle}>ADD NEW STAFF</Text>
          <Text style={styles.label}>NAME *</Text>
          <TextInput testID="staff-name" value={name} onChangeText={setName} placeholder="Full name" style={styles.input} placeholderTextColor="#9CA3AF" />
          <Text style={styles.label}>PHONE *</Text>
          <TextInput testID="staff-phone" value={phone} onChangeText={setPhone} placeholder="+919999900004" style={styles.input} placeholderTextColor="#9CA3AF" keyboardType="phone-pad" autoCapitalize="none" />
          <Text style={styles.label}>PIN (4 DIGITS) *</Text>
          <TextInput testID="staff-pin" value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, "").slice(0, 4))} placeholder="1234" style={styles.input} placeholderTextColor="#9CA3AF" keyboardType="number-pad" secureTextEntry maxLength={4} />

          <Text style={styles.label}>DESIGNATION *</Text>
          <View style={styles.segRow}>
            {DESIGNATIONS.map((d) => (
              <Pressable key={d} testID={`staff-des-${d.replace(/\s/g, "-").toLowerCase()}`} onPress={() => setDesignation(d)}
                style={[styles.seg, designation === d && styles.segActive]}>
                <Text style={[styles.segText, designation === d && styles.segTextActive]}>{d.toUpperCase()}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>STORE ASSIGNMENT (MULTI) *</Text>
          {stores.map((s) => {
            const on = selectedStores.has(s.id);
            return (
              <Pressable key={s.id} testID={`staff-assign-${s.id}`} onPress={() => toggleStore(s.id)}
                style={[styles.opt, on && styles.optActive]}>
                <Ionicons name={on ? "checkbox" : "square-outline"} size={20} color={on ? theme.colors.brand : theme.colors.onSurface} />
                <Text style={[styles.optText, on && { fontWeight: "900" }]}>{s.name}</Text>
              </Pressable>
            );
          })}

          {msg && (
            <View style={[styles.msg, msg.type === "ok" ? styles.msgOk : styles.msgErr]}>
              <Text style={styles.msgText}>{msg.text}</Text>
            </View>
          )}

          <Pressable testID="staff-submit" onPress={submit} disabled={busy} style={[styles.submit, busy && { opacity: 0.6 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>ADD STAFF</Text>}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      <EditEntityModal
        visible={!!editing}
        title="EDIT STAFF"
        initial={editing ? { name: editing.name, designation: editing.designation, store_ids: editing.store_ids || [] } : {}}
        fields={editFields}
        onCancel={() => setEditing(null)}
        onSave={saveStaff}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  title: { fontSize: 18, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  sectionTitle: { fontSize: 12, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurfaceSecondary, marginTop: theme.spacing.md, marginBottom: theme.spacing.sm, borderBottomWidth: 2, borderColor: theme.colors.borderStrong, paddingBottom: 4 },
  empty: { fontSize: 12, color: theme.colors.onSurfaceSecondary, fontWeight: "700", padding: theme.spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  avatar: { width: 40, height: 40, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.brand, alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#fff", fontSize: 16, fontWeight: "900" },
  rowName: { fontSize: 14, fontWeight: "900", color: theme.colors.onSurface },
  rowMeta: { fontSize: 11, color: theme.colors.onSurfaceSecondary, fontWeight: "700", marginTop: 2 },
  rowStores: { fontSize: 10, color: theme.colors.brand, fontWeight: "800", marginTop: 4 },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginTop: theme.spacing.md, marginBottom: 6 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, fontSize: 14, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surfaceCard },
  segRow: { flexDirection: "row" },
  seg: { flex: 1, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingVertical: 12, alignItems: "center", marginRight: -2, backgroundColor: theme.colors.surfaceCard },
  segActive: { backgroundColor: theme.colors.surfaceInverse },
  segText: { fontSize: 11, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  segTextActive: { color: "#fff" },
  opt: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  optActive: { backgroundColor: theme.colors.brandTint },
  optText: { fontSize: 14, color: theme.colors.onSurface, fontWeight: "700" },
  msg: { marginTop: theme.spacing.lg, padding: 12, borderWidth: 2 },
  msgOk: { backgroundColor: theme.colors.success, borderColor: theme.colors.borderStrong },
  msgErr: { backgroundColor: theme.colors.error, borderColor: theme.colors.borderStrong },
  msgText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  submit: { marginTop: theme.spacing.xl, backgroundColor: theme.colors.brand, paddingVertical: 18, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  submitText: { color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 1.5 },
});
