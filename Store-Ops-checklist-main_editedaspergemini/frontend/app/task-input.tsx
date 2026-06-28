// Dynamic task input screen for BOOLEAN and NUMERIC task types.
// Photo tasks still use /camera. Cross-midnight, geofence, sandbox preserved.
import React, { useState } from "react";
import {
  View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator,
  KeyboardAvoidingView, Platform, ScrollView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useAuth } from "@/src/contexts/AuthContext";
import { useI18n } from "@/src/contexts/I18nContext";
import { theme } from "@/src/theme";
import { enqueue, drain, markOptimisticComplete } from "@/src/services/offlineQueue";

export default function TaskInput() {
  const params = useLocalSearchParams<{
    taskId: string; taskTitle: string; taskType: "boolean" | "numeric";
    numericUnit?: string;
  }>();
  const { token, testMode } = useAuth();
  const { t } = useI18n();
  const router = useRouter();

  const isBoolean = params.taskType === "boolean";
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [reason, setReason] = useState("");
  const [numeric, setNumeric] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [offlineMsg, setOfflineMsg] = useState<string | null>(null);

  const canSubmit = isBoolean
    ? (answer === true || (answer === false && reason.trim().length > 0))
    : (numeric.trim().length > 0 && !isNaN(Number(numeric)));

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true); setErr(null); setOfflineMsg(null);

    let lat = 0, lng = 0;
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") throw new Error(t("geofence_denied"));
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      lat = loc.coords.latitude; lng = loc.coords.longitude;
    } catch (e: any) {
      // If location fails, fall back to (0,0) — server may reject if not test mode
      lat = 0; lng = 0;
    }

    const payload: Record<string, any> = {
      task_id: params.taskId,
      latitude: lat,
      longitude: lng,
      is_test: !!testMode,
    };
    if (isBoolean) {
      payload.boolean_value = answer;
      if (answer === false) payload.boolean_reason = reason.trim();
    } else {
      payload.numeric_value = Number(numeric);
    }

    try {
      const r = await fetch(`${process.env.EXPO_PUBLIC_BACKEND_URL}/api/staff/tasks/complete`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.detail || "Submit failed");
      }
      router.back();
    } catch (e: any) {
      // Offline / network error → queue for later sync
      const msg = String(e?.message || "");
      const isNetwork = msg.toLowerCase().includes("network") || msg.toLowerCase().includes("fetch");
      if (isNetwork) {
        const today = new Date().toISOString().slice(0, 10);
        await markOptimisticComplete(params.taskId, today);
        await enqueue({
          path: "/staff/tasks/complete",
          payload, token: token || "",
          task_title: params.taskTitle,
        });
        setOfflineMsg(t("offline_saved"));
        setTimeout(() => router.back(), 700);
      } else {
        setErr(msg || "Submit failed");
      }
    } finally {
      setBusy(false);
    }
  };

  const trySync = async () => {
    const res = await drain();
    setOfflineMsg(`${t("sync_now")} → ${res.pushed} pushed · ${res.remaining} pending`);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable testID="ti-back" onPress={() => router.back()} style={styles.hBtn}>
          <Ionicons name="close" size={22} color={theme.colors.onSurface} />
        </Pressable>
        <Text style={styles.title} numberOfLines={2}>{params.taskTitle}</Text>
        <View style={styles.hBtn} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }} keyboardShouldPersistTaps="handled">

          {isBoolean ? (
            <>
              <Text style={styles.bigQ}>{t("completed_q")}</Text>
              <View style={styles.ynRow}>
                <Pressable
                  testID="ti-yes"
                  onPress={() => { setAnswer(true); setReason(""); }}
                  style={[styles.ynBtn, styles.yesBtn, answer === true && styles.yesBtnOn]}>
                  <Ionicons name="checkmark-circle" size={32} color={answer === true ? "#fff" : theme.colors.success} />
                  <Text style={[styles.ynLabel, answer === true && styles.ynLabelOn]}>{t("yes")}</Text>
                </Pressable>
                <Pressable
                  testID="ti-no"
                  onPress={() => setAnswer(false)}
                  style={[styles.ynBtn, styles.noBtn, answer === false && styles.noBtnOn]}>
                  <Ionicons name="close-circle" size={32} color={answer === false ? "#fff" : theme.colors.error} />
                  <Text style={[styles.ynLabel, answer === false && styles.ynLabelOn]}>{t("no")}</Text>
                </Pressable>
              </View>

              {answer === false && (
                <View style={{ marginTop: theme.spacing.xl }}>
                  <Text style={styles.label}>{t("reason_required").toUpperCase()}</Text>
                  <TextInput
                    testID="ti-reason"
                    value={reason}
                    onChangeText={setReason}
                    placeholder={t("reason_placeholder")}
                    placeholderTextColor="#9CA3AF"
                    multiline
                    numberOfLines={4}
                    style={styles.reason}
                    autoFocus
                  />
                  <Text style={styles.hint}>Submission blocked until a reason is entered.</Text>
                </View>
              )}
            </>
          ) : (
            <>
              <Text style={styles.bigQ}>{t("numeric_value")}</Text>
              <View style={styles.numWrap}>
                <TextInput
                  testID="ti-numeric"
                  value={numeric}
                  onChangeText={(v) => setNumeric(v.replace(/[^0-9.\-]/g, ""))}
                  placeholder="0"
                  placeholderTextColor="#9CA3AF"
                  keyboardType="numeric"
                  style={styles.numInput}
                  autoFocus
                />
                {params.numericUnit ? (
                  <Text style={styles.numUnit}>{params.numericUnit}</Text>
                ) : null}
              </View>
            </>
          )}

          {err && <Text testID="ti-err" style={styles.err}>{err}</Text>}
          {offlineMsg && <Text testID="ti-offline" style={styles.offline}>{offlineMsg}</Text>}

          <Pressable
            testID="ti-submit"
            onPress={submit}
            disabled={!canSubmit || busy}
            style={[styles.submit, (!canSubmit || busy) && { opacity: 0.45 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : (
              <Text style={styles.submitText}>{t("submit_answer")}</Text>
            )}
          </Pressable>

          <Pressable testID="ti-sync" onPress={trySync} style={styles.syncBtn}>
            <Ionicons name="cloud-upload-outline" size={16} color={theme.colors.brand} />
            <Text style={styles.syncText}>{t("sync_now")}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { flexDirection: "row", alignItems: "center", padding: theme.spacing.md, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  hBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontWeight: "900", fontSize: 15, color: theme.colors.onSurface, textAlign: "center", letterSpacing: 0.5 },
  bigQ: { fontSize: 22, fontWeight: "900", color: theme.colors.onSurface, textAlign: "center", marginTop: theme.spacing.xl, marginBottom: theme.spacing.xl, letterSpacing: 0.5 },
  ynRow: { flexDirection: "row", gap: 14 },
  ynBtn: { flex: 1, paddingVertical: 36, alignItems: "center", borderWidth: 3, borderColor: theme.colors.borderStrong, gap: 8 },
  yesBtn: { backgroundColor: "#E8F5E9" },
  yesBtnOn: { backgroundColor: theme.colors.success, borderColor: theme.colors.success },
  noBtn: { backgroundColor: "#FFEBEE" },
  noBtnOn: { backgroundColor: theme.colors.error, borderColor: theme.colors.error },
  ynLabel: { fontWeight: "900", fontSize: 18, color: theme.colors.onSurface, letterSpacing: 1 },
  ynLabelOn: { color: "#fff" },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginBottom: 6 },
  reason: { borderWidth: 2, borderColor: theme.colors.error, padding: 14, fontSize: 14, color: theme.colors.onSurface, backgroundColor: theme.colors.surfaceCard, minHeight: 96, textAlignVertical: "top" },
  hint: { fontSize: 11, fontWeight: "700", color: theme.colors.error, marginTop: 6 },
  numWrap: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 3, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surfaceCard, padding: 12 },
  numInput: { flex: 1, fontSize: 36, fontWeight: "900", color: theme.colors.onSurface, textAlign: "center", padding: 16 },
  numUnit: { fontSize: 22, fontWeight: "900", color: theme.colors.brand, paddingRight: 12 },
  err: { color: "#fff", backgroundColor: theme.colors.error, padding: 10, marginTop: theme.spacing.md, fontWeight: "800" },
  offline: { color: "#fff", backgroundColor: theme.colors.warning, padding: 10, marginTop: theme.spacing.md, fontWeight: "800" },
  submit: { marginTop: theme.spacing.xl, backgroundColor: theme.colors.brand, paddingVertical: 18, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  submitText: { color: "#fff", fontWeight: "900", letterSpacing: 1.5, fontSize: 14 },
  syncBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: theme.spacing.md, paddingVertical: 10, borderWidth: 2, borderColor: theme.colors.brand, backgroundColor: theme.colors.brandTint },
  syncText: { color: theme.colors.brand, fontWeight: "900", fontSize: 11, letterSpacing: 1 },
});
