import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, Pressable, ActivityIndicator, Platform, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useAuth, apiFetch } from "@/src/contexts/AuthContext";
import { useI18n } from "@/src/contexts/I18nContext";
import { theme } from "@/src/theme";
import { enqueue, markOptimisticComplete } from "@/src/services/offlineQueue";

export default function CameraScreen() {
  const { taskId, taskTitle, requirePhoto } = useLocalSearchParams<{ taskId: string; taskTitle: string; requirePhoto: string }>();
  const { token, user, testMode } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const camRef = useRef<CameraView | null>(null);
  const [perm, requestPerm] = useCameraPermissions();
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(new Date());

  const mustPhoto = requirePhoto === "1";

  useEffect(() => {
    const tm = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(tm);
  }, []);

  useEffect(() => {
    if (perm && !perm.granted) requestPerm();
  }, [perm, requestPerm]);

  const capture = async () => {
    if (!camRef.current) return;
    setBusy(true);
    try {
      const p = await camRef.current.takePictureAsync({ base64: true, quality: 0.5 });
      if (p?.base64) setPhoto(p.base64);
    } catch (e: any) {
      setErr(e.message || "Capture failed");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    setErr(null);
    setBusy(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") throw new Error(t("geofence_denied"));
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });

      const body = {
        task_id: taskId,
        photo_base64: photo,
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        is_test: testMode,
      };
      const r = await apiFetch("/staff/tasks/complete", token, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.detail || "Submit failed");
      }
      router.back();
    } catch (e: any) {
      const msg = String(e?.message || "");
      const isNetwork = msg.toLowerCase().includes("network") || msg.toLowerCase().includes("fetch") || msg.toLowerCase().includes("failed");
      if (isNetwork && photo) {
        try {
          const today = new Date().toISOString().slice(0, 10);
          await markOptimisticComplete(String(taskId), today);
          // Re-fetch location best-effort
          let lat = 0, lng = 0;
          try {
            const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            lat = loc.coords.latitude; lng = loc.coords.longitude;
          } catch {}
          await enqueue({
            path: "/staff/tasks/complete",
            payload: { task_id: taskId, photo_base64: photo, latitude: lat, longitude: lng, is_test: !!testMode },
            token: token || "",
            task_title: String(taskTitle),
          });
          setErr("OFFLINE — SAVED LOCALLY · SYNC PENDING");
          setTimeout(() => router.back(), 800);
          return;
        } catch {}
      }
      setErr(msg || "Submit failed");
    } finally {
      setBusy(false);
    }
  };

  const ts = `${now.toLocaleDateString()} ${now.toLocaleTimeString()}`;
  const isWeb = Platform.OS === "web";

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable testID="camera-back" onPress={() => router.back()} style={styles.headerBtn}>
          <Ionicons name="close" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>{taskTitle}</Text>
        <View style={styles.headerBtn} />
      </View>

      <View style={styles.cameraBox}>
        {photo ? (
          <Image source={{ uri: `data:image/jpeg;base64,${photo}` }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : isWeb ? (
          <View style={styles.webFallback}>
            <Ionicons name="camera-outline" size={64} color="#fff" />
            <Text style={styles.webFallbackText}>Camera preview unavailable on web. Test on Expo Go mobile.</Text>
            {!mustPhoto && (
              <Pressable testID="skip-photo-web" onPress={submit} style={styles.skipBtn}>
                <Text style={styles.skipText}>SUBMIT WITHOUT PHOTO</Text>
              </Pressable>
            )}
          </View>
        ) : perm?.granted ? (
          <CameraView
            ref={(r) => { camRef.current = r; }}
            style={StyleSheet.absoluteFill}
            facing="back"
          />
        ) : (
          <View style={styles.webFallback}>
            <Ionicons name="camera-outline" size={64} color="#fff" />
            <Text style={styles.webFallbackText}>Camera permission needed</Text>
            <Pressable onPress={requestPerm} style={styles.skipBtn}>
              <Text style={styles.skipText}>GRANT PERMISSION</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.watermark} pointerEvents="none">
          <Text style={styles.wmText}>{user?.name}</Text>
          <Text style={styles.wmTextSmall}>{ts}</Text>
        </View>

        <View style={styles.galleryLockBadge} pointerEvents="none" testID="gallery-locked-badge">
          <Ionicons name="lock-closed" size={12} color="#fff" />
          <Text style={styles.galleryLockText}>GALLERY LOCKED · LIVE ONLY</Text>
        </View>
      </View>

      {err && <Text testID="camera-error" style={styles.err}>{err}</Text>}

      <View style={styles.footer}>
        {!photo ? (
          <Pressable
            testID="camera-capture"
            disabled={busy || isWeb}
            onPress={capture}
            style={[styles.captureBtn, (busy || isWeb) && { opacity: 0.4 }]}>
            <View style={styles.captureInner} />
          </Pressable>
        ) : (
          <View style={styles.actionsRow}>
            <Pressable testID="camera-retake" onPress={() => setPhoto(null)} style={[styles.actionBtn, { backgroundColor: theme.colors.surfaceInverse }]}>
              <Text style={styles.actionText}>{t("retake")}</Text>
            </Pressable>
            <Pressable testID="camera-submit" disabled={busy} onPress={submit} style={[styles.actionBtn, { backgroundColor: theme.colors.brand }]}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.actionText}>{t("submit")}</Text>}
            </Pressable>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#000" },
  header: { flexDirection: "row", alignItems: "center", padding: theme.spacing.md, backgroundColor: "#000" },
  headerBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { flex: 1, color: "#fff", fontWeight: "900", textAlign: "center", fontSize: 14 },
  cameraBox: { flex: 1, position: "relative", backgroundColor: "#111" },
  webFallback: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", padding: theme.spacing.xl },
  webFallbackText: { color: "#fff", textAlign: "center", marginTop: theme.spacing.md, fontWeight: "700" },
  skipBtn: { marginTop: theme.spacing.lg, borderWidth: 2, borderColor: "#fff", paddingHorizontal: 16, paddingVertical: 12 },
  skipText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  watermark: { position: "absolute", bottom: 12, left: 12, backgroundColor: "rgba(24,24,27,0.85)", paddingHorizontal: 10, paddingVertical: 6, borderWidth: 2, borderColor: "#fff" },
  wmText: { color: "#fff", fontWeight: "900", fontSize: 13 },
  wmTextSmall: { color: "#fff", fontWeight: "700", fontSize: 10, marginTop: 2 },
  galleryLockBadge: { position: "absolute", top: 12, right: 12, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#D32F2F", paddingHorizontal: 8, paddingVertical: 4, borderWidth: 2, borderColor: "#fff" },
  galleryLockText: { color: "#fff", fontWeight: "900", fontSize: 10, letterSpacing: 1 },
  err: { color: "#fff", backgroundColor: theme.colors.error, padding: 10, fontWeight: "800", textAlign: "center" },
  footer: { padding: theme.spacing.lg, backgroundColor: "#000", alignItems: "center" },
  captureBtn: { width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  captureInner: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#fff" },
  actionsRow: { flexDirection: "row", gap: 12, width: "100%" },
  actionBtn: { flex: 1, paddingVertical: 16, alignItems: "center", borderWidth: 2, borderColor: "#fff" },
  actionText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
});
