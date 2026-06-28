import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, RefreshControl, Pressable, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { useI18n, Lang } from "@/src/contexts/I18nContext";
import { theme } from "@/src/theme";
import { rescheduleAll, configureHandler, cancelAll } from "@/src/services/notifications";
import { formatTime12 } from "@/src/components/TimePicker";
import { drain, queueSize, getOptimisticCompletedIds, clearOptimisticForTask } from "@/src/services/offlineQueue";

type Task = {
  id: string; title_en: string; title_local?: string | null;
  checklist_id: string;
  start_time: string; end_time: string;
  mandatory_photo: boolean;
  task_type?: "photo" | "boolean" | "numeric";
  numeric_unit?: string | null;
  completed?: boolean; in_window?: boolean; overdue?: boolean;
  _offline_pending?: boolean;
};
type Checklist = { id: string; name: string };
type Store = { id: string; name: string; latitude: number; longitude: number; radius_meters: number };

function haversine(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000;
  const p1 = (lat1 * Math.PI) / 180; const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180; const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export default function StaffTasks() {
  const { token, user, shift, setShift, testMode, setTestMode } = useAuth();
  const { t, lang, setLang } = useI18n();
  const router = useRouter();

  const [store, setStore] = useState<Store | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [geo, setGeo] = useState<{ status: "checking" | "inside" | "outside" | "denied"; distance?: number }>({ status: "checking" });
  const [pending, setPending] = useState(0);

  useEffect(() => { configureHandler(); }, []);
  useEffect(() => {
    (async () => {
      const r = await drain();
      const q = await queueSize();
      setPending(q);
      if (r.pushed > 0) await fetchTasks();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchTasks = useCallback(async () => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const r = await apiFetch("/staff/tasks", token);
      if (r.status === 409) { await setShift(null); router.replace("/select-store"); return; }
      if (!r.ok) return;
      const data = await r.json();
      const opt = await getOptimisticCompletedIds(data?.date || today);
      const merged = (data.tasks || []).map((x: Task) => {
        if (x.completed) {
          // server-confirmed completion — drop any local optimistic record
          clearOptimisticForTask(x.id).catch(() => {});
          return x;
        }
        return opt.includes(x.id) ? { ...x, completed: true, _offline_pending: true } : x;
      });
      setStore(data.store); setTasks(merged); setChecklists(data.checklists || []);
      rescheduleAll(merged.map((x: Task) => ({
        id: x.id, title_en: x.title_en, title_local: x.title_local,
        start_hour: parseInt(x.start_time.split(":")[0], 10),
        end_hour: parseInt(x.end_time.split(":")[0], 10),
        mandatory_photo: x.mandatory_photo, completed: x.completed,
      })), lang).catch(() => {});
    } catch (e) { console.warn(e); }
  }, [token, lang, setShift, router]);

  const checkLocation = useCallback(async (s: Store | null) => {
    if (!s) return;
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") { setGeo({ status: "denied" }); return; }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const d = haversine(loc.coords.latitude, loc.coords.longitude, s.latitude, s.longitude);
      setGeo({ status: d <= s.radius_meters ? "inside" : "outside", distance: Math.round(d) });
    } catch { setGeo({ status: "denied" }); }
  }, []);

  useEffect(() => { (async () => { setLoading(true); await fetchTasks(); setLoading(false); })(); }, [fetchTasks]);
  useEffect(() => { if (store) checkLocation(store); }, [store, checkLocation]);
  useFocusEffect(useCallback(() => { fetchTasks(); }, [fetchTasks]));

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchTasks();
    if (store) await checkLocation(store);
    setRefreshing(false);
  };

  const endShift = async () => {
    try { await apiFetch("/staff/shifts/end", token, { method: "POST" }); }
    catch {}
    await cancelAll();
    await setShift(null);
    router.replace("/select-store");
  };

  const title = (x: Task) => (lang === "hi" && x.title_local ? x.title_local : x.title_en);
  const unlocked = geo.status === "inside" || testMode;
  const allDone = tasks.length > 0 && tasks.every((x) => x.completed);

  const banner = testMode
    ? { bg: theme.colors.warning, text: "TEST MODE · GEOFENCE BYPASSED" }
    : geo.status === "inside" ? { bg: theme.colors.success, text: t("geofence_unlocked") }
    : geo.status === "outside" ? { bg: theme.colors.error, text: `${t("geofence_locked")} · ${geo.distance}m ${t("distance_from")}` }
    : geo.status === "denied" ? { bg: theme.colors.error, text: t("geofence_denied") }
    : { bg: theme.colors.surfaceInverse, text: t("geofence_checking") };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <View style={styles.headerTopRow}>
            <Text style={styles.hello} numberOfLines={1}>{t("welcome")}, {user?.name}</Text>
            <View style={styles.shiftPill}><Text style={styles.shiftPillText}>{t("shift_active")}</Text></View>
          </View>
          {store && <Text style={styles.store}>{store.name}</Text>}
        </View>
        <View style={styles.langRow}>
          <Pressable testID="lang-en" onPress={() => setLang("en" as Lang)} style={[styles.langBtn, lang === "en" && styles.langActive]}>
            <Text style={[styles.langText, lang === "en" && styles.langTextActive]}>EN</Text>
          </Pressable>
          <Pressable testID="lang-hi" onPress={() => setLang("hi" as Lang)} style={[styles.langBtn, lang === "hi" && styles.langActive]}>
            <Text style={[styles.langText, lang === "hi" && styles.langTextActive]}>हिं</Text>
          </Pressable>
        </View>
      </View>

      <View testID="geofence-banner" style={[styles.banner, { backgroundColor: banner.bg }]}>
        <Ionicons name={unlocked ? "lock-open" : "lock-closed"} size={18} color="#fff" />
        <Text style={styles.bannerText}>{banner.text}</Text>
        {pending > 0 && (
          <View style={styles.pendingBadge}>
            <Ionicons name="cloud-upload" size={11} color="#fff" />
            <Text style={styles.pendingText}>{pending}</Text>
          </View>
        )}
      </View>

      {/* Test Mode toggle */}
      <Pressable testID="test-mode-toggle" onPress={() => setTestMode(!testMode)} style={[styles.tmRow, testMode && styles.tmRowOn]}>
        <Ionicons name={testMode ? "flask" : "flask-outline"} size={18} color={testMode ? "#fff" : theme.colors.onSurface} />
        <Text style={[styles.tmText, testMode && { color: "#fff" }]}>
          TEST MODE: {testMode ? "ON · SUBMISSIONS FLAGGED isTest" : "OFF"}
        </Text>
        <View style={[styles.tmSwitch, testMode && styles.tmSwitchOn]}>
          <View style={[styles.tmKnob, testMode && { right: 2, left: undefined }]} />
        </View>
      </Pressable>

      {loading ? <View style={styles.loader}><ActivityIndicator size="large" color={theme.colors.brand} /></View>
        : (
          <ScrollView
            contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 200 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
            {allDone && (
              <View testID="all-done" style={styles.allDoneBox}>
                <Ionicons name="checkmark-circle" size={48} color={theme.colors.success} />
                <Text style={styles.allDoneText}>{t("all_done")}</Text>
              </View>
            )}

            {checklists.map((cl) => {
              const items = tasks.filter((x) => x.checklist_id === cl.id);
              if (items.length === 0) return null;
              const done = items.filter((x) => x.completed).length;
              return (
                <View key={cl.id} style={styles.block} testID={`cl-${cl.id}`}>
                  <View style={styles.blockHeader}>
                    <Text style={styles.blockTitle}>{cl.name.toUpperCase()}</Text>
                    <Text style={styles.blockMeta}>{done}/{items.length}</Text>
                  </View>
                  {items.map((task) => {
                    const locked = !unlocked && !task.completed;
                    const overdue = !!task.overdue;
                    let statusBg = theme.colors.brand, statusLabel = t("pending"), statusFg = "#fff";
                    let bgCard: any = theme.colors.surfaceCard;
                    let borderCard: any = theme.colors.borderStrong;
                    if (task.completed) { statusBg = theme.colors.success; statusLabel = t("completed"); bgCard = theme.colors.surfaceSecondary; borderCard = theme.colors.success; }
                    else if (locked) { statusBg = theme.colors.error; statusLabel = t("locked"); bgCard = theme.colors.surfaceSecondary; }
                    else if (overdue) { statusBg = theme.colors.error; statusLabel = t("overdue"); bgCard = "#FEE2E2"; borderCard = theme.colors.error; }

                    const iconName: any = task.completed ? "checkmark-circle" :
                      locked ? "lock-closed" :
                      overdue ? "alert-circle" :
                      task.task_type === "boolean" ? "help-circle-outline" :
                      task.task_type === "numeric" ? "keypad-outline" :
                      task.mandatory_photo ? "camera" : "checkbox-outline";

                    const wraps = task.start_time > task.end_time;

                    return (
                      <Pressable
                        key={task.id}
                        testID={`task-${task.id}`}
                        disabled={locked || task.completed}
                        onPress={() => {
                          if (task.completed) return;
                          const ttype = task.task_type || "photo";
                          if (ttype === "boolean" || ttype === "numeric") {
                            router.push({
                              pathname: "/task-input",
                              params: {
                                taskId: task.id,
                                taskTitle: title(task),
                                taskType: ttype,
                                numericUnit: task.numeric_unit || "",
                              },
                            });
                          } else {
                            router.push({
                              pathname: "/camera",
                              params: {
                                taskId: task.id,
                                taskTitle: title(task),
                                requirePhoto: task.mandatory_photo ? "1" : "0",
                              },
                            });
                          }
                        }}
                        style={[styles.taskCard, { backgroundColor: bgCard, borderColor: borderCard }]}>
                        <View style={styles.taskIcon}><Ionicons name={iconName} size={32} color={statusBg} /></View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.taskTitle, task.completed && { textDecorationLine: "line-through" }]}>{title(task)}</Text>
                          <Text style={styles.taskMeta}>
                            {formatTime12(task.start_time)} – {formatTime12(task.end_time)}
                            {wraps ? " (+1d)" : ""}
                            {task.task_type === "boolean" ? "  ·  YES/NO" :
                             task.task_type === "numeric" ? `  ·  NUMERIC${task.numeric_unit ? " " + task.numeric_unit : ""}` :
                             task.mandatory_photo ? `  ·  ${t("photo_required")}` : ""}
                            {task._offline_pending ? "  ·  ⏳ SYNC PENDING" : ""}
                          </Text>
                        </View>
                        <View style={[styles.statusPill, { backgroundColor: statusBg, borderColor: statusBg }]}>
                          <Text style={[styles.statusText, { color: statusFg }]}>{statusLabel}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
          </ScrollView>
        )}

      <View style={styles.endShiftWrap}>
        <Pressable testID="end-shift-btn" onPress={endShift} style={styles.endShift}>
          <Ionicons name="exit-outline" size={18} color="#fff" />
          <Text style={styles.endShiftText}>{t("end_shift")}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: "row", padding: theme.spacing.lg, alignItems: "center", borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  headerTopRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  hello: { fontSize: 16, fontWeight: "900", color: theme.colors.onSurface, flexShrink: 1 },
  shiftPill: { borderWidth: 2, borderColor: theme.colors.success, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: theme.colors.success },
  shiftPillText: { color: "#fff", fontWeight: "900", fontSize: 9, letterSpacing: 1 },
  store: { fontSize: 12, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 2 },
  langRow: { flexDirection: "row", gap: 6 },
  langBtn: { borderWidth: 2, borderColor: theme.colors.borderStrong, paddingHorizontal: 10, paddingVertical: 4, minWidth: 40, alignItems: "center", backgroundColor: theme.colors.surfaceCard },
  langActive: { backgroundColor: theme.colors.surfaceInverse },
  langText: { fontSize: 12, fontWeight: "900", color: theme.colors.onSurface },
  langTextActive: { color: theme.colors.onSurfaceInverse },
  banner: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: theme.spacing.lg, paddingVertical: 12, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  bannerText: { color: "#fff", fontWeight: "900", fontSize: 13, letterSpacing: 0.5 },
  pendingBadge: { flexDirection: "row", alignItems: "center", gap: 3, marginLeft: "auto", backgroundColor: "rgba(0,0,0,0.35)", paddingHorizontal: 6, paddingVertical: 3, borderWidth: 1, borderColor: "#fff" },
  pendingText: { color: "#fff", fontSize: 10, fontWeight: "900" },
  tmRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: theme.spacing.lg, paddingVertical: 10, borderBottomWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard },
  tmRowOn: { backgroundColor: theme.colors.warning },
  tmText: { flex: 1, fontWeight: "900", fontSize: 11, letterSpacing: 1, color: theme.colors.onSurface },
  tmSwitch: { width: 36, height: 20, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard, justifyContent: "center" },
  tmSwitchOn: { backgroundColor: "#fff" },
  tmKnob: { position: "absolute", left: 0, width: 14, height: 14, backgroundColor: theme.colors.borderStrong, margin: 1 },
  loader: { flex: 1, alignItems: "center", justifyContent: "center" },
  allDoneBox: { alignItems: "center", padding: theme.spacing.xl, borderWidth: 2, borderColor: theme.colors.success, marginBottom: theme.spacing.lg, backgroundColor: "#E8F5E9" },
  allDoneText: { fontWeight: "900", fontSize: 16, marginTop: 8, color: theme.colors.success, letterSpacing: 1 },
  block: { marginBottom: theme.spacing.xl },
  blockHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 2, borderColor: theme.colors.borderStrong, paddingBottom: 6, marginBottom: theme.spacing.md },
  blockTitle: { fontSize: 16, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  blockMeta: { fontSize: 14, fontWeight: "900", color: theme.colors.brand },
  taskCard: { flexDirection: "row", alignItems: "center", gap: theme.spacing.md, padding: theme.spacing.md, borderWidth: 2, marginBottom: -2, minHeight: 72 },
  taskIcon: { width: 40, alignItems: "center" },
  taskTitle: { fontSize: 15, fontWeight: "800", color: theme.colors.onSurface },
  taskMeta: { fontSize: 11, color: theme.colors.onSurfaceSecondary, marginTop: 2, fontWeight: "600" },
  statusPill: { borderWidth: 2, paddingHorizontal: 8, paddingVertical: 4 },
  statusText: { fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  endShiftWrap: { position: "absolute", left: 0, right: 0, bottom: 80, padding: theme.spacing.lg },
  endShift: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: theme.colors.surfaceInverse, paddingVertical: 14, borderWidth: 2, borderColor: theme.colors.borderStrong },
  endShiftText: { color: "#fff", fontWeight: "900", letterSpacing: 1.5, fontSize: 13 },
});
