import React, { useState } from "react";
import { View, Text, Pressable, Modal, FlatList, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { theme } from "@/src/theme";

interface Props {
  value: string;        // "HH:MM" 24h
  onChange: (v: string) => void;
  label?: string;
  testID?: string;
}

function to12h(hh24: number): { h: number; ampm: "AM" | "PM" } {
  const ampm: "AM" | "PM" = hh24 < 12 ? "AM" : "PM";
  let h = hh24 % 12;
  if (h === 0) h = 12;
  return { h, ampm };
}

function to24h(h12: number, ampm: "AM" | "PM"): number {
  if (ampm === "AM") return h12 === 12 ? 0 : h12;
  return h12 === 12 ? 12 : h12 + 12;
}

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1); // 1..12
const MINUTES = ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"];

export function TimePicker({ value, onChange, label, testID }: Props) {
  const [hh24, mm] = value.split(":").map(Number);
  const { h, ampm } = to12h(hh24 || 0);
  const minStr = (mm ?? 0).toString().padStart(2, "0");

  const [open, setOpen] = useState<"h" | "m" | "ap" | null>(null);

  const set = (newH: number, newMin: string, newAp: "AM" | "PM") => {
    const h24 = to24h(newH, newAp);
    onChange(`${h24.toString().padStart(2, "0")}:${newMin}`);
  };

  return (
    <View>
      {label && <Text style={styles.label}>{label}</Text>}
      <View style={styles.row}>
        <Pressable testID={`${testID}-hh`} onPress={() => setOpen("h")} style={styles.cell}>
          <Text style={styles.cellText}>{h.toString().padStart(2, "0")}</Text>
          <Ionicons name="chevron-down" size={14} color={theme.colors.onSurface} />
        </Pressable>
        <Text style={styles.sep}>:</Text>
        <Pressable testID={`${testID}-mm`} onPress={() => setOpen("m")} style={styles.cell}>
          <Text style={styles.cellText}>{minStr}</Text>
          <Ionicons name="chevron-down" size={14} color={theme.colors.onSurface} />
        </Pressable>
        <Pressable testID={`${testID}-ap`} onPress={() => setOpen("ap")} style={[styles.cell, styles.cellAmpm]}>
          <Text style={styles.cellText}>{ampm}</Text>
          <Ionicons name="chevron-down" size={14} color={theme.colors.onSurface} />
        </Pressable>
      </View>

      <Modal transparent visible={open !== null} animationType="fade" onRequestClose={() => setOpen(null)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(null)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.sheetTitle}>
              SELECT {open === "h" ? "HOUR" : open === "m" ? "MINUTE" : "AM/PM"}
            </Text>
            {open === "h" && (
              <FlatList
                data={HOURS}
                keyExtractor={(x) => String(x)}
                renderItem={({ item }) => (
                  <Pressable
                    testID={`${testID}-h-opt-${item}`}
                    onPress={() => { set(item, minStr, ampm); setOpen(null); }}
                    style={[styles.opt, item === h && styles.optActive]}>
                    <Text style={[styles.optText, item === h && styles.optTextActive]}>
                      {item.toString().padStart(2, "0")}
                    </Text>
                  </Pressable>
                )}
              />
            )}
            {open === "m" && (
              <FlatList
                data={MINUTES}
                keyExtractor={(x) => x}
                renderItem={({ item }) => (
                  <Pressable
                    testID={`${testID}-m-opt-${item}`}
                    onPress={() => { set(h, item, ampm); setOpen(null); }}
                    style={[styles.opt, item === minStr && styles.optActive]}>
                    <Text style={[styles.optText, item === minStr && styles.optTextActive]}>{item}</Text>
                  </Pressable>
                )}
              />
            )}
            {open === "ap" && (
              <View>
                {(["AM", "PM"] as const).map((a) => (
                  <Pressable
                    key={a}
                    testID={`${testID}-ap-opt-${a}`}
                    onPress={() => { set(h, minStr, a); setOpen(null); }}
                    style={[styles.opt, a === ampm && styles.optActive]}>
                    <Text style={[styles.optText, a === ampm && styles.optTextActive]}>{a}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 1.5, color: theme.colors.onSurface, marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center" },
  cell: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 2, borderColor: theme.colors.borderStrong, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: theme.colors.surfaceCard, minWidth: 70, justifyContent: "center" },
  cellAmpm: { marginLeft: 8 },
  cellText: { fontSize: 16, fontWeight: "900", color: theme.colors.onSurface, letterSpacing: 0.5 },
  sep: { fontSize: 20, fontWeight: "900", color: theme.colors.onSurface, marginHorizontal: 4 },
  backdrop: { flex: 1, backgroundColor: theme.colors.overlay, justifyContent: "center", padding: 24 },
  sheet: { backgroundColor: theme.colors.surfaceCard, borderWidth: 2, borderColor: theme.colors.borderStrong, padding: 16, maxHeight: 360 },
  sheetTitle: { fontWeight: "900", fontSize: 13, letterSpacing: 1.5, marginBottom: 12, color: theme.colors.onSurface, textAlign: "center" },
  opt: { padding: 14, borderWidth: 1, borderColor: theme.colors.border, alignItems: "center", marginBottom: -1 },
  optActive: { backgroundColor: theme.colors.brand, borderColor: theme.colors.brand },
  optText: { fontSize: 16, fontWeight: "800", color: theme.colors.onSurface },
  optTextActive: { color: theme.colors.onBrand },
});

// helper to format HH:MM 24h to "h:mm AM/PM"
export function formatTime12(hhmm: string): string {
  const [hh24Str, mm] = hhmm.split(":");
  const hh24 = parseInt(hh24Str, 10);
  const { h, ampm } = to12h(hh24);
  return `${h}:${mm} ${ampm}`;
}
