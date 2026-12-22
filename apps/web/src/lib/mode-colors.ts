/**
 * Citymapper-pattern mode colors: one consistent color per transport mode.
 */
export const MODE_COLORS = {
  walk: {
    hex: "#2563eb", // blue-600
    casing: "#1d4ed8", // blue-700
    bg: "bg-blue-600",
    softBg: "bg-blue-50 text-blue-900 border-blue-200",
  },
  bus: {
    hex: "#0f766e", // teal-700 (default when route has no line color)
    casing: "#134e4a", // teal-900
    bg: "bg-teal-700",
    softBg: "bg-teal-50 text-teal-900 border-teal-200",
  },
  lift: {
    hex: "#7c3aed", // violet-600
    casing: "#5b21b6", // violet-800
    bg: "bg-violet-600",
    softBg: "bg-violet-50 text-violet-900 border-violet-200",
  },
} as const;

export function busLineColor(
  routeId: string | undefined,
  lineColors: Record<string, string> | undefined,
): string {
  if (routeId && lineColors?.[routeId]) return lineColors[routeId];
  return MODE_COLORS.bus.hex;
}
