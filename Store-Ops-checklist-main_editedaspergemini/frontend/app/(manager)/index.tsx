import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, RefreshControl, ActivityIndicator, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";

type StoreRow = {
  store: { id: string; name: string; address: string };
  total_tasks: number;
  completed_tasks: number;
  task_completion_pct: number;
  checklists_total: number;
  checklists_passed: number;
  checklist_completion_pct: number;
};

export default function ManagerDashboard() {
  const { token, user, logout } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<StoreRow[]>([]);
  const [date, setDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch("/manager/dashboard", token);
      const d = await r.json();
      setRows(d.stores || []); setDate(d.date || "");
    } catch (e) { console.warn(e); }
  }, [token]);

  useEffect(() => { (async () => { await load(); setLoading(false); })(); }, [load]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const totalAcross = rows.reduce((a, r) => a + r.total_tasks, 0);
  const doneAcross = rows.reduce((a, r) => a + r.completed_tasks, 0);
  const overallPct = totalAcross ? Math.round((doneAcross / totalAcross) * 100) : 0;
  const isOwner = user?.role === "owner";

  const doLogout = async () => { await logout(); router.replace("/sign-in"); };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.hi}>HELLO, {user?.name?.toUpperCase()}</Text>
          <Text style={styles.sub}>{(user?.role || "").toUpperCase()} · {date}</Text>
        </View>
        {isOwner && (
          <Pressable testID="manage-managers-btn" onPress={() => router.push("/manage-managers")} style={styles.headBtn}>
            <Ionicons name="briefcase-outline" size={18} color={theme.colors.brand} />
          </Pressable>
        )}
        <Pressable testID="manage-audit-checklists-btn" onPress={() => router.push("/manage-audit-checklists")} style={styles.headBtn}>
          <Ionicons name="clipboard-outline" size={18} color={theme.colors.brand} />
        </Pressable>
        <Pressable testID="manage-training-btn" onPress={() => router.push("/manage-training")} style={styles.headBtn}>
          <Ionicons name="school-outline" size={18} color={theme.colors.brand} />
        </Pressable>
        {isOwner && (
          <Pressable testID="manage-stores-btn" onPress={() => router.push("/manage-stores")} style={styles.headBtn}>
            <Ionicons name="storefront-outline" size={18} color={theme.colors.brand} />
          </Pressable>
        )}
        <Pressable testID="manager-logout" onPress={doLogout} style={[styles.headBtn, { borderColor: theme.colors.error }]}>
          <Ionicons name="log-out-outline" size={18} color={theme.colors.error} />
        </Pressable>
      </View>

      {loading ? (
        <View style={styles.loader}><ActivityIndicator size="large" color={theme.colors.brand} /></View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>

          <View style={styles.overall} testID="overall-card">
            <Text style={styles.overallLabel}>OVERALL TASK COMPLETION TODAY</Text>
            <Text style={styles.overallPct}>{overallPct}%</Text>
            <Text style={styles.overallMeta}>{doneAcross}/{totalAcross} TASKS ACROSS {rows.length} STORES</Text>
            <View style={styles.barOuter}><View style={[styles.barInner, { width: `${overallPct}%` }]} /></View>
          </View>

          <Text style={styles.sectionTitle}>STORE PERFORMANCE</Text>
          {rows.map((r) => (
            <Pressable
              key={r.store.id}
              testID={`store-card-${r.store.id}`}
              onPress={() => router.push(`/store-detail?store_id=${r.store.id}`)}
              style={({ pressed }) => [styles.storeCard, pressed && { backgroundColor: theme.colors.brandTint }]}>
              <View style={styles.storeRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.storeName}>{r.store.name.toUpperCase()}</Text>
                  <Text style={styles.storeAddr} numberOfLines={1}>{r.store.address}</Text>
                </View>
                <Ionicons name="chevron-forward" size={22} color={theme.colors.brand} />
              </View>

              <View style={styles.metricsRow}>
                <View style={styles.metric}>
                  <Text style={styles.metricLabel}>TASK %</Text>
                  <Text style={styles.metricBig}>{r.task_completion_pct.toFixed(0)}%</Text>
                  <Text style={styles.metricSub}>{r.completed_tasks}/{r.total_tasks}</Text>
                </View>
                <View style={styles.metric}>
                  <Text style={styles.metricLabel}>CHECKLISTS</Text>
                  <Text style={styles.metricBig}>{r.checklist_completion_pct.toFixed(0)}%</Text>
                  <Text style={styles.metricSub}>{r.checklists_passed}/{r.checklists_total} PASSED</Text>
                </View>
              </View>

              <View style={styles.barOuter}><View style={[styles.barInner, { width: `${r.task_completion_pct}%` }]} /></View>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: "row", alignItems: "center", gap: 8, padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  hi: { fontSize: 16, fontWeight: "900", color: theme.colors.onSurface, letterSpacing: 0.5 },
  sub: { fontSize: 11, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 2, letterSpacing: 1 },
  headBtn: { padding: 8, borderWidth: 2, borderColor: theme.colors.brand },
  loader: { flex: 1, alignItems: "center", justifyContent: "center" },
  overall: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.lg, backgroundColor: theme.colors.surfaceInverse, marginBottom: theme.spacing.xl },
  overallLabel: { color: theme.colors.lightPurple, fontSize: 11, fontWeight: "800", letterSpacing: 1.5 },
  overallPct: { color: theme.colors.accent, fontSize: 56, fontWeight: "900", marginTop: 4, letterSpacing: -2 },
  overallMeta: { color: "#fff", fontSize: 12, fontWeight: "700", marginBottom: theme.spacing.md },
  barOuter: { height: 12, backgroundColor: "rgba(255,255,255,0.15)", borderWidth: 2, borderColor: theme.colors.borderStrong, overflow: "hidden" },
  barInner: { height: "100%", backgroundColor: theme.colors.accent },
  sectionTitle: { fontSize: 12, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginBottom: theme.spacing.md, borderBottomWidth: 2, borderColor: theme.colors.borderStrong, paddingBottom: 4 },
  storeCard: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: theme.spacing.md, backgroundColor: theme.colors.surfaceCard },
  storeRow: { flexDirection: "row", alignItems: "center" },
  storeName: { fontSize: 14, fontWeight: "900", color: theme.colors.onSurface, flex: 1 },
  storeAddr: { fontSize: 11, color: theme.colors.onSurfaceSecondary, marginTop: 2, fontWeight: "600" },
  metricsRow: { flexDirection: "row", marginTop: theme.spacing.md, gap: 8, marginBottom: theme.spacing.md },
  metric: { flex: 1, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 10, backgroundColor: theme.colors.brandTint },
  metricLabel: { fontSize: 9, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurfaceSecondary },
  metricBig: { fontSize: 24, fontWeight: "900", color: theme.colors.brand, marginTop: 4 },
  metricSub: { fontSize: 10, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 2 },
});
