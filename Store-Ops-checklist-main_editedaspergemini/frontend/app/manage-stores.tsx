import React, { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TextInput, Pressable,
  KeyboardAvoidingView, Platform, ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";
import { PasswordConfirmModal } from "@/src/components/PasswordConfirmModal";
import { EditEntityModal, FieldDef } from "@/src/components/EditEntityModal";

type Store = { id: string; name: string; address: string; latitude: number; longitude: number; radius_meters: number };

export default function ManageStores() {
  const { token, user } = useAuth();
  const router = useRouter();
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [radius, setRadius] = useState("50");
  const [busy, setBusy] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Store | null>(null);
  const [editing, setEditing] = useState<Store | null>(null);

  const storeFields: FieldDef[] = [
    { key: "name", label: "NAME", type: "text" },
    { key: "address", label: "ADDRESS", type: "text" },
    { key: "radius_meters", label: "GEOFENCE RADIUS (M)", type: "text" },
  ];

  const saveStore = async (next: Record<string, any>) => {
    if (!editing) return;
    const r = await apiFetch(`/stores/${editing.id}`, token, {
      method: "PATCH",
      body: JSON.stringify({
        name: next.name, address: next.address,
        radius_meters: parseInt(next.radius_meters, 10),
      }),
    });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Update failed"); }
    setEditing(null);
    await load();
  };

  const load = useCallback(async () => {
    try {
      const r = await apiFetch("/stores", token);
      const d = await r.json();
      setStores(Array.isArray(d) ? d : []);
    } catch (e) { console.warn(e); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const useCurrentGps = async () => {
    setGpsBusy(true); setMsg(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") { setMsg({ type: "err", text: "Location permission denied" }); return; }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setLat(loc.coords.latitude.toFixed(6)); setLng(loc.coords.longitude.toFixed(6));
    } catch (e: any) { setMsg({ type: "err", text: e.message || "GPS failed" }); }
    finally { setGpsBusy(false); }
  };

  const submit = async () => {
    setMsg(null);
    const la = parseFloat(lat), lo = parseFloat(lng), rad = parseInt(radius, 10);
    if (!name.trim()) return setMsg({ type: "err", text: "Name required" });
    if (isNaN(la) || la < -90 || la > 90) return setMsg({ type: "err", text: "Latitude must be -90 to 90" });
    if (isNaN(lo) || lo < -180 || lo > 180) return setMsg({ type: "err", text: "Longitude must be -180 to 180" });
    if (isNaN(rad) || rad < 10 || rad > 5000) return setMsg({ type: "err", text: "Radius must be 10-5000 meters" });

    setBusy(true);
    try {
      const r = await apiFetch("/stores", token, {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), address: address.trim(), latitude: la, longitude: lo, radius_meters: rad }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Create failed"); }
      setMsg({ type: "ok", text: "STORE CREATED" });
      setName(""); setAddress(""); setLat(""); setLng(""); setRadius("50");
      await load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
    finally { setBusy(false); }
  };

  const confirmDelete = async (pin: string) => {
    if (!pendingDelete) return;
    const r = await apiFetch(`/stores/${pendingDelete.id}/delete`, token, {
      method: "POST",
      body: JSON.stringify({ pin }),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.detail || "Delete failed");
    }
    setPendingDelete(null);
    setMsg({ type: "ok", text: "STORE DELETED" });
    await load();
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable testID="stores-back" onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={theme.colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>MANAGE STORES</Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionTitle}>EXISTING STORES</Text>
          {loading ? <View style={styles.loader}><ActivityIndicator size="small" color={theme.colors.brand} /></View>
            : stores.length === 0 ? <Text style={styles.empty}>No stores yet.</Text>
            : stores.map((s) => (
              <View key={s.id} style={styles.storeRow} testID={`store-row-${s.id}`}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.storeName}>{s.name}</Text>
                  <Text style={styles.storeMeta} numberOfLines={1}>{s.address || "—"}</Text>
                  <Text style={styles.storeCoords}>{s.latitude.toFixed(5)}, {s.longitude.toFixed(5)}  ·  {s.radius_meters}m</Text>
                </View>
                <Pressable testID={`store-edit-${s.id}`} onPress={() => setEditing(s)} style={[styles.deleteBtn, { backgroundColor: theme.colors.brand }]}>
                  <Ionicons name="create-outline" size={18} color="#fff" />
                </Pressable>
                <Pressable
                  testID={`store-delete-${s.id}`}
                  onPress={() => setPendingDelete(s)}
                  style={styles.deleteBtn}>
                  <Ionicons name="trash" size={18} color="#fff" />
                </Pressable>
              </View>
            ))}

          <Text style={styles.sectionTitle}>ADD NEW STORE</Text>

          <Text style={styles.label}>NAME *</Text>
          <TextInput testID="store-name" value={name} onChangeText={setName} placeholder="Koramangala Outlet" style={styles.input} placeholderTextColor="#9CA3AF" />

          <Text style={styles.label}>ADDRESS</Text>
          <TextInput testID="store-address" value={address} onChangeText={setAddress} placeholder="80 Feet Road, Koramangala 4th Block" style={styles.input} placeholderTextColor="#9CA3AF" />

          <View style={styles.coordsRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>LATITUDE *</Text>
              <TextInput testID="store-lat" value={lat} onChangeText={setLat} placeholder="12.9351" style={styles.input} placeholderTextColor="#9CA3AF" keyboardType="numbers-and-punctuation" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>LONGITUDE *</Text>
              <TextInput testID="store-lng" value={lng} onChangeText={setLng} placeholder="77.6245" style={styles.input} placeholderTextColor="#9CA3AF" keyboardType="numbers-and-punctuation" />
            </View>
          </View>

          <Pressable testID="store-use-gps" onPress={useCurrentGps} disabled={gpsBusy} style={[styles.gpsBtn, gpsBusy && { opacity: 0.5 }]}>
            {gpsBusy ? <ActivityIndicator color={theme.colors.brand} /> : <>
              <Ionicons name="locate" size={18} color={theme.colors.brand} />
              <Text style={styles.gpsText}>USE MY CURRENT LOCATION</Text>
            </>}
          </Pressable>

          <Text style={styles.label}>GEOFENCE RADIUS (m) *</Text>
          <TextInput testID="store-radius" value={radius} onChangeText={setRadius} placeholder="50" style={styles.input} placeholderTextColor="#9CA3AF" keyboardType="number-pad" />
          <Text style={styles.hint}>Recommended 50m. Wider (100m) for large outlets, narrower (25m) for strict compliance.</Text>

          {msg && (
            <View style={[styles.msg, msg.type === "ok" ? styles.msgOk : styles.msgErr]}>
              <Text style={styles.msgText}>{msg.text}</Text>
            </View>
          )}

          <Pressable testID="store-submit" onPress={submit} disabled={busy} style={[styles.submit, busy && { opacity: 0.6 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>CREATE STORE</Text>}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      <PasswordConfirmModal
        visible={pendingDelete !== null}
        title="DELETE STORE?"
        message={`You are about to permanently delete "${pendingDelete?.name}", along with all its checklists and tasks. Enter your PIN to confirm.`}
        confirmLabel="DELETE FOREVER"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />

      <EditEntityModal
        visible={!!editing}
        title="EDIT STORE"
        initial={editing ? { name: editing.name, address: editing.address, radius_meters: String(editing.radius_meters) } : {}}
        fields={storeFields}
        onCancel={() => setEditing(null)}
        onSave={saveStore}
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
  loader: { padding: theme.spacing.md, alignItems: "center" },
  empty: { fontSize: 12, color: theme.colors.onSurfaceSecondary, fontWeight: "700", padding: theme.spacing.md },
  storeRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  storeName: { fontSize: 14, fontWeight: "900", color: theme.colors.onSurface },
  storeMeta: { fontSize: 11, color: theme.colors.onSurfaceSecondary, marginTop: 2, fontWeight: "600" },
  storeCoords: { fontSize: 11, color: theme.colors.brand, marginTop: 4, fontWeight: "800" },
  deleteBtn: { padding: 10, backgroundColor: theme.colors.error, borderWidth: 2, borderColor: theme.colors.borderStrong },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginTop: theme.spacing.md, marginBottom: 6 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, fontSize: 14, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surfaceCard },
  coordsRow: { flexDirection: "row", gap: 12 },
  gpsBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: theme.spacing.sm, borderWidth: 2, borderColor: theme.colors.brand, paddingVertical: 12, backgroundColor: theme.colors.brandTint },
  gpsText: { color: theme.colors.brand, fontWeight: "900", letterSpacing: 1, fontSize: 12 },
  hint: { fontSize: 11, color: theme.colors.onSurfaceSecondary, fontWeight: "700", marginTop: 6 },
  msg: { marginTop: theme.spacing.lg, padding: 12, borderWidth: 2 },
  msgOk: { backgroundColor: theme.colors.success, borderColor: theme.colors.borderStrong },
  msgErr: { backgroundColor: theme.colors.error, borderColor: theme.colors.borderStrong },
  msgText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  submit: { marginTop: theme.spacing.xl, backgroundColor: theme.colors.brand, paddingVertical: 18, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  submitText: { color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 1.5 },
});
