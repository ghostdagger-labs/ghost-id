export type ColorScheme = "light" | "dark";
export const ACCENTS = ["ocean", "kaspa", "emerald", "aqua"] as const;
const THEME_KEY = "gid-home-theme";

export function initialColorScheme(): ColorScheme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Private browsing may disable storage; the system preference still works.
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyColorScheme(theme: ColorScheme, persist = false): void {
  document.documentElement.setAttribute("data-gid-theme", theme);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#0c0d14" : "#f5f3ef");
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* Theme still applies without storage. */
    }
  }
}

export function initializeAppearance(): void {
  applyColorScheme(initialColorScheme());
  const requested = new URLSearchParams(window.location.search).get("accent");
  const accent = ACCENTS.find((value) => value === requested) ?? "ocean";
  document.documentElement.setAttribute("data-gid-accent", accent);
}
