import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Pressable, TextInput, Modal, Image, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";

type Store = { id: string; name: string };
type Checklist = { id: string; name: string; store_id: string };
type DaySeries = { date: string; completed: number; expected: number; pct: number };
type Submission = {
  id: string; task_id: string; task_title: string; user_name: string;
  completed_at: string; on_time: boolean; has_photo: boolean;
  photo_base64?: string | null; latitude?: number; longitude?: number; is_test: boolean;
};

function fmtDate(d: Date) { 
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`; 
}
export default function Analytics() {
  const { token } = useAuth();
  const today = new Date();
  const lastWeek = new Date(today); lastWeek.setDate(today.getDate() - 6);

  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState<string>("");
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [checklistId, setChecklistId] = useState<string>("");
  const [start, setStart] = useState(fmtDate(lastWeek));
  const [end, setEnd] = useState(fmtDate(today));

  const [overall, setOverall] = useState<{ pct: number; completed: number; expected: number } | null>(null);
  const [series, setSeries] = useState<DaySeries[]>([]);
  const [loading, setLoading] = useState(false);

  const [dayOpen, setDayOpen] = useState<string | null>(null);
  const [daySubs, setDaySubs] = useState<Submission[]>([]);
  const [dayLoading, setDayLoading] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);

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

  const loadAnalytics = useCallback(async () => {
    if (!checklistId) return;
    setLoading(true);
    try {
      const r = await apiFetch(`/manager/analytics/checklist?checklist_id=${checklistId}&start_date=${start}&end_date=${end}`, token);
      const d = await r.json();
      if (r.ok) {
        setOverall({ pct: d.overall_pct, completed: d.completed, expected: d.expected });
        setSeries(d.series || []);
      }
    } finally { setLoading(false); }
  }, [token, checklistId, start, end]);

  useEffect(() => { loadStores(); }, [loadStores]);
  useEffect(() => { loadChecklists(); }, [loadChecklists]);
  useEffect(() => { loadAnalytics(); }, [loadAnalytics]);
  useFocusEffect(useCallback(() => { loadAnalytics(); }, [loadAnalytics]));

  const setPreset = (n: number) => {
    const e = new Date();
    const s = new Date(); s.setDate(e.getDate() - (n - 1));
    setStart(fmtDate(s)); setEnd(fmtDate(e));
  };

  const openDay = async (date: string) => {
    setDayOpen(date); setDayLoading(true); setDaySubs([]);
    try {
      const r = await apiFetch(`/manager/analytics/checklist-day?checklist_id=${checklistId}&date=${date}`, token);
      const d = await r.json();
      setDaySubs(d.rows || []);
    } finally { setDayLoading(false); }
  };

  const exportCsv = async () => {
    if (!checklistId) return;
    const url = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api/manager/analytics/export?checklist_id=${checklistId}&start_date=${start}&end_date=${end}`;
    try {
      const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return;
      const text = await r.text();
      if (Platform.OS === "web" && typeof window !== "undefined") {
        const blob = new Blob([text], { type: "text/csv" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `analytics_${start}_to_${end}.csv`;
        a.click();
      } else {
        // mobile: open as data URI in browser
        const Linking = await import("expo-linking");
        const dataUri = `data:text/csv;base64,${typeof btoa !== "undefined" ? btoa(unescape(encodeURIComponent(text))) : text}`;
        Linking.openURL(dataUri).catch(() => {});
      }
    } catch (e) { console.warn(e); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}><Text style={styles.title}>DEEP ANALYTICS</Text></View>

      <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }}>

        <Text style={styles.label}>STORE</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {stores.map((s) => (
            <Pressable
              key={s.id}
              testID={`an-store-${s.id}`}
              onPress={() => setStoreId(s.id)}
              style={[styles.chip, storeId === s.id && styles.chipActive]}>
              <Text style={[styles.chipText, storeId === s.id && styles.chipTextActive]}>{s.name}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <Text style={styles.label}>CHECKLIST</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {checklists.map((c) => (
            <Pressable
              key={c.id}
              testID={`an-cl-${c.id}`}
              onPress={() => setChecklistId(c.id)}
              style={[styles.chip, checklistId === c.id && styles.chipActive]}>
              <Text style={[styles.chipText, checklistId === c.id && styles.chipTextActive]}>{c.name}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <Text style={styles.label}>DATE RANGE</Text>
        <View style={styles.dateRow}>
          <TextInput testID="an-start" value={start} onChangeText={setStart} placeholder="YYYY-MM-DD" style={[styles.input, { flex: 1 }]} placeholderTextColor="#9CA3AF" />
          <TextInput testID="an-end" value={end} onChangeText={setEnd} placeholder="YYYY-MM-DD" style={[styles.input, { flex: 1 }]} placeholderTextColor="#9CA3AF" />
        </View>
        <View style={styles.presetRow}>
          {[1, 7, 30].map((n) => (
            <Pressable key={n} testID={`an-preset-${n}d`} onPress={() => setPreset(n)} style={styles.preset}>
              <Text style={styles.presetText}>{n === 1 ? "TODAY" : `${n}D`}</Text>
            </Pressable>
          ))}
          <Pressable testID="an-apply" onPress={loadAnalytics} style={styles.applyBtn}>
            <Text style={styles.applyText}>APPLY</Text>
          </Pressable>
          <Pressable testID="an-export" onPress={exportCsv} style={styles.exportBtn}>
            <Ionicons name="download-outline" size={14} color="#fff" />
            <Text style={styles.applyText}>CSV</Text>
          </Pressable>
        </View>

        {loading ? (
          <View style={styles.loader}><ActivityIndicator size="large" color={theme.colors.brand} /></View>
        ) : overall ? (
          <>
            <Pressable
              testID="an-overall-card"
              onPress={() => series[0] && openDay(series[series.length - 1].date)}
              style={styles.overallCard}>
              <Text style={styles.overallLabel}>OVERALL COMPLETION</Text>
              <Text style={styles.overallPct}>{overall.pct.toFixed(1)}%</Text>
              <Text style={styles.overallMeta}>{overall.completed}/{overall.expected} TASKS · TAP A DAY FOR SUBMISSIONS</Text>
              <View style={styles.barOuter}><View style={[styles.barInner, { width: `${overall.pct}%` }]} /></View>
            </Pressable>

            <Text style={styles.label}>DAY-BY-DAY BREAKDOWN</Text>
            {series.map((d) => (
              <Pressable
                key={d.date}
                testID={`an-day-${d.date}`}
                onPress={() => openDay(d.date)}
                style={styles.dayRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.dayDate}>{d.date}</Text>
                  <Text style={styles.dayMeta}>{d.completed}/{d.expected} TASKS</Text>
                </View>
                <Text style={styles.dayPct}>{d.pct.toFixed(0)}%</Text>
                <Ionicons name="chevron-forward" size={18} color={theme.colors.brand} />
              </Pressable>
            ))}
          </>
        ) : null}
      </ScrollView>

      <Modal transparent visible={dayOpen !== null} animationType="slide" onRequestClose={() => setDayOpen(null)}>
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitle}>SUBMISSIONS</Text>
                <Text style={styles.sheetSub}>{dayOpen}</Text>
              </View>
              <Pressable testID="an-day-close" onPress={() => setDayOpen(null)} style={styles.closeBtn}>
                <Ionicons name="close" size={22} color={theme.colors.onSurface} />
              </Pressable>
            </View>
            {dayLoading ? (
              <View style={styles.loader}><ActivityIndicator size="large" color={theme.colors.brand} /></View>
            ) : daySubs.length === 0 ? (
              <Text style={styles.emptySheet}>NO SUBMISSIONS THIS DAY</Text>
            ) : (
              <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 60 }}>
                {daySubs.map((s) => (
                  <View key={s.id} style={[styles.sub, s.is_test && styles.subTest]} testID={`an-sub-${s.id}`}>
                    <View style={styles.subTop}>
                      <Text style={styles.subTitle} numberOfLines={1}>{s.task_title}</Text>
                      {s.is_test && <View style={styles.testTag}><Text style={styles.testTagText}>TEST</Text></View>}
                    </View>
                    <Text style={styles.subMeta}>{s.user_name} · {new Date(s.completed_at).toLocaleTimeString()} · {s.on_time ? "ON-TIME" : "LATE"}</Text>
                    {s.has_photo && s.photo_base64 ? (
                      <Pressable onPress={() => setPhotoUri(`data:image/jpeg;base64,${s.photo_base64}`)}>
                        <Image source={{ uri: `data:image/jpeg;base64,${s.photo_base64}` }} style={styles.thumb} resizeMode="cover" />
                      </Pressable>
                    ) : (
                      <View style={styles.noPhoto}><Text style={styles.noPhotoText}>NO PHOTO</Text></View>
                    )}
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* fullscreen photo viewer */}
      <Modal transparent visible={!!photoUri} animationType="fade" onRequestClose={() => setPhotoUri(null)}>
        <Pressable onPress={() => setPhotoUri(null)} style={styles.photoModal}>
          {photoUri && <Image source={{ uri: photoUri }} style={styles.photoFull} resizeMode="contain" />}
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  title: { fontSize: 18, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginTop: theme.spacing.md, marginBottom: 8 },
  chipRow: { gap: 8, paddingRight: theme.spacing.md },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard, flexShrink: 0 },
  chipActive: { backgroundColor: theme.colors.surfaceInverse, borderColor: theme.colors.surfaceInverse },
  chipText: { fontSize: 12, fontWeight: "800", color: theme.colors.onSurface },
  chipTextActive: { color: "#fff" },
  dateRow: { flexDirection: "row", gap: 8 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 10, fontSize: 13, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surfaceCard },
  presetRow: { flexDirection: "row", marginTop: theme.spacing.sm, gap: 6 },
  preset: { flex: 1, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingVertical: 8, alignItems: "center", backgroundColor: theme.colors.surfaceCard },
  presetText: { fontSize: 10, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  applyBtn: { flex: 1.5, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingVertical: 8, alignItems: "center", backgroundColor: theme.colors.brand },
  applyText: { fontSize: 10, fontWeight: "900", letterSpacing: 1, color: "#fff" },
  exportBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingVertical: 8, backgroundColor: theme.colors.success },
  loader: { padding: 30, alignItems: "center" },
  overallCard: { marginTop: theme.spacing.lg, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.lg, backgroundColor: theme.colors.surfaceInverse },
  overallLabel: { color: theme.colors.lightPurple, fontSize: 11, fontWeight: "800", letterSpacing: 1.5 },
  overallPct: { color: theme.colors.accent, fontSize: 48, fontWeight: "900", marginTop: 4, letterSpacing: -1 },
  overallMeta: { color: "#fff", fontSize: 11, fontWeight: "700", marginBottom: theme.spacing.md },
  barOuter: { height: 10, backgroundColor: "rgba(255,255,255,0.15)", borderWidth: 2, borderColor: "#fff", overflow: "hidden" },
  barInner: { height: "100%", backgroundColor: theme.colors.accent },
  dayRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: theme.spacing.md, borderWidth: 2, borderColor: theme.colors.borderStrong, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  dayDate: { fontSize: 13, fontWeight: "900", color: theme.colors.onSurface },
  dayMeta: { fontSize: 11, color: theme.colors.onSurfaceSecondary, fontWeight: "700", marginTop: 2 },
  dayPct: { fontSize: 18, fontWeight: "900", color: theme.colors.brand },

  sheetBackdrop: { flex: 1, backgroundColor: theme.colors.overlay, justifyContent: "flex-end" },
  sheet: { backgroundColor: theme.colors.surface, borderTopWidth: 2, borderColor: theme.colors.borderStrong, maxHeight: "85%" },
  sheetHeader: { flexDirection: "row", alignItems: "center", padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  sheetTitle: { fontSize: 16, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  sheetSub: { fontSize: 11, fontWeight: "700", color: theme.colors.onSurfaceSecondary, letterSpacing: 1, marginTop: 2 },
  closeBtn: { padding: 6 },
  emptySheet: { padding: theme.spacing.xl, textAlign: "center", fontWeight: "900", color: theme.colors.onSurfaceSecondary, letterSpacing: 1 },
  sub: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: theme.spacing.md, backgroundColor: theme.colors.surfaceCard },
  subTest: { borderColor: theme.colors.warning, backgroundColor: "#FFF8E1" },
  subTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  subTitle: { fontSize: 14, fontWeight: "900", color: theme.colors.onSurface, flex: 1 },
  testTag: { backgroundColor: theme.colors.warning, paddingHorizontal: 6, paddingVertical: 2 },
  testTagText: { fontSize: 9, fontWeight: "900", color: "#fff", letterSpacing: 1 },
  subMeta: { fontSize: 11, color: theme.colors.onSurfaceSecondary, fontWeight: "700", marginTop: 4 },
  thumb: { width: "100%", height: 160, marginTop: theme.spacing.sm, borderWidth: 2, borderColor: theme.colors.borderStrong },
  noPhoto: { padding: 18, alignItems: "center", borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.border, marginTop: theme.spacing.sm },
  noPhotoText: { fontSize: 10, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurfaceSecondary },

  photoModal: { flex: 1, backgroundColor: "rgba(0,0,0,0.95)", alignItems: "center", justifyContent: "center" },
  photoFull: { width: "100%", height: "100%" },
});
