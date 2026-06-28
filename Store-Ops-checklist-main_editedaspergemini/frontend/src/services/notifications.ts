import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

type TaskLike = {
  id: string;
  title_en: string;
  title_local?: string | null;
  start_hour: number;
  end_hour: number;
  mandatory_photo: boolean;
  completed?: boolean;
};

export async function ensurePermissions(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  const { status } = await Notifications.getPermissionsAsync();
  if (status === "granted") return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.status === "granted";
}

export async function configureHandler() {
  // Foreground notification handler — show alert + play sound
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function nextTriggerForHour(hour: number, minute = 0): Date {
  const now = new Date();
  const ist = new Date(now.getTime() + (5.5 * 60 - now.getTimezoneOffset()) * 60 * 1000);
  ist.setHours(hour, minute, 0, 0);
  // convert back to local
  const local = new Date(ist.getTime() - (5.5 * 60 - now.getTimezoneOffset()) * 60 * 1000);
  if (local.getTime() <= Date.now()) local.setDate(local.getDate() + 1);
  return local;
}

export async function rescheduleAll(tasks: TaskLike[], lang: "en" | "hi") {
  if (Platform.OS === "web") return;
  const ok = await ensurePermissions();
  if (!ok) return;
  await Notifications.cancelAllScheduledNotificationsAsync();

  for (const t of tasks) {
    if (t.completed) continue;
    const title = (lang === "hi" && t.title_local) ? t.title_local : t.title_en;

    // 1) Task window OPEN trigger at start_hour:00
    const openAt = nextTriggerForHour(t.start_hour, 0);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `🔔 Task Now: ${title}`,
        body: t.mandatory_photo ? "Capture a live photo to complete." : "Tap to start.",
        sound: "default",
        data: { taskId: t.id, kind: "open" },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: openAt } as any,
    });

    // 2) Overdue CRITICAL trigger right after end_hour:59
    const endHour = t.end_hour;
    const overdueAt = nextTriggerForHour(endHour, 59);
    if (overdueAt.getTime() > Date.now()) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: `❗ OVERDUE: ${title}`,
          body: "Task window expired and was not completed.",
          sound: "default",
          priority: Notifications.AndroidNotificationPriority.MAX,
          vibrate: [0, 250, 250, 250, 250, 250],
          data: { taskId: t.id, kind: "overdue" },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: overdueAt } as any,
      });
    }
  }
}

export async function cancelAll() {
  if (Platform.OS === "web") return;
  await Notifications.cancelAllScheduledNotificationsAsync();
}

export async function fireTestNotification(): Promise<{ ok: boolean; reason?: string }> {
  if (Platform.OS === "web") {
    return { ok: false, reason: "Notifications only work on Expo Go mobile (Android/iOS), not web preview." };
  }
  const ok = await ensurePermissions();
  if (!ok) return { ok: false, reason: "Notification permission denied." };
  await configureHandler();
  const fireAt = new Date(Date.now() + 5000);
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "🔔 QSR OpsTracker Test",
      body: "If you see this, notifications are working correctly.",
      sound: "default",
      data: { kind: "test" },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireAt } as any,
  });
  return { ok: true };
}
