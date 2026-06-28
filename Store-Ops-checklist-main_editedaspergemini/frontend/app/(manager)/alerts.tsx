import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, RefreshControl, ActivityIndicator, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";

type Alert = {
  id: string;
  type: string;
  title: string;
  message: string;
  created_at: string;
  acknowledged?: boolean;
  acknowledged_by_name?: string;
  acknowledged_at?: string;
  escalated?: boolean;
  target_role?: string;
};

export default function Alerts() {
  const { token, user } = useAuth();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [acking, setAcking] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch("/manager/alerts", token);
      const d = await r.json();
      setAlerts(Array.isArray(d) ? d : []);
    } catch (e) { console.warn(e); }
  }, [token]);

  useEffect(() => { (async () => { await load(); setLoading(false); })(); }, [load]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const ack = async (id: string) => {
    setAcking(id);
    try {
      await apiFetch(`/manager/alerts/${id}/ack`, token, { method: "POST", body: JSON.stringify({}) });
      await load();
    } finally { setAcking(null); }
  };

  const active = alerts.filter((a) => !a.acknowledged);
  const acked = alerts.filter((a) => a.acknowledged);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.title}>ALERT CENTER</Text>
        <Text style={styles.sub}>{active.length} ACTIVE · {acked.length} RESOLVED</Text>
      </View>
      {loading ? (
        <View style={styles.loader}><ActivityIndicator size="large" color={theme.colors.brand} /></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
          {active.length === 0 && acked.length === 0 ? (
            <View style={styles.empty} testID="no-alerts">
              <Ionicons name="checkmark-circle-outline" size={64} color={theme.colors.success} />
              <Text style={styles.emptyText}>NO ALERTS</Text>
            </View>
          ) : null}
          {[...active, ...acked].map((a) => {
            const tagColor = a.type === "geofence_bypass" ? theme.colors.error
              : a.type === "task_failure" ? theme.colors.warning
              : theme.colors.brand;
            const tagIcon: any = a.type === "geofence_bypass" ? "location"
              : a.type === "task_failure" ? "close-circle"
              : a.type === "task_overdue" ? "time"
              : "alert";
            return (
              <View key={a.id} style={[styles.row, a.acknowledged && styles.rowAck, a.escalated && styles.rowEscal]} testID={`alert-${a.id}`}>
                <View style={[styles.tag, { backgroundColor: tagColor }]}>
                  <Ionicons name={tagIcon} size={14} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.titleRow}>
                    <Text style={styles.alertTitle} numberOfLines={1}>{a.title.toUpperCase()}</Text>
                    {a.escalated && (
                      <View style={styles.escTag}><Text style={styles.escText}>OWNER</Text></View>
                    )}
                  </View>
                  <Text style={styles.alertMsg}>{a.message}</Text>
                  <Text style={styles.alertTime}>{new Date(a.created_at).toLocaleString()}</Text>
                  {a.acknowledged ? (
                    <Text style={styles.ackLine}>
                      ✓ ACK by {a.acknowledged_by_name} · {a.acknowledged_at ? new Date(a.acknowledged_at).toLocaleTimeString() : ""}
                    </Text>
                  ) : (
                    <Pressable testID={`ack-${a.id}`} onPress={() => ack(a.id)} disabled={acking === a.id} style={[styles.ackBtn, acking === a.id && { opacity: 0.5 }]}>
                      {acking === a.id ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.ackBtnText}>ACKNOWLEDGE</Text>}
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  title: { fontSize: 18, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  sub: { fontSize: 11, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 2, letterSpacing: 1 },
  loader: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", padding: theme.spacing["2xl"], borderWidth: 2, borderColor: theme.colors.borderStrong },
  emptyText: { marginTop: theme.spacing.md, fontWeight: "900", letterSpacing: 1.5 },
  row: { flexDirection: "row", gap: 12, padding: 12, borderWidth: 2, borderColor: theme.colors.borderStrong, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  rowAck: { backgroundColor: theme.colors.surfaceSecondary, opacity: 0.85 },
  rowEscal: { borderColor: theme.colors.error, borderWidth: 3 },
  tag: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  alertTitle: { flex: 1, fontWeight: "900", fontSize: 12, letterSpacing: 1, color: theme.colors.onSurface },
  escTag: { backgroundColor: theme.colors.error, paddingHorizontal: 6, paddingVertical: 2 },
  escText: { color: "#fff", fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  alertMsg: { fontSize: 13, color: theme.colors.onSurfaceSecondary, fontWeight: "600", marginTop: 2 },
  alertTime: { fontSize: 10, color: theme.colors.onSurfaceSecondary, marginTop: 4, fontWeight: "700" },
  ackBtn: { marginTop: 8, backgroundColor: theme.colors.success, paddingVertical: 8, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong, alignSelf: "flex-start", paddingHorizontal: 16 },
  ackBtnText: { color: "#fff", fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  ackLine: { marginTop: 6, fontSize: 11, fontWeight: "900", color: theme.colors.success, letterSpacing: 0.5 },
});
