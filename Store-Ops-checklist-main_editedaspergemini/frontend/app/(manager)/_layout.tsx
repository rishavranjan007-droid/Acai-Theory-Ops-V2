import { Redirect, Tabs } from "expo-router";
import { useAuth } from "@/src/contexts/AuthContext";
import { Ionicons } from "@expo/vector-icons";
import { theme } from "@/src/theme";

export default function ManagerLayout() {
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!user) return <Redirect href="/sign-in" />;
  if (user.role !== "manager" && user.role !== "owner") return <Redirect href="/(staff)" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.brand,
        tabBarInactiveTintColor: theme.colors.onSurfaceSecondary,
        tabBarStyle: {
          borderTopWidth: 2,
          borderTopColor: theme.colors.borderStrong,
          backgroundColor: theme.colors.surface,
          height: 64,
          paddingTop: 6,
          paddingBottom: 8,
        },
        tabBarLabelStyle: { fontSize: 10, fontWeight: "900", letterSpacing: 0.5 },
      }}>
      <Tabs.Screen name="index" options={{ title: "DASH", tabBarIcon: ({ color, size }) => <Ionicons name="grid-outline" size={size} color={color} /> }} />
      <Tabs.Screen name="analytics" options={{ title: "ANALYTICS", tabBarIcon: ({ color, size }) => <Ionicons name="bar-chart-outline" size={size} color={color} /> }} />
      <Tabs.Screen name="audit" options={{ title: "AUDIT", tabBarIcon: ({ color, size }) => <Ionicons name="shield-checkmark-outline" size={size} color={color} /> }} />
      <Tabs.Screen name="tasks" options={{ title: "CREATE", tabBarIcon: ({ color, size }) => <Ionicons name="add-circle-outline" size={size} color={color} /> }} />
      <Tabs.Screen name="employees" options={{ title: "STAFF", tabBarIcon: ({ color, size }) => <Ionicons name="people-outline" size={size} color={color} /> }} />
      <Tabs.Screen name="alerts" options={{ title: "ALERTS", tabBarIcon: ({ color, size }) => <Ionicons name="alert-circle-outline" size={size} color={color} /> }} />
    </Tabs>
  );
}
