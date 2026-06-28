import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { useI18n } from "@/src/contexts/I18nContext";
import { theme } from "@/src/theme";

type Store = { id: string; name: string; address: string };

export default function SelectStore() {
  const { token, user, setShift, logout } = useAuth();
  const { t, lang, setLang } = useI18n();
  const router = useRouter();

  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch("/staff/my-stores", token);
      const d = await r.json();
      setStores(Array.isArray(d) ? d : []);
    } catch (e) { console.warn(e); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const startShift = async (s: Store) => {
    setStarting(s.id); setErr(null);
    try {
      const r = await apiFetch("/staff/shifts/start", token, {
        method: "POST",
        body: JSON.stringify({ store_id: s.id }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || "Failed");
      await setShift({
        id: d.id, user_id: d.user_id, store_id: d.store_id,
        store_name: s.name, started_at: d.started_at,
      });
      router.replace("/(staff)");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setStarting(null);
    }
  };

  const doLogout = async () => { await logout(); router.replace("/sign-in"); };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.hello}>{t("welcome")}, {user?.name}</Text>
          <Text style={styles.sub}>{t("select_store_sub")}</Text>
        </View>
        <View style={styles.langRow}>
          <Pressable testID="ss-lang-en" onPress={() => setLang("en")} style={[styles.langBtn, lang === "en" && styles.langActive]}>
            <Text style={[styles.langText, lang === "en" && styles.langTextActive]}>EN</Text>
          </Pressable>
          <Pressable testID="ss-lang-hi" onPress={() => setLang("hi")} style={[styles.langBtn, lang === "hi" && styles.langActive]}>
            <Text style={[styles.langText, lang === "hi" && styles.langTextActive]}>हिं</Text>
          </Pressable>
        </View>
      </View>

      <Text style={styles.title}>{t("select_store").toUpperCase()}</Text>

      {loading ? (
        <View style={styles.loader}><ActivityIndicator size="large" color={theme.colors.brand} /></View>
      ) : stores.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="storefront-outline" size={48} color={theme.colors.onSurfaceSecondary} />
          <Text style={styles.emptyText}>{t("no_stores_assigned")}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
          {stores.map((s) => {
            const isBusy = starting === s.id;
            return (
              <Pressable
                key={s.id}
                testID={`store-pick-${s.id}`}
                onPress={() => startShift(s)}
                disabled={!!starting}
                style={({ pressed }) => [styles.card, pressed && { backgroundColor: theme.colors.surfaceSecondary }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.storeName}>{s.name}</Text>
                  <Text style={styles.storeAddr}>{s.address}</Text>
                </View>
                <View style={styles.cta}>
                  {isBusy ? <ActivityIndicator color="#fff" /> : <>
                    <Text style={styles.ctaText}>{t("start_shift")}</Text>
                    <Ionicons name="arrow-forward" size={18} color="#fff" />
                  </>}
                </View>
              </Pressable>
            );
          })}

          {err && <Text testID="ss-error" style={styles.err}>{err}</Text>}
        </ScrollView>
      )}

      <View style={styles.footer}>
        <Pressable testID="ss-logout" onPress={doLogout} style={styles.logout}>
          <Ionicons name="log-out-outline" size={18} color={theme.colors.error} />
          <Text style={styles.logoutText}>{t("logout")}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: "row", alignItems: "center", padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  hello: { fontSize: 16, fontWeight: "900", color: theme.colors.onSurface },
  sub: { fontSize: 12, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 2 },
  langRow: { flexDirection: "row", gap: 6 },
  langBtn: { borderWidth: 2, borderColor: theme.colors.borderStrong, paddingHorizontal: 10, paddingVertical: 4, minWidth: 40, alignItems: "center" },
  langActive: { backgroundColor: theme.colors.surfaceInverse },
  langText: { fontSize: 12, fontWeight: "900", color: theme.colors.onSurface },
  langTextActive: { color: theme.colors.onSurfaceInverse },
  title: { fontSize: 12, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurfaceSecondary, padding: theme.spacing.lg, paddingBottom: 0 },
  loader: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: theme.spacing.xl },
  emptyText: { marginTop: 12, fontWeight: "700", color: theme.colors.onSurfaceSecondary, textAlign: "center" },
  card: { flexDirection: "row", alignItems: "center", padding: theme.spacing.lg, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surface, gap: theme.spacing.md },
  storeName: { fontSize: 18, fontWeight: "900", color: theme.colors.onSurface },
  storeAddr: { fontSize: 12, color: theme.colors.onSurfaceSecondary, marginTop: 4, fontWeight: "600" },
  cta: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.colors.brand, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 2, borderColor: theme.colors.borderStrong },
  ctaText: { color: "#fff", fontWeight: "900", letterSpacing: 1, fontSize: 12 },
  err: { color: theme.colors.error, fontWeight: "700", marginTop: 8 },
  footer: { padding: theme.spacing.lg, borderTopWidth: 2, borderColor: theme.colors.borderStrong },
  logout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 12, borderWidth: 2, borderColor: theme.colors.error },
  logoutText: { color: theme.colors.error, fontWeight: "900", letterSpacing: 1 },
});
