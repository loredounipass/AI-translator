import React, { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import HeaderControls from "./HeaderControls";
import { MenuIcon, CloseIcon } from "./icons";

interface HeaderProps {
  isDark: boolean;
  toggleDark: () => void;
  openHistory: () => void;
  openAuth: () => void;
  user: User | null;
  onApiKeyNeeded: (provider: string) => void;
  onOpenApiSettings: () => void;
  onOpenFeedback?: () => void;
}

const Header = ({
  isDark,
  toggleDark,
  openHistory,
  openAuth,
  user,
  onApiKeyNeeded,
  onOpenApiSettings,
  onOpenFeedback,
}: HeaderProps) => {
  // Menú móvil (hamburguesa): solo se renderiza/activa por debajo de md (768px).
  // El panel es un hijo absoluto del header (fixed) para colgar justo debajo de él.
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const hamburgerRef = useRef<HTMLButtonElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const insideHamburger = hamburgerRef.current?.contains(target);
      const insideMenu = mobileMenuRef.current?.contains(target);
      if (!insideHamburger && !insideMenu) {
        setMobileMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // Al pasar a desktop (resize/rotación) el menú móvil no aplica: se cierra.
  useEffect(() => {
    const mql = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setMobileMenuOpen(false);
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return (
    <div className="fixed top-0 left-0 w-full px-4 py-3 md:py-4 md:px-8 flex items-center justify-between gap-3 z-50 select-none cursor-default glass-header transition-all">
      <div className="flex items-center gap-2 sm:gap-3">
        <div className="font-semibold text-sm sm:text-base md:text-xl text-slate-800 dark:text-slate-100 tracking-tight">
          interpreter AI
        </div>
        <img src="/favicon.ico" alt="Interpreter AI icon" className="w-6 h-6 sm:w-7 sm:h-7 md:w-9 md:h-9 object-contain" />
      </div>

      {/* Controles desktop (md en adelante): fila original del header */}
      <div className="hidden md:flex items-center">
        <HeaderControls
          isDark={isDark}
          toggleDark={toggleDark}
          openHistory={openHistory}
          openAuth={openAuth}
          user={user}
          onApiKeyNeeded={onApiKeyNeeded}
          onOpenApiSettings={onOpenApiSettings}
          onOpenFeedback={onOpenFeedback}
          layout="inline"
        />
      </div>

      {/* Hamburguesa (solo móvil/pequeño): abre el menú liquid-glass */}
      <button
        ref={hamburgerRef}
        type="button"
        onClick={() => setMobileMenuOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={mobileMenuOpen}
        aria-label={mobileMenuOpen ? "Cerrar menú" : "Abrir menú"}
        className="md:hidden p-2 rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        {mobileMenuOpen ? <CloseIcon /> : <MenuIcon />}
      </button>

      {mobileMenuOpen && (
        <div
          ref={mobileMenuRef}
          role="menu"
          className="md:hidden absolute right-4 top-full mt-2 w-72 max-w-[calc(100vw-2rem)] p-2 rounded-2xl glass-dropdown z-[60] animate-fadeIn"
        >
          <HeaderControls
            isDark={isDark}
            toggleDark={toggleDark}
            openHistory={openHistory}
            openAuth={openAuth}
            user={user}
            onApiKeyNeeded={onApiKeyNeeded}
            onOpenApiSettings={onOpenApiSettings}
            onOpenFeedback={onOpenFeedback}
            layout="stacked"
            onAction={() => setMobileMenuOpen(false)}
          />
        </div>
      )}
    </div>
  );
};

export default Header;