import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Pressable, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";

type Row = {
  checklist: { id: string; name: string };
  total_tasks: number;
  completed_tasks: number;
  completion_pct: number;
  last_interaction_at: string | null;
};

function fmtRelative(iso: string | null): string {
  if (!iso) return "Never";
  const t = new Date(iso).getTime();
  const diff = (Date.now() - t) / 1000;
  if (diff < 60) return `${Math.round(diff)}s ago`;
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export default function StoreDetail() {
  const { store_id } = useLocalSearchParams<{ store_id: string }>();
  const { token } = useAuth();
  const router = useRouter();
  const [store, setStore] = useState<any>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch(`/manager/store-detail/${store_id}`, token);
      const d = await r.json();
      if (r.ok) { setStore(d.store); setRows(d.checklists || []); }
    } catch (e) { console.warn(e); }
    finally { setLoading(false); }
  }, [token, store_id]);

  useEffect(() => { load(); }, [load]);
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable testID="store-detail-back" onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={theme.colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{store?.name || "Store"}</Text>
          <Text style={styles.sub}>CHECKLIST BREAKDOWN · TODAY</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.loader}><ActivityIndicator size="large" color={theme.colors.brand} /></View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
          {rows.length === 0 ? (
            <View style={styles.empty}><Text style={styles.emptyText}>NO CHECKLISTS YET</Text></View>
          ) : (
            rows.map((r) => {
              const passed = r.total_tasks > 0 && r.completed_tasks >= r.total_tasks;
              return (
                <View key={r.checklist.id} style={[styles.card, passed && { borderColor: theme.colors.success }]} testID={`cl-row-${r.checklist.id}`}>
                  <View style={styles.cardTop}>
                    <Text style={styles.clName}>{r.checklist.name}</Text>
                    <View style={[styles.pill, passed ? styles.pillPass : styles.pillFail]}>
                      <Ionicons name={passed ? "checkmark" : "ellipsis-horizontal"} size={12} color="#fff" />
                      <Text style={styles.pillText}>{passed ? "PASSED" : "IN PROGRESS"}</Text>
                    </View>
                  </View>
                  <View style={styles.metricsRow}>
                    <View style={styles.metric}>
                      <Text style={styles.metricLabel}>COMPLETED</Text>
                      <Text style={styles.metricBig}>{r.completed_tasks}/{r.total_tasks}</Text>
                    </View>
                    <View style={styles.metric}>
                      <Text style={styles.metricLabel}>%</Text>
                      <Text style={styles.metricBig}>{r.completion_pct.toFixed(0)}%</Text>
                    </View>
                    <View style={styles.metric}>
                      <Text style={styles.metricLabel}>LAST INTERACTION</Text>
                      <Text style={styles.metricSmall}>{fmtRelative(r.last_interaction_at)}</Text>
                    </View>
                  </View>
                  <View style={styles.bar}>
                    <View style={[styles.barFill, { width: `${r.completion_pct}%`, backgroundColor: passed ? theme.colors.success : theme.colors.brand }]} />
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: "row", alignItems: "center", padding: theme.spacing.md, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontWeight: "900", color: theme.colors.onSurface },
  sub: { fontSize: 11, fontWeight: "700", color: theme.colors.onSurfaceSecondary, letterSpacing: 1, marginTop: 2 },
  loader: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.xl, alignItems: "center" },
  emptyText: { fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurfaceSecondary },
  card: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: theme.spacing.md, backgroundColor: theme.colors.surfaceCard },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  clName: { fontSize: 15, fontWeight: "900", color: theme.colors.onSurface, flex: 1 },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 2 },
  pillPass: { backgroundColor: theme.colors.success, borderColor: theme.colors.success },
  pillFail: { backgroundColor: theme.colors.brand, borderColor: theme.colors.brand },
  pillText: { color: "#fff", fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  metricsRow: { flexDirection: "row", marginTop: theme.spacing.md, gap: 6, marginBottom: theme.spacing.md },
  metric: { flex: 1, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 8, backgroundColor: theme.colors.brandTint },
  metricLabel: { fontSize: 9, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurfaceSecondary },
  metricBig: { fontSize: 18, fontWeight: "900", color: theme.colors.brand, marginTop: 2 },
  metricSmall: { fontSize: 11, fontWeight: "900", color: theme.colors.onSurface, marginTop: 4 },
  bar: { height: 8, backgroundColor: theme.colors.surfaceTertiary, borderWidth: 2, borderColor: theme.colors.borderStrong },
  barFill: { height: "100%" },
});
