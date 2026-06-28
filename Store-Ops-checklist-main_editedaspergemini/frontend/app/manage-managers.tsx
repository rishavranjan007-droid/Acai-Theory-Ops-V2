import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TextInput, Pressable, KeyboardAvoidingView, Platform, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";
import { EditEntityModal, FieldDef } from "@/src/components/EditEntityModal";

export default function ManageManagers() {
  const { token, user } = useAuth();
  const router = useRouter();
  const [managers, setManagers] = useState<any[]>([]);
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("+91");
  const [pin, setPin] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [editing, setEditing] = useState<any | null>(null);

  // Owner section
  const [owners, setOwners] = useState<any[]>([]);
  const [oName, setOName] = useState("");
  const [oPhone, setOPhone] = useState("+91");
  const [oPin, setOPin] = useState("");
  const [oBusy, setOBusy] = useState(false);
  const [oMsg, setOMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const submitOwner = async () => {
    setOMsg(null);
    if (!oName.trim()) return setOMsg({ type: "err", text: "Name required" });
    if (!/^\+?\d{10,15}$/.test(oPhone)) return setOMsg({ type: "err", text: "Invalid phone" });
    if (!/^\d{4}$/.test(oPin)) return setOMsg({ type: "err", text: "PIN must be 4 digits" });
    setOBusy(true);
    try {
      const r = await apiFetch("/owner/owners", token, {
        method: "POST",
        body: JSON.stringify({ name: oName.trim(), phone: oPhone, pin: oPin }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Failed"); }
      setOMsg({ type: "ok", text: "OWNER ADDED" });
      setOName(""); setOPhone("+91"); setOPin("");
      await load();
    } catch (e: any) { setOMsg({ type: "err", text: e.message }); }
    finally { setOBusy(false); }
  };

  const editFields: FieldDef[] = [
    { key: "name", label: "NAME", type: "text" },
    { key: "store_ids", label: "ASSIGNED STORES", type: "chips", multi: true,
      options: stores.map((s) => ({ id: s.id, label: s.name })) },
  ];

  const saveManager = async (next: Record<string, any>) => {
    if (!editing) return;
    const r = await apiFetch(`/owner/managers/${editing.id}`, token, {
      method: "PATCH",
      body: JSON.stringify({ name: next.name, store_ids: next.store_ids }),
    });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Update failed"); }
    setEditing(null);
    await load();
  };

  const load = useCallback(async () => {
    try {
      const [mr, sr, or_] = await Promise.all([
        apiFetch("/owner/managers", token).then((r) => r.json()),
        apiFetch("/stores", token).then((r) => r.json()),
        apiFetch("/owner/owners", token).then((r) => r.json()),
      ]);
      setManagers(Array.isArray(mr) ? mr : []); setStores(sr || []);
      setOwners(Array.isArray(or_) ? or_ : []);
    } catch (e) { console.warn(e); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => {
    if (user?.role !== "owner") { router.replace("/(manager)"); return; }
    load();
  }, [load, user, router]);

  const toggle = (id: string) => {
    const n = new Set(selected); if (n.has(id)) n.delete(id); else n.add(id);
    setSelected(n);
  };

  const submit = async () => {
    setMsg(null);
    if (!name.trim()) return setMsg({ type: "err", text: "Name required" });
    if (!/^\+?\d{10,15}$/.test(phone)) return setMsg({ type: "err", text: "Invalid phone (E.164)" });
    if (!/^\d{4}$/.test(pin)) return setMsg({ type: "err", text: "PIN must be 4 digits" });
    if (selected.size === 0) return setMsg({ type: "err", text: "Assign at least one store" });
    setBusy(true);
    try {
      const r = await apiFetch("/owner/managers", token, {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), phone, pin, store_ids: Array.from(selected) }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Failed"); }
      setMsg({ type: "ok", text: "MANAGER ADDED" });
      setName(""); setPhone("+91"); setPin(""); setSelected(new Set());
      await load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
    finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable testID="mgrs-back" onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={theme.colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>MANAGE MANAGERS</Text>
        <View style={{ width: 40 }} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">

          <Text style={styles.sectionTitle}>EXISTING OWNERS / SUPER USERS ({owners.length})</Text>
          {owners.map((o) => (
            <View key={o.id} style={styles.row} testID={`own-row-${o.id}`}>
              <View style={[styles.avatar, { backgroundColor: theme.colors.brand }]}><Text style={styles.avatarText}>★</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowName}>{o.name}</Text>
                <Text style={styles.rowMeta}>{o.phone}</Text>
                <Text style={styles.rowStores}>SUPER USER · OWNER</Text>
              </View>
            </View>
          ))}

          <Text style={styles.sectionTitle}>ADD NEW OWNER / SUPER USER</Text>
          <Text style={styles.label}>NAME *</Text>
          <TextInput testID="own-name" value={oName} onChangeText={setOName} placeholder="Full name" style={styles.input} placeholderTextColor="#9CA3AF" />
          <Text style={styles.label}>PHONE *</Text>
          <TextInput testID="own-phone" value={oPhone} onChangeText={setOPhone} placeholder="+919999900088" style={styles.input} placeholderTextColor="#9CA3AF" keyboardType="phone-pad" />
          <Text style={styles.label}>PIN *</Text>
          <TextInput testID="own-pin" value={oPin} onChangeText={(v) => setOPin(v.replace(/\D/g, "").slice(0, 4))} placeholder="1234" style={styles.input} placeholderTextColor="#9CA3AF" keyboardType="number-pad" secureTextEntry maxLength={4} />
          {oMsg && (
            <View style={[styles.msg, oMsg.type === "ok" ? styles.msgOk : styles.msgErr]}>
              <Text style={styles.msgText}>{oMsg.text}</Text>
            </View>
          )}
          <Pressable testID="own-submit" onPress={submitOwner} disabled={oBusy} style={[styles.submit, oBusy && { opacity: 0.6 }, { backgroundColor: theme.colors.accent }]}>
            {oBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>ADD OWNER</Text>}
          </Pressable>

          <Text style={styles.sectionTitle}>EXISTING MANAGERS ({managers.length})</Text>
          {loading ? <ActivityIndicator color={theme.colors.brand} />
            : managers.map((m) => {
              const sn = (m.store_ids || []).map((id: string) => stores.find((x) => x.id === id)?.name).filter(Boolean).join(", ") || "—";
              return (
                <View key={m.id} style={styles.row} testID={`mgr-row-${m.id}`}>
                  <View style={styles.avatar}><Text style={styles.avatarText}>{m.name[0]?.toUpperCase()}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowName}>{m.name}</Text>
                    <Text style={styles.rowMeta}>{m.phone}</Text>
                    <Text style={styles.rowStores}>{sn}</Text>
                  </View>
                  <Pressable testID={`mgr-edit-${m.id}`} onPress={() => setEditing(m)} style={{ padding: 8, borderWidth: 2, borderColor: theme.colors.brand }}>
                    <Ionicons name="create-outline" size={16} color={theme.colors.brand} />
                  </Pressable>
                </View>
              );
            })}

          <Text style={styles.sectionTitle}>ADD NEW MANAGER</Text>
          <Text style={styles.label}>NAME *</Text>
          <TextInput testID="mgr-name" value={name} onChangeText={setName} placeholder="Full name" style={styles.input} placeholderTextColor="#9CA3AF" />
          <Text style={styles.label}>PHONE *</Text>
          <TextInput testID="mgr-phone" value={phone} onChangeText={setPhone} placeholder="+919999900099" style={styles.input} placeholderTextColor="#9CA3AF" keyboardType="phone-pad" />
          <Text style={styles.label}>PIN *</Text>
          <TextInput testID="mgr-pin" value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, "").slice(0, 4))} placeholder="1234" style={styles.input} placeholderTextColor="#9CA3AF" keyboardType="number-pad" secureTextEntry maxLength={4} />

          <Text style={styles.label}>ASSIGN STORES *</Text>
          {stores.map((s) => {
            const on = selected.has(s.id);
            return (
              <Pressable key={s.id} testID={`mgr-assign-${s.id}`} onPress={() => toggle(s.id)}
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

          <Pressable testID="mgr-submit" onPress={submit} disabled={busy} style={[styles.submit, busy && { opacity: 0.6 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>ADD MANAGER</Text>}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      <EditEntityModal
        visible={!!editing}
        title="EDIT MANAGER"
        initial={editing ? { name: editing.name, store_ids: editing.store_ids || [] } : {}}
        fields={editFields}
        onCancel={() => setEditing(null)}
        onSave={saveManager}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: "row", alignItems: "center", padding: theme.spacing.md, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 16, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface, textAlign: "center" },
  sectionTitle: { fontSize: 12, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurfaceSecondary, marginTop: theme.spacing.md, marginBottom: theme.spacing.sm, borderBottomWidth: 2, borderColor: theme.colors.borderStrong, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  avatar: { width: 40, height: 40, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.accent, alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#fff", fontSize: 16, fontWeight: "900" },
  rowName: { fontSize: 14, fontWeight: "900", color: theme.colors.onSurface },
  rowMeta: { fontSize: 11, color: theme.colors.onSurfaceSecondary, fontWeight: "700", marginTop: 2 },
  rowStores: { fontSize: 10, color: theme.colors.brand, fontWeight: "800", marginTop: 4 },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginTop: theme.spacing.md, marginBottom: 6 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, fontSize: 14, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surfaceCard },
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
