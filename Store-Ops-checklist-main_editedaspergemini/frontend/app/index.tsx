import { useEffect } from "react";
import { View, ActivityIndicator, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/src/contexts/AuthContext";
import { theme } from "@/src/theme";

export default function Index() {
  const { user, shift, isLoading, refreshShift } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    const id = setTimeout(async () => {
      if (!user) { router.replace("/sign-in"); return; }
      if (user.role === "manager" || user.role === "owner") { router.replace("/(manager)"); return; }
      // staff
      await refreshShift();
    }, 50);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isLoading]);

  useEffect(() => {
    if (isLoading || !user || user.role !== "staff") return;
    const id = setTimeout(() => {
      if (shift) router.replace("/(staff)");
      else router.replace("/select-store");
    }, 50);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shift, isLoading, user]);

  return (
    <View style={styles.c} testID="splash-screen">
      <ActivityIndicator size="large" color={theme.colors.brand} />
    </View>
  );
}
const styles = StyleSheet.create({
  c: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface },
});
