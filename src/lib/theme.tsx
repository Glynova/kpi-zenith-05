import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";
export type TextScale = "normal" | "large" | "xl";

const STORAGE_KEY = "daraven-theme";
const TEXT_SCALE_KEY = "daraven-text-scale";
const SIMPLE_MODE_KEY = "daraven-simple-mode";

function readInitialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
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
}>({
  theme: "light",
  setTheme: () => {},
  toggle: () => {},
  textScale: "normal",
  setTextScale: () => {},
  simpleMode: false,
  setSimpleMode: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readInitialTheme);
  const [textScale, setTextScaleState] = useState<TextScale>(readInitialTextScale);
  const [simpleMode, setSimpleModeState] = useState<boolean>(readInitialSimpleMode);

  useEffect(() => {
    applyThemeClass(theme);
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [theme]);

  useEffect(() => {
    applyTextScaleClass(textScale);
    try {
      window.localStorage.setItem(TEXT_SCALE_KEY, textScale);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [textScale]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIMPLE_MODE_KEY, simpleMode ? "1" : "0");
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [simpleMode]);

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

  return (
    <ThemeContext.Provider
      value={{ theme, setTheme, toggle, textScale, setTextScale, simpleMode, setSimpleMode }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
