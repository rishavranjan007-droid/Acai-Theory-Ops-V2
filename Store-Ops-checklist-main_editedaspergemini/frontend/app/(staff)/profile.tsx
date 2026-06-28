import React from "react";
import { View, Text, StyleSheet, Pressable, ScrollView, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/src/contexts/AuthContext";
import { useI18n, Lang } from "@/src/contexts/I18nContext";
import { theme } from "@/src/theme";
import { fireTestNotification } from "@/src/services/notifications";

export default function StaffProfile() {
  const { user, logout, shift, setShift, token } = useAuth();
  const { t, lang, setLang } = useI18n();
  const router = useRouter();
  const [notifMsg, setNotifMsg] = React.useState<string | null>(null);

  const onLogout = async () => {
    if (shift) {
      try {
        await fetch(`${process.env.EXPO_PUBLIC_BACKEND_URL}/api/staff/shifts/end`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {}
      await setShift(null);
    }
    await logout();
    router.replace("/sign-in");
  };

  const onTestNotif = async () => {
    setNotifMsg(null);
    const r = await fireTestNotification();
    setNotifMsg(r.ok
      ? "Sent — you should see a banner in ~5 seconds."
      : r.reason || "Failed");
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.title}>{t("profile").toUpperCase()}</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 }}>
        <View style={styles.card}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{user?.name?.[0] ?? "U"}</Text></View>
          <Text style={styles.name}>{user?.name}</Text>
          <Text style={styles.phone}>{user?.phone}</Text>
          <View style={styles.rolePill}><Text style={styles.roleText}>{(user?.role || "").toUpperCase()}</Text></View>
          {shift?.store_name && (
            <Text style={styles.shiftLine}>SHIFT @ {shift.store_name.toUpperCase()}</Text>
          )}
        </View>

        <Text style={styles.sectionLabel}>{t("language").toUpperCase()}</Text>
        <View style={styles.langGroup}>
          <Pressable testID="profile-lang-en" onPress={() => setLang("en" as Lang)} style={[styles.langOpt, lang === "en" && styles.langOptActive]}>
            <Text style={[styles.langOptText, lang === "en" && styles.langOptTextActive]}>ENGLISH</Text>
          </Pressable>
          <Pressable testID="profile-lang-hi" onPress={() => setLang("hi" as Lang)} style={[styles.langOpt, lang === "hi" && styles.langOptActive]}>
            <Text style={[styles.langOptText, lang === "hi" && styles.langOptTextActive]}>हिंदी</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionLabel}>NOTIFICATIONS</Text>
        <View style={styles.infoBox}>
          <Text style={styles.infoText}>
            Tasks auto-schedule on-device alerts when the window opens and an
            OVERDUE alert if not completed in time. Tap below to fire a test
            notification (mobile only).
          </Text>
        </View>
        <Pressable testID="test-notification-btn" onPress={onTestNotif} style={styles.testNotifBtn}>
          <Ionicons name="notifications" size={18} color="#fff" />
          <Text style={styles.testNotifText}>FIRE TEST NOTIFICATION</Text>
        </Pressable>
        {notifMsg && <Text testID="test-notification-msg" style={styles.notifMsg}>{notifMsg}</Text>}
        {Platform.OS === "web" && (
          <Text style={styles.webHint}>Web preview does not support notifications. Open the app in Expo Go on your phone to test.</Text>
        )}

        <Text style={styles.sectionLabel}>CAMERA POLICY</Text>
        <View style={styles.infoBox}>
          <View style={styles.lockedRow}>
            <Ionicons name="lock-closed" size={16} color={theme.colors.error} />
            <Text style={styles.lockedText}>GALLERY LOCKED</Text>
          </View>
          <Text style={styles.infoText}>
            Task photos are captured **live** through the device camera only.
            Selecting existing images from the gallery is disabled by design —
            this is enforced by using the native camera view directly.
          </Text>
        </View>

        <Pressable testID="logout-button" onPress={onLogout} style={styles.logout}>
          <Ionicons name="log-out-outline" size={20} color="#fff" />
          <Text style={styles.logoutText}>{t("logout")}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  header: { padding: theme.spacing.lg, borderBottomWidth: 2, borderColor: theme.colors.borderStrong },
  title: { fontSize: 18, fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  card: { alignItems: "center", padding: theme.spacing.xl, borderWidth: 2, borderColor: theme.colors.borderStrong, marginBottom: theme.spacing.xl },
  avatar: { width: 80, height: 80, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.brand, alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#fff", fontSize: 32, fontWeight: "900" },
  name: { fontSize: 20, fontWeight: "900", marginTop: theme.spacing.md, color: theme.colors.onSurface },
  phone: { fontSize: 13, fontWeight: "700", color: theme.colors.onSurfaceSecondary, marginTop: 4 },
  rolePill: { marginTop: theme.spacing.md, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingHorizontal: 14, paddingVertical: 6, backgroundColor: theme.colors.surfaceInverse },
  roleText: { color: "#fff", fontWeight: "900", fontSize: 11, letterSpacing: 1.5 },
  shiftLine: { marginTop: theme.spacing.md, fontSize: 11, fontWeight: "900", color: theme.colors.success, letterSpacing: 1 },
  sectionLabel: { fontSize: 12, fontWeight: "900", color: theme.colors.onSurface, letterSpacing: 1.5, marginBottom: theme.spacing.sm, marginTop: theme.spacing.lg },
  langGroup: { flexDirection: "row" },
  langOpt: { flex: 1, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingVertical: 14, alignItems: "center", marginRight: -2 },
  langOptActive: { backgroundColor: theme.colors.surfaceInverse },
  langOptText: { fontWeight: "900", letterSpacing: 1, color: theme.colors.onSurface },
  langOptTextActive: { color: "#fff" },
  infoBox: { borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, backgroundColor: theme.colors.surfaceSecondary },
  infoText: { fontSize: 12, color: theme.colors.onSurface, fontWeight: "600", lineHeight: 17 },
  testNotifBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: theme.spacing.md, backgroundColor: theme.colors.brand, paddingVertical: 14, borderWidth: 2, borderColor: theme.colors.borderStrong },
  testNotifText: { color: "#fff", fontWeight: "900", letterSpacing: 1 },
  notifMsg: { marginTop: theme.spacing.sm, fontSize: 12, fontWeight: "700", color: theme.colors.onSurface },
  webHint: { marginTop: 6, fontSize: 11, color: theme.colors.warning, fontWeight: "700" },
  lockedRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  lockedText: { fontSize: 11, fontWeight: "900", letterSpacing: 1, color: theme.colors.error },
  logout: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8, marginTop: theme.spacing.xl, backgroundColor: theme.colors.error, paddingVertical: 16, borderWidth: 2, borderColor: theme.colors.borderStrong },
  logoutText: { color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 1 },
});
