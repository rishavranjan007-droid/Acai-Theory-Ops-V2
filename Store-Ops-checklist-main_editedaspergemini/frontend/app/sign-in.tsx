import React, { useState } from "react";
import {
  View, Text, StyleSheet, Pressable, TextInput,
  KeyboardAvoidingView, Platform, ScrollView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuth } from "@/src/contexts/AuthContext";
import { useI18n } from "@/src/contexts/I18nContext";
import { theme } from "@/src/theme";

export default function SignIn() {
  const { login } = useAuth();
  const { t, lang, setLang } = useI18n();
  const router = useRouter();
  const [phone, setPhone] = useState("+919999900001");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const onPad = (d: string) => {
    setErr(null);
    if (d === "DEL") setPin((p) => p.slice(0, -1));
    else if (pin.length < 4) setPin((p) => p + d);
  };

  const onSubmit = async () => {
    if (pin.length !== 4 || !phone) {
      setErr("Enter phone and 4-digit PIN");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const u = await login(phone, pin);
      if (u.role === "manager" || u.role === "owner") router.replace("/(manager)");
      else router.replace("/(staff)");
    } catch (e: any) {
      setErr(e.message || "Login failed");
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  const fillTest = (p: string, pn: string) => { setPhone(p); setPin(pn); setErr(null); };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.langRow}>
            <Pressable
              testID="lang-toggle-en"
              onPress={() => setLang("en")}
              style={[styles.langBtn, lang === "en" && styles.langActive]}>
              <Text style={[styles.langText, lang === "en" && styles.langTextActive]}>EN</Text>
            </Pressable>
            <Pressable
              testID="lang-toggle-hi"
              onPress={() => setLang("hi")}
              style={[styles.langBtn, lang === "hi" && styles.langActive]}>
              <Text style={[styles.langText, lang === "hi" && styles.langTextActive]}>हिं</Text>
            </Pressable>
          </View>

          <View style={styles.header}>
            <Text style={styles.title} testID="login-title">{t("login_title")}</Text>
            <Text style={styles.subtitle}>{t("login_subtitle")}</Text>
          </View>

          <Text style={styles.label}>{t("phone_label")}</Text>
          <TextInput
            testID="phone-input"
            value={phone}
            onChangeText={setPhone}
            placeholder="+919999900001"
            keyboardType="phone-pad"
            style={styles.input}
            placeholderTextColor="#9CA3AF"
            autoCapitalize="none"
          />

          <Text style={styles.label}>{t("pin_label")}</Text>
          <View style={styles.pinDots} testID="pin-dots">
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={[styles.pinDot, pin.length > i && styles.pinDotFilled]} />
            ))}
          </View>

          <View style={styles.pad}>
            {[
              ["1", "2", "3"],
              ["4", "5", "6"],
              ["7", "8", "9"],
              ["", "0", "DEL"],
            ].map((row, ri) => (
              <View key={ri} style={styles.padRow}>
                {row.map((k, ki) =>
                  k === "" ? (
                    <View key={ki} style={[styles.key, styles.keyEmpty]} />
                  ) : (
                    <Pressable
                      key={ki}
                      testID={`pad-${k}`}
                      onPress={() => onPad(k)}
                      style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}>
                      <Text style={styles.keyText}>{k}</Text>
                    </Pressable>
                  )
                )}
              </View>
            ))}
          </View>

          {err && <Text testID="login-error" style={styles.err}>{err}</Text>}

          <Pressable
            testID="login-submit-button"
            onPress={onSubmit}
            disabled={busy}
            style={({ pressed }) => [styles.submit, pressed && { opacity: 0.85 }, busy && { opacity: 0.6 }]}>
            <Text style={styles.submitText}>{busy ? t("signing_in") : t("sign_in")}</Text>
          </Pressable>

          <View style={styles.testBox}>
            <Text style={styles.testTitle}>{t("test_accounts")}</Text>
            <Pressable testID="test-owner-fill" onPress={() => fillTest("+919999900000", "9999")} style={styles.testRow}>
              <Text style={styles.testRowText}>Owner: +91 99999 00000  ·  9999</Text>
            </Pressable>
            <Pressable testID="test-manager-fill" onPress={() => fillTest("+919999900001", "1234")} style={styles.testRow}>
              <Text style={styles.testRowText}>{t("manager")}: +91 99999 00001  ·  1234</Text>
            </Pressable>
            <Pressable testID="test-staff1-fill" onPress={() => fillTest("+919999900002", "1111")} style={styles.testRow}>
              <Text style={styles.testRowText}>{t("staff")} 1: +91 99999 00002  ·  1111</Text>
            </Pressable>
            <Pressable testID="test-staff2-fill" onPress={() => fillTest("+919999900003", "2222")} style={styles.testRow}>
              <Text style={styles.testRowText}>{t("staff")} 2: +91 99999 00003  ·  2222</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.surface },
  scroll: { padding: theme.spacing.lg, paddingBottom: theme.spacing["2xl"] },
  langRow: { flexDirection: "row", justifyContent: "flex-end", gap: theme.spacing.sm },
  langBtn: { borderWidth: 2, borderColor: theme.colors.borderStrong, paddingHorizontal: 14, paddingVertical: 6, minWidth: 50, alignItems: "center" },
  langActive: { backgroundColor: theme.colors.surfaceInverse },
  langText: { fontSize: 14, fontWeight: "800", color: theme.colors.onSurface },
  langTextActive: { color: theme.colors.onSurfaceInverse },
  header: { marginTop: theme.spacing.xl, marginBottom: theme.spacing.xl },
  title: { fontSize: 32, fontWeight: "900", color: theme.colors.onSurface, letterSpacing: -0.5 },
  subtitle: { fontSize: 14, color: theme.colors.onSurfaceSecondary, marginTop: 4, fontWeight: "600" },
  label: { fontSize: 12, fontWeight: "800", color: theme.colors.onSurface, marginTop: theme.spacing.lg, marginBottom: theme.spacing.sm, letterSpacing: 1 },
  input: { borderWidth: 2, borderColor: theme.colors.borderStrong, paddingHorizontal: 14, paddingVertical: 14, fontSize: 18, color: theme.colors.onSurface, backgroundColor: theme.colors.surface, fontWeight: "700" },
  pinDots: { flexDirection: "row", gap: 14, marginBottom: theme.spacing.md },
  pinDot: { width: 24, height: 24, borderWidth: 2, borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surface },
  pinDotFilled: { backgroundColor: theme.colors.brand, borderColor: theme.colors.brand },
  pad: { marginTop: theme.spacing.sm },
  padRow: { flexDirection: "row" },
  key: { flex: 1, height: 64, borderWidth: 2, borderColor: theme.colors.borderStrong, alignItems: "center", justifyContent: "center", marginRight: -2, marginBottom: -2, backgroundColor: theme.colors.surface },
  keyEmpty: { borderWidth: 0, backgroundColor: "transparent" },
  keyPressed: { backgroundColor: theme.colors.surfaceInverse },
  keyText: { fontSize: 22, fontWeight: "800", color: theme.colors.onSurface },
  err: { color: theme.colors.error, marginTop: theme.spacing.md, fontWeight: "700", fontSize: 13 },
  submit: { marginTop: theme.spacing.lg, backgroundColor: theme.colors.brand, paddingVertical: 18, alignItems: "center", borderWidth: 2, borderColor: theme.colors.borderStrong },
  submitText: { color: theme.colors.onBrand, fontSize: 16, fontWeight: "900", letterSpacing: 1 },
  testBox: { marginTop: theme.spacing.xl, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: theme.spacing.md, backgroundColor: theme.colors.brandTertiary },
  testTitle: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginBottom: theme.spacing.sm },
  testRow: { paddingVertical: 8, borderTopWidth: 1, borderColor: theme.colors.borderStrong },
  testRowText: { fontSize: 12, color: theme.colors.onSurface, fontWeight: "700" },
});
