// Staff Training tab — read-only, accordion grouped by category.
import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Image, Modal, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { WebView } from "react-native-webview";
import { VideoView, useVideoPlayer } from "expo-video";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { useI18n } from "@/src/contexts/I18nContext";
import { theme } from "@/src/theme";

type Mat = { id: string; title: string; category: string; file_type: "pdf" | "image" | "video"; created_at: string };

function VideoPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => { p.play(); });
  return <VideoView player={player} style={{ width: "100%", height: 240 }} contentFit="contain" nativeControls />;
}

export default function StaffTraining() {
  const { token } = useAuth();
  const { t } = useI18n();
  const [list, setList] = useState<Mat[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<any | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch("/training", token);
      const d = await r.json();
      setList(Array.isArray(d) ? d.filter((x: Mat) => x.file_type) : []);
    } finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const open = async (m: Mat) => {
    setViewLoading(true); setViewing({ ...m, file_base64: null });
    try {
      const r = await apiFetch(`/training/${m.id}`, token);
      const d = await r.json();
      setViewing(d);
    } finally { setViewLoading(false); }
  };

  const toggle = (cat: string) => {
    const n = new Set(expanded);
    n.has(cat) ? n.delete(cat) : n.add(cat);
    setExpanded(n);
  };

  const grouped: Record<string, Mat[]> = {};
  for (const m of list) {
    if (!grouped[m.category]) grouped[m.category] = [];
    grouped[m.category].push(m);
  }
  const cats = Object.keys(grouped).sort();

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.title}>{t("training").toUpperCase()}</Text>
      </View>
      {loading ? (
        <ActivityIndicator color={theme.colors.brand} style={{ marginTop: 40 }} />
      ) : list.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="school-outline" size={48} color={theme.colors.onSurfaceSecondary} />
          <Text style={styles.emptyText}>NO TRAINING MATERIALS YET</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }}>
          {cats.map((cat) => {
            const items = grouped[cat];
            const on = expanded.has(cat);
            return (
              <View key={cat} style={styles.accordion} testID={`tr-cat-${cat}`}>
                <Pressable onPress={() => toggle(cat)} style={styles.accordHeader}>
                  <Text style={styles.accordTitle}>{cat}</Text>
                  <View style={styles.countTag}><Text style={styles.countText}>{items.length}</Text></View>
                  <Ionicons name={on ? "chevron-up" : "chevron-down"} size={20} color={theme.colors.brand} />
                </Pressable>
                {on && items.map((m) => (
                  <Pressable key={m.id} testID={`tr-item-${m.id}`} onPress={() => open(m)} style={styles.item}>
                    <View style={[styles.tag,
                      m.file_type === "pdf" ? styles.tagPdf : m.file_type === "video" ? styles.tagVid : styles.tagImg]}>
                      <Ionicons name={m.file_type === "pdf" ? "document-text" : m.file_type === "video" ? "play" : "image"} size={14} color="#fff" />
                    </View>
                    <Text style={styles.itemTitle} numberOfLines={2}>{m.title}</Text>
                    <Ionicons name="chevron-forward" size={16} color={theme.colors.brand} />
                  </Pressable>
                ))}
              </View>
            );
          })}
        </ScrollView>
      )}

      <Modal visible={!!viewing} animationType="slide" onRequestClose={() => setViewing(null)}>
        <SafeAreaView style={styles.modSafe} edges={["top", "bottom"]}>
          <View style={styles.modHeader}>
            <Pressable testID="tr-view-close" onPress={() => setViewing(null)} style={styles.hBtn}>
              <Ionicons name="close" size={22} color={theme.colors.onSurface} />
            </Pressable>
            <Text style={styles.modTitle} numberOfLines={1}>{viewing?.title}</Text>
            <View style={styles.hBtn} />
          </View>
          {viewLoading || !viewing?.file_base64 ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              {viewing?.file_base64 === "" ? (
                <Text style={styles.placeholderText}>Preview not available.</Text>
              ) : (
                <ActivityIndicator color={theme.colors.brand} size="large" />
              )}
            </View>
          ) : viewing.file_type === "image" ? (
            <Image source={{ uri: `data:${viewing.mime || "image/jpeg"};base64,${viewing.file_base64}` }}
              style={{ flex: 1 }} resizeMode="contain" />
          ) : viewing.file_type === "pdf" ? (
            Platform.OS === "web" ? (
              <View style={{ flex: 1 }}>
                {/* @ts-ignore */}
                <iframe src={`data:application/pdf;base64,${viewing.file_base64}`} style={{ width: "100%", height: "100%", border: 0 }} />
              </View>
            ) : (
              <WebView source={{ uri: `data:application/pdf;base64,${viewing.file_base64}` }}
                style={{ flex: 1 }} originWhitelist={["*"]} />
            )
          ) : viewing.file_type === "video" ? (
            <View style={{ flex: 1, justifyContent: "center", backgroundColor: "#000" }}>
              <VideoPlayer uri={`data:${viewing.mime || "video/mp4"};base64,${viewing.file_base64}`} />
            </View>
          ) : null}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  title: { fontSize: 18, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: theme.spacing.xl },
  emptyText: { fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurfaceSecondary, marginTop: 12, fontSize: 12 },
  accordion: { borderWidth: 2, borderColor: theme.colors.borderStrong, marginBottom: theme.spacing.md, backgroundColor: theme.colors.surfaceCard },
  accordHeader: { flexDirection: "row", alignItems: "center", padding: theme.spacing.md, gap: 10, backgroundColor: theme.colors.brandTint },
  accordTitle: { flex: 1, fontSize: 14, fontWeight: "900", color: theme.colors.onSurface, letterSpacing: 0.5 },
  countTag: { backgroundColor: theme.colors.brand, paddingHorizontal: 8, paddingVertical: 2 },
  countText: { color: "#fff", fontSize: 11, fontWeight: "900" },
  item: { flexDirection: "row", alignItems: "center", gap: 10, padding: theme.spacing.md, borderTopWidth: 2, borderColor: theme.colors.borderStrong },
  tag: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  tagPdf: { backgroundColor: "#D32F2F" },
  tagVid: { backgroundColor: "#1976D2" },
  tagImg: { backgroundColor: theme.colors.brand },
  itemTitle: { flex: 1, fontSize: 13, fontWeight: "800", color: theme.colors.onSurface },
  modSafe: { flex: 1, backgroundColor: theme.colors.surface },
  modHeader: { flexDirection: "row", alignItems: "center", padding: theme.spacing.md, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  hBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  modTitle: { flex: 1, fontSize: 14, fontWeight: "900", color: theme.colors.onSurface, textAlign: "center" },
  placeholderText: { fontWeight: "700", color: theme.colors.onSurfaceSecondary },
});
