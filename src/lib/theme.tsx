import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";
export type TextScale = "normal" | "large" | "xl";
export type SidebarMode = "auto" | "expanded" | "compact";

export const THEME_STORAGE_KEY = "daraven-theme";
export const THEME_DEFAULT_VERSION_KEY = "daraven-theme-default-v";
export const THEME_DEFAULT_VERSION = "light-v1";
const TEXT_SCALE_KEY = "daraven-text-scale";
const SIMPLE_MODE_KEY = "daraven-simple-mode";
const SIDEBAR_MODE_KEY = "daraven-sidebar-mode";

export function resolveInitialTheme(storage?: Pick<Storage, "getItem"> | null): Theme {
  if (!storage) return "light";
  try {
    const version = storage.getItem(THEME_DEFAULT_VERSION_KEY);
    if (version !== THEME_DEFAULT_VERSION) {
      return "light";
    }
    return storage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function readInitialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  return resolveInitialTheme(window.localStorage);
}

function readInitialTextScale(): TextScale {
  if (typeof window === "undefined") return "normal";
  try {
    const saved = window.localStorage.getItem(TEXT_SCALE_KEY);
    return saved === "large" || saved === "xl" ? saved : "normal";
  } catch {
    return "normal";
  }
}

function readInitialSimpleMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIMPLE_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

function readInitialSidebarMode(): SidebarMode {
  if (typeof window === "undefined") return "auto";
  try {
    const saved = window.localStorage.getItem(SIDEBAR_MODE_KEY);
    return saved === "expanded" || saved === "compact" ? saved : "auto";
  } catch {
    return "auto";
  }
}

function applyThemeClass(theme: Theme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(theme);
}

function applyTextScaleClass(scale: TextScale) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.remove("text-scale-normal", "text-scale-large", "text-scale-xl");
  root.classList.add(`text-scale-${scale}`);
}

const ThemeContext = createContext<{
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggle: () => void;
  textScale: TextScale;
  setTextScale: (scale: TextScale) => void;
  simpleMode: boolean;
  setSimpleMode: (enabled: boolean) => void;
  sidebarMode: SidebarMode;
  setSidebarMode: (mode: SidebarMode) => void;
}>({
  theme: "light",
  setTheme: () => {},
  toggle: () => {},
  textScale: "normal",
  setTextScale: () => {},
  simpleMode: false,
  setSimpleMode: () => {},
  sidebarMode: "auto",
  setSidebarMode: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [theme, setThemeState] = useState<Theme>("light");
  const [textScale, setTextScaleState] = useState<TextScale>("normal");
  const [simpleMode, setSimpleModeState] = useState<boolean>(false);
  const [sidebarMode, setSidebarModeState] = useState<SidebarMode>("auto");

  useEffect(() => {
    const savedTheme = readInitialTheme();
    const savedTextScale = readInitialTextScale();
    const savedSimpleMode = readInitialSimpleMode();
    const savedSidebarMode = readInitialSidebarMode();

    applyThemeClass(savedTheme);
    applyTextScaleClass(savedTextScale);

    try {
      window.localStorage.setItem(THEME_DEFAULT_VERSION_KEY, THEME_DEFAULT_VERSION);
      window.localStorage.setItem(THEME_STORAGE_KEY, savedTheme);
    } catch {
      // Ignore storage errors in restricted contexts
    }

    setThemeState(savedTheme);
    setTextScaleState(savedTextScale);
    setSimpleModeState(savedSimpleMode);
    setSidebarModeState(savedSidebarMode);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    applyThemeClass(theme);
    try {
      window.localStorage.setItem(THEME_DEFAULT_VERSION_KEY, THEME_DEFAULT_VERSION);
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [theme, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    applyTextScaleClass(textScale);
    try {
      window.localStorage.setItem(TEXT_SCALE_KEY, textScale);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [textScale, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(SIMPLE_MODE_KEY, simpleMode ? "1" : "0");
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [simpleMode, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(SIDEBAR_MODE_KEY, sidebarMode);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [sidebarMode, hydrated]);

  function setTheme(next: Theme) {
    setThemeState(next);
  }

  function toggle() {
    setThemeState((prev) => (prev === "light" ? "dark" : "light"));
  }

  function setTextScale(next: TextScale) {
    setTextScaleState(next);
  }

  function setSimpleMode(next: boolean) {
    setSimpleModeState(next);
  }

  function setSidebarMode(next: SidebarMode) {
    setSidebarModeState(next);
  }

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        toggle,
        textScale,
        setTextScale,
        simpleMode,
        setSimpleMode,
        sidebarMode,
        setSidebarMode,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
