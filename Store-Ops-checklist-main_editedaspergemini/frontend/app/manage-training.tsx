// Manage Training Materials (Owner / Manager)
import React, { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TextInput, Pressable, ActivityIndicator,
  KeyboardAvoidingView, Platform, Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";

type Mat = { id: string; title: string; category: string; file_type: string; created_by_name?: string; created_at: string };

const FILE_TYPES = ["pdf", "image", "video"] as const;
type FT = typeof FILE_TYPES[number];

export default function ManageTraining() {
  const { token } = useAuth();
  const router = useRouter();
  const [list, setList] = useState<Mat[]>([]);
  const [cats, setCats] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [newCat, setNewCat] = useState("");
  const [ftype, setFtype] = useState<FT>("pdf");
  const [base64, setBase64] = useState<string | null>(null);
  const [fileUrl, setFileUrl] = useState("");
  const [mime, setMime] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [lr, cr] = await Promise.all([
        apiFetch("/training", token).then((r) => r.json()),
        apiFetch("/training/categories/list", token).then((r) => r.json()),
      ]);
      setList(Array.isArray(lr) ? lr : []);
      setCats((cr?.categories || []) as string[]);
    } finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const pick = async () => {
    setMsg(null);
    try {
      if (ftype === "pdf") {
        const r = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true });
        if (r.canceled) return;
        const a = r.assets?.[0]; if (!a?.uri) return;
        const resp = await fetch(a.uri);
        const blob = await resp.blob();
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = (reader.result as string) || "";
          const b64 = result.split(",")[1] || "";
          setBase64(b64); setMime(a.mimeType || "application/pdf"); setFileName(a.name);
        };
        reader.readAsDataURL(blob);
      } else {
        const mediaTypes = ftype === "image" ? ImagePicker.MediaTypeOptions.Images : ImagePicker.MediaTypeOptions.Videos;
        const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes, base64: ftype === "image", quality: 0.6 });
        if (r.canceled) return;
        const a = r.assets?.[0]; if (!a) return;
        if (ftype === "image") {
          setBase64(a.base64 || ""); setMime(a.mimeType || "image/jpeg"); setFileName(a.fileName || "image.jpg");
        } else {
          const resp = await fetch(a.uri);
          const blob = await resp.blob();
          const reader = new FileReader();
          reader.onloadend = () => {
            const result = (reader.result as string) || "";
            const b64 = result.split(",")[1] || "";
            setBase64(b64); setMime(a.mimeType || "video/mp4"); setFileName(a.fileName || "video.mp4");
          };
          reader.readAsDataURL(blob);
        }
      }
    } catch (e: any) {
      setMsg({ type: "err", text: e.message || "Pick failed" });
    }
  };

  const submit = async () => {
    setMsg(null);
    const cat = (category || newCat).trim();
    if (!title.trim()) return setMsg({ type: "err", text: "Title required" });
    if (!cat) return setMsg({ type: "err", text: "Category required" });
    if (!base64 && !fileUrl.trim()) return setMsg({ type: "err", text: "Pick a file or enter a link" });
    setBusy(true);
    try {
      const r = await apiFetch("/training", token, {
        method: "POST",
        body: JSON.stringify({ 
          title: title.trim(), 
          category: cat, 
          file_type: ftype, 
          file_base64: base64 || null, 
          file_url: fileUrl.trim() || null,
          mime 
        }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.detail || "Failed"); }
      setMsg({ type: "ok", text: "MATERIAL UPLOADED" });
      setTitle(""); setNewCat(""); setBase64(null); setFileUrl(""); setMime(null); setFileName(null);
      await load();
    } catch (e: any) { setMsg({ type: "err", text: e.message }); }
    finally { setBusy(false); }
  };

  const del = async (id: string) => {
    const ok = await new Promise<boolean>((res) =>
      Alert.alert("Delete?", "Remove this training material?", [
        { text: "Cancel", onPress: () => res(false) },
        { text: "Delete", style: "destructive", onPress: () => res(true) },
      ])
    );
    if (!ok) return;
    const r = await apiFetch(`/training/${id}`, token, { method: "DELETE" });
    if (r.ok) await load();
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable testID="tr-back" onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={theme.colors.onSurface} />
        </Pressable>
        <Text style={styles.title}>MANAGE TRAINING</Text>
        <View style={{ width: 40 }} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">

          <Text style={styles.sectionTitle}>EXISTING MATERIALS ({list.length})</Text>
          {loading ? <ActivityIndicator color={theme.colors.brand} /> : list.length === 0 ? (
            <Text style={styles.empty}>No materials yet.</Text>
          ) : list.map((m) => (
            <View key={m.id} style={styles.row} testID={`tr-row-${m.id}`}>
              <View style={[styles.tag, m.file_type === "pdf" ? styles.tagPdf : m.file_type === "video" ? styles.tagVid : styles.tagImg]}>
                <Ionicons name={m.file_type === "pdf" ? "document-text" : m.file_type === "video" ? "videocam" : "image"} size={16} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>{m.title}</Text>
                <Text style={styles.rowMeta}>{m.category} · {m.file_type.toUpperCase()}</Text>
              </View>
              <Pressable testID={`tr-del-${m.id}`} onPress={() => del(m.id)} style={styles.delBtn}>
                <Ionicons name="trash" size={16} color="#fff" />
              </Pressable>
            </View>
          ))}

          <Text style={styles.sectionTitle}>ADD NEW MATERIAL</Text>

          <Text style={styles.label}>TITLE *</Text>
          <TextInput testID="tr-title" value={title} onChangeText={setTitle} placeholder="SOP: Opening Procedure"
            style={styles.input} placeholderTextColor="#9CA3AF" />

          <Text style={styles.label}>CATEGORY *</Text>
          {cats.length > 0 && (
            <View style={styles.chipWrap}>
              {cats.map((c) => (
                <Pressable key={c} testID={`tr-cat-${c}`} onPress={() => { setCategory(c); setNewCat(""); }}
                  style={[styles.chip, category === c && styles.chipOn]}>
                  <Text style={[styles.chipText, category === c && { color: "#fff" }]}>{c}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <TextInput testID="tr-newcat" value={newCat} onChangeText={(v) => { setNewCat(v); setCategory(""); }}
            placeholder="+ Or type a new category"
            style={[styles.input, { marginTop: 6 }]} placeholderTextColor="#9CA3AF" />

          <Text style={styles.label}>FILE TYPE *</Text>
          <View style={styles.segRow}>
            {FILE_TYPES.map((f) => (
              <Pressable key={f} testID={`tr-ft-${f}`} onPress={() => { setFtype(f); setBase64(null); setFileName(null); setFileUrl(""); }}
                style={[styles.seg, ftype === f && styles.segActive]}>
                <Text style={[styles.segText, ftype === f && styles.segTextActive]}>{f.toUpperCase()}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={[styles.label, { marginTop: 24 }]}>FILE LINK (RECOMMENDED FOR VIDEO)</Text>
          <TextInput 
            testID="tr-url" 
            value={fileUrl} 
            onChangeText={(v) => { setFileUrl(v); setBase64(null); setFileName(null); }} 
            placeholder="Paste Google Drive or YouTube link here..."
            style={[styles.input, { marginBottom: 12 }]} 
            placeholderTextColor="#9CA3AF" 
          />

          <Text style={[styles.label, { textAlign: 'center', marginVertical: 8, color: theme.colors.onSurfaceSecondary }]}>— OR —</Text>

          <Pressable testID="tr-pick" onPress={() => { pick(); setFileUrl(""); }} style={styles.pickBtn}>
            <Ionicons name="cloud-upload-outline" size={18} color="#fff" />
            <Text style={styles.pickText}>{fileName ? `FILE: ${fileName}` : "UPLOAD FILE DIRECTLY"}</Text>
          </Pressable>

          {msg && (
            <View style={[styles.msg, msg.type === "ok" ? styles.msgOk : styles.msgErr]}>
              <Text style={styles.msgText}>{msg.text}</Text>
            </View>
          )}

          <Pressable testID="tr-submit" onPress={submit} disabled={busy} style={[styles.submit, busy && { opacity: 0.5 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>SAVE TRAINING MATERIAL</Text>}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: "row", alignItems: "center", padding: theme.spacing.md, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 16, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface, textAlign: "center" },
  sectionTitle: { fontSize: 12, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurfaceSecondary, marginTop: theme.spacing.md, marginBottom: theme.spacing.sm, borderBottomWidth: 2, borderColor: theme.colors.borderStrong, paddingBottom: 4 },
  empty: { fontSize: 12, color: theme.colors.onSurfaceSecondary, fontWeight: "700", padding: theme.spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, marginBottom: -2, backgroundColor: theme.colors.surfaceCard },
  tag: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  tagPdf: { backgroundColor: "#D32F2F" },
  tagVid: { backgroundColor: "#1976D2" },
  tagImg: { backgroundColor: theme.colors.brand },
  rowTitle: { fontSize: 13, fontWeight: "900", color: theme.colors.onSurface },
  rowMeta: { fontSize: 11, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 2 },
  delBtn: { padding: 8, backgroundColor: theme.colors.error },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginTop: theme.spacing.md, marginBottom: 6 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 12, fontSize: 14, color: theme.colors.onSurface, fontWeight: "700", backgroundColor: theme.colors.surfaceCard },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard },
  chipOn: { backgroundColor: theme.colors.brand, borderColor: theme.colors.brand },
  chipText: { fontSize: 12, fontWeight: "800", color: theme.colors.onSurface },
  segRow: { flexDirection: "row" },
  seg: { flex: 1, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingVertical: 12, alignItems: "center", marginRight: -2, backgroundColor: theme.colors.surfaceCard },
  segActive: { backgroundColor: theme.colors.surfaceInverse },
  segText: { fontSize: 11, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  segTextActive: { color: "#fff" },
  pickBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: theme.colors.brand, paddingVertical: 14, borderWidth: 2, borderColor: theme.colors.borderStrong },
  pickText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  msg: { marginTop: theme.spacing.lg, padding: 12, borderWidth: 2 },
  msgOk: { backgroundColor: theme.colors.success, borderColor: theme.colors.borderStrong },
  msgErr: { backgroundColor: theme.colors.error, borderColor: theme.colors.borderStrong },
  msgText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  submit: { marginTop: theme.spacing.xl, backgroundColor: theme.colors.surfaceInverse, paddingVertical: 18, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  submitText: { color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 1.5 },
});