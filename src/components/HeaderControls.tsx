import React, { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { User } from "@supabase/supabase-js";
import { AI_MODELS, DEFAULT_MODEL } from "utils/constants";
import { isReasoningModel } from "api/translation/constants";
import { useApiKey } from "contexts/ApiKeyContext";
import UserAvatar from "./UserAvatar";
import { SunIcon, MoonIcon, HistoryIcon, UserIcon, BrainIcon, ZapIcon, ChevronDownIcon, KeyIcon } from "./icons";

interface HeaderControlsProps {
  isDark: boolean;
  toggleDark: () => void;
  openHistory: () => void;
  openAuth: () => void;
  user: User | null;
  onApiKeyNeeded: (provider: string) => void;
  onOpenApiSettings: () => void;
  onOpenFeedback?: () => void;
  // "inline": fila del header (desktop). "stacked": menú móvil apilado.
  layout: "inline" | "stacked";
  // Menú móvil: se llama tras cada acción (selección de modelo/proveedor, history,
  // auth, API keys) para cerrar el panel. En desktop no se pasa (no-op).
  onAction?: () => void;
}

// Dropdown custom de proveedores: mismo estilo liquid-glass que el de modelos;
// el popup nativo de <select> no sigue la paleta.
const PROVIDERS = ["nvidia", "openai", "anthropic", "google"] as const;
const PROVIDER_LABELS: Record<string, string> = {
  nvidia: "NVIDIA",
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
};

const CheckMark = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-indigo-500 dark:text-sky-400">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const HeaderControls = ({
  isDark,
  toggleDark,
  openHistory,
  openAuth,
  user,
  onApiKeyNeeded,
  onOpenApiSettings,
  onOpenFeedback,
  layout,
  onAction,
}: HeaderControlsProps) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedModel = searchParams.get("model") || DEFAULT_MODEL;
  const currentModel = AI_MODELS[requestedModel] ? requestedModel : DEFAULT_MODEL;
  const currentProvider = searchParams.get("provider") || AI_MODELS[currentModel]?.apiProvider || "nvidia";
  const { getKey } = useApiKey();

  // Badge thinker/instantanea del modelo actual (fuente: campo reasoning del registro).
  const currentModelInfo = AI_MODELS[currentModel];
  const isThinker = currentModelInfo
    ? currentModelInfo.reasoning ?? isReasoningModel(currentModelInfo.id)
    : false;

  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const providerMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
      if (providerMenuRef.current && !providerMenuRef.current.contains(e.target as Node)) {
        setProviderMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModelMenuOpen(false);
        setProviderMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const selectModel = (value: string) => {
    setModelMenuOpen(false);
    const modelConfig = AI_MODELS[value as keyof typeof AI_MODELS];
    const provider = modelConfig?.apiProvider || "nvidia";
    if (!user) {
      openAuth();
      onAction?.();
      return;
    }
    const hasKey = getKey(provider);
    if (!hasKey) {
      onApiKeyNeeded(provider);
      onAction?.();
      return;
    }
    const newParams = new URLSearchParams(searchParams);
    newParams.set("model", value);
    newParams.set("provider", provider);
    setSearchParams(newParams);
    onAction?.();
  };

  const selectProvider = (newProvider: string) => {
    setProviderMenuOpen(false);
    const newParams = new URLSearchParams(searchParams);
    newParams.set("provider", newProvider);
    if (newProvider === "nvidia") {
      newParams.set("model", DEFAULT_MODEL);
    } else if (newProvider === "google") {
      newParams.set("model", "google-gemini-3-5-flash");
    } else if (newProvider === "openai") {
      newParams.set("model", "openai-gpt-4o-mini");
    } else if (newProvider === "anthropic") {
      newParams.set("model", "anthropic-haiku-4-5");
    } else {
      newParams.delete("model");
    }
    setSearchParams(newParams);
    onAction?.();
  };

  // ── MENÚ MÓVIL (apilado, liquid-glass) ─────────────────────────────────
  if (layout === "stacked") {
    return (
      <div className="flex flex-col gap-1 w-full">
        <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          AI
        </div>

        {/* Selector de proveedor */}
        <div className="relative" ref={providerMenuRef}>
          <button
            type="button"
            onClick={() => setProviderMenuOpen((o) => !o)}
            aria-haspopup="listbox"
            aria-expanded={providerMenuOpen}
            className="glass-select w-full flex items-center justify-between gap-2 h-10 rounded-xl px-3 text-slate-700 dark:text-slate-200 text-sm outline-none focus:border-blue-400 shadow-sm font-sans transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">Provider</span>
              <span className="truncate font-medium">{PROVIDER_LABELS[currentProvider] || currentProvider}</span>
            </span>
            <span className={`shrink-0 grid place-items-center text-slate-400 transition-transform duration-200 ${providerMenuOpen ? "rotate-180" : ""}`}>
              <ChevronDownIcon size={14} />
            </span>
          </button>

          {providerMenuOpen && (
            <div
              role="listbox"
              className="absolute left-0 right-0 top-full mt-1.5 p-1.5 rounded-xl glass-dropdown z-[70] animate-fadeIn flex flex-col gap-0.5"
            >
              {PROVIDERS.map((provider) => {
                const active = provider === currentProvider;
                return (
                  <button
                    key={provider}
                    role="option"
                    aria-selected={active}
                    onClick={() => selectProvider(provider)}
                    className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                      active
                        ? "font-semibold bg-indigo-500/10 dark:bg-sky-400/10 text-slate-800 dark:text-slate-100"
                        : "font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-500/10 dark:hover:bg-slate-400/10"
                    }`}
                  >
                    {PROVIDER_LABELS[provider]}
                    {active && <CheckMark />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selector de modelo */}
        <div className="relative" ref={modelMenuRef}>
          <button
            type="button"
            onClick={() => setModelMenuOpen((o) => !o)}
            aria-haspopup="listbox"
            aria-expanded={modelMenuOpen}
            className="glass-select w-full flex items-center justify-between gap-2 h-10 rounded-xl px-3 text-slate-700 dark:text-slate-200 text-sm outline-none focus:border-blue-400 shadow-sm font-sans transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className={`grid place-items-center w-5 h-5 shrink-0 rounded-full ${isThinker ? "text-indigo-500 dark:text-indigo-400" : "text-sky-500 dark:text-sky-400"}`}>
                {isThinker ? <BrainIcon size={13} /> : <ZapIcon size={13} />}
              </span>
              <span className="truncate font-medium">{currentModelInfo?.name || "Model"}</span>
            </span>
            <span className={`shrink-0 grid place-items-center text-slate-400 transition-transform duration-200 ${modelMenuOpen ? "rotate-180" : ""}`}>
              <ChevronDownIcon size={14} />
            </span>
          </button>

          {modelMenuOpen && (
            <div
              role="listbox"
              className="absolute left-0 right-0 top-full mt-1.5 p-1.5 rounded-xl glass-dropdown z-[70] animate-fadeIn flex flex-col gap-0.5 max-h-72 overflow-y-auto custom-scrollbar"
            >
              {Object.entries(AI_MODELS)
                .filter(([_, model]) => model.apiProvider === currentProvider)
                .map(([key, model]) => {
                  const thinker = model.reasoning ?? isReasoningModel(model.id);
                  const active = key === currentModel;
                  return (
                    <button
                      key={key}
                      role="option"
                      aria-selected={active}
                      onClick={() => selectModel(key)}
                      className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left transition-colors ${
                        active
                          ? "bg-indigo-500/10 dark:bg-sky-400/10"
                          : "hover:bg-slate-500/10 dark:hover:bg-slate-400/10"
                      }`}
                    >
                      <span
                        className={`grid place-items-center w-6 h-6 shrink-0 rounded-md ring-1 ${
                          thinker
                            ? "bg-indigo-500/10 text-indigo-500 ring-indigo-500/25 dark:text-indigo-400 dark:ring-indigo-400/25"
                            : "bg-sky-500/10 text-sky-500 ring-sky-500/25 dark:text-sky-400 dark:ring-sky-400/25"
                        }`}
                      >
                        {thinker ? <BrainIcon size={12} /> : <ZapIcon size={12} />}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span
                          className={`block truncate text-xs ${
                            active
                              ? "font-semibold text-slate-800 dark:text-slate-100"
                              : "font-medium text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          {model.name}
                        </span>
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                          {thinker ? "Thinker · chain of thought" : "Instant · low latency"}
                        </span>
                      </span>
                      {active && <CheckMark />}
                    </button>
                  );
                })}
              <div className="h-px my-1 bg-slate-500/15 dark:bg-slate-400/15"></div>
              <button
                onClick={() => {
                  setModelMenuOpen(false);
                  onOpenApiSettings();
                  onAction?.();
                }}
                className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-500/10 dark:hover:bg-slate-400/10 transition-colors"
              >
                <KeyIcon /> API Keys
              </button>
            </div>
          )}
        </div>

        {/* Badge thinker/instantanea del modelo actual */}
        {currentModelInfo && (
          <div className="px-2.5 pt-1.5">
            <span
              title={isThinker ? "Razona en cadena de pensamiento oculta (más latencia)" : "Responde al instante, sin thinking (menos latencia)"}
              className={`inline-flex items-center justify-center gap-1 h-[26px] px-2.5 rounded-full text-[10px] font-semibold uppercase tracking-wider leading-none whitespace-nowrap shrink-0 backdrop-blur-md ring-1 ${
                isThinker
                  ? "bg-indigo-500/10 text-indigo-600 ring-indigo-500/30 dark:bg-indigo-400/10 dark:text-indigo-300 dark:ring-indigo-400/25"
                  : "bg-sky-500/10 text-sky-600 ring-sky-500/30 dark:bg-sky-400/10 dark:text-sky-300 dark:ring-sky-400/25"
              }`}
            >
              {isThinker ? <BrainIcon size={11} /> : <ZapIcon size={11} />}
              {isThinker ? "Thinker" : "Instant"}
            </span>
          </div>
        )}

        <div className="h-px my-1.5 bg-slate-500/15 dark:bg-slate-400/15"></div>

        {/* Historial */}
        <button
          onClick={() => {
            openHistory();
            onAction?.();
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-500/10 dark:hover:bg-slate-400/10 transition-colors"
        >
          <span className="text-slate-400 dark:text-slate-500 shrink-0"><HistoryIcon /></span>
          History
        </button>

        {/* Tema claro/oscuro: no cierra el menú (es un toggle, no una navegación) */}
        <button
          onClick={toggleDark}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-500/10 dark:hover:bg-slate-400/10 transition-colors"
        >
          <span className="text-slate-400 dark:text-slate-500 shrink-0">{isDark ? <SunIcon /> : <MoonIcon />}</span>
          {isDark ? "Light mode" : "Dark mode"}
        </button>

        <div className="h-px my-1.5 bg-slate-500/15 dark:bg-slate-400/15"></div>

        {/* Usuario */}
        {user ? (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
            <span className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">{user.email}</span>
            <UserAvatar
              user={user}
              onOpenApiSettings={() => {
                onOpenApiSettings();
                onAction?.();
              }}
              onOpenFeedback={() => {
                onOpenFeedback?.();
                onAction?.();
              }}
            />
          </div>
        ) : (
          <button
            onClick={() => {
              openAuth();
              onAction?.();
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-500/10 dark:hover:bg-slate-400/10 transition-colors"
          >
            <span className="text-slate-400 dark:text-slate-500 shrink-0"><UserIcon /></span>
            Sign in
          </button>
        )}
      </div>
    );
  }

  // ── DESKTOP (inline, idéntico al header original) ──────────────────────
  return (
    <div className="flex items-center gap-1 sm:gap-2">
      <div className="flex items-center gap-1.5 group">
        <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 font-medium tracking-wide">AI</span>
        <div className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-help transition-colors">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="16" x2="12" y2="12"></line>
            <line x1="12" y1="8" x2="12.01" y2="8"></line>
          </svg>
        </div>

        <div className="absolute right-0 top-full mt-2 w-72 p-3 bg-slate-800 text-slate-300 text-xs rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 pointer-events-none z-50">
          <div className="font-semibold mb-1 text-slate-50 flex items-center gap-1.5">
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-amber-400">
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path>
              <line x1="12" y1="9" x2="12" y2="13"></line>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
            Providers & Models
          </div>
          Select your preferred AI provider and model. Open-source neural network models vary in inference speed and translation accuracy.
          <div className="absolute top-0 right-[7.5rem] -mt-1.5 w-3 h-3 bg-slate-800 transform rotate-45"></div>
        </div>
      </div>
      <div className="flex gap-2">
        <div className="relative" ref={providerMenuRef}>
          <button
            type="button"
            onClick={() => setProviderMenuOpen((o) => !o)}
            aria-haspopup="listbox"
            aria-expanded={providerMenuOpen}
            className="glass-select flex items-center gap-1.5 h-[26px] max-w-[110px] sm:max-w-none text-slate-700 dark:text-slate-200 text-xs rounded-lg px-2 outline-none focus:border-blue-400 shadow-sm font-sans transition-colors cursor-pointer"
          >
            <span className="truncate font-medium">{PROVIDER_LABELS[currentProvider] || currentProvider}</span>
            <span className={`shrink-0 grid place-items-center text-slate-400 transition-transform duration-200 ${providerMenuOpen ? "rotate-180" : ""}`}>
              <ChevronDownIcon size={12} />
            </span>
          </button>

          {providerMenuOpen && (
            <div
              role="listbox"
              className="absolute right-0 top-full mt-2 w-40 p-1.5 rounded-xl glass-dropdown z-[60] animate-fadeIn flex flex-col gap-0.5"
            >
              {PROVIDERS.map((provider) => {
                const active = provider === currentProvider;
                return (
                  <button
                    key={provider}
                    role="option"
                    aria-selected={active}
                    onClick={() => selectProvider(provider)}
                    className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                      active
                        ? "font-semibold bg-indigo-500/10 dark:bg-sky-400/10 text-slate-800 dark:text-slate-100"
                        : "font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-500/10 dark:hover:bg-slate-400/10"
                    }`}
                  >
                    {PROVIDER_LABELS[provider]}
                    {active && <CheckMark />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="relative" ref={modelMenuRef}>
          <button
            type="button"
            onClick={() => setModelMenuOpen((o) => !o)}
            aria-haspopup="listbox"
            aria-expanded={modelMenuOpen}
            className="glass-select flex items-center gap-1.5 h-[26px] max-w-[190px] text-slate-700 dark:text-slate-200 text-xs rounded-lg px-2 outline-none focus:border-blue-400 shadow-sm font-sans transition-colors cursor-pointer"
          >
            <span className={`grid place-items-center w-4 h-4 shrink-0 rounded-full ${isThinker ? "text-indigo-500 dark:text-indigo-400" : "text-sky-500 dark:text-sky-400"}`}>
              {isThinker ? <BrainIcon size={11} /> : <ZapIcon size={11} />}
            </span>
            <span className="truncate font-medium">{currentModelInfo?.name || "Model"}</span>
            <span className={`shrink-0 grid place-items-center text-slate-400 transition-transform duration-200 ${modelMenuOpen ? "rotate-180" : ""}`}>
              <ChevronDownIcon size={12} />
            </span>
          </button>

          {modelMenuOpen && (
            <div
              role="listbox"
              className="absolute right-0 top-full mt-2 w-72 p-1.5 rounded-xl glass-dropdown z-[60] animate-fadeIn flex flex-col gap-0.5"
            >
              {Object.entries(AI_MODELS)
                .filter(([_, model]) => model.apiProvider === currentProvider)
                .map(([key, model]) => {
                  const thinker = model.reasoning ?? isReasoningModel(model.id);
                  const active = key === currentModel;
                  return (
                    <button
                      key={key}
                      role="option"
                      aria-selected={active}
                      onClick={() => selectModel(key)}
                      className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left transition-colors ${
                        active
                          ? "bg-indigo-500/10 dark:bg-sky-400/10"
                          : "hover:bg-slate-500/10 dark:hover:bg-slate-400/10"
                      }`}
                    >
                      <span
                        className={`grid place-items-center w-6 h-6 shrink-0 rounded-md ring-1 ${
                          thinker
                            ? "bg-indigo-500/10 text-indigo-500 ring-indigo-500/25 dark:text-indigo-400 dark:ring-indigo-400/25"
                            : "bg-sky-500/10 text-sky-500 ring-sky-500/25 dark:text-sky-400 dark:ring-sky-400/25"
                        }`}
                      >
                        {thinker ? <BrainIcon size={12} /> : <ZapIcon size={12} />}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span
                          className={`block truncate text-xs ${
                            active
                              ? "font-semibold text-slate-800 dark:text-slate-100"
                              : "font-medium text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          {model.name}
                        </span>
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                          {thinker ? "Thinker · chain of thought" : "Instant · low latency"}
                        </span>
                      </span>
                      {active && <CheckMark />}
                    </button>
                  );
                })}
              <div className="h-px my-1 bg-slate-500/15 dark:bg-slate-400/15"></div>
              <button
                onClick={() => {
                  setModelMenuOpen(false);
                  onOpenApiSettings();
                }}
                className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-500/10 dark:hover:bg-slate-400/10 transition-colors"
              >
                <KeyIcon /> API Keys
              </button>
            </div>
          )}
        </div>

        {currentModelInfo && (
          <span
            title={isThinker ? "Razona en cadena de pensamiento oculta (más latencia)" : "Responde al instante, sin thinking (menos latencia)"}
            className={`inline-flex items-center justify-center gap-1 h-[26px] px-2.5 rounded-full text-[10px] font-semibold uppercase tracking-wider leading-none whitespace-nowrap shrink-0 backdrop-blur-md ring-1 ${
              isThinker
                ? "bg-indigo-500/10 text-indigo-600 ring-indigo-500/30 dark:bg-indigo-400/10 dark:text-indigo-300 dark:ring-indigo-400/25"
                : "bg-sky-500/10 text-sky-600 ring-sky-500/30 dark:bg-sky-400/10 dark:text-sky-300 dark:ring-sky-400/25"
            }`}
          >
            {isThinker ? <BrainIcon size={11} /> : <ZapIcon size={11} />}
            {isThinker ? "Thinker" : "Instant"}
          </span>
        )}
      </div>

      <div className="relative group">
        <button
          onClick={openHistory}
          className="p-2 rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="Ver historial"
        >
          <HistoryIcon />
        </button>
        <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 px-2.5 py-1.5 bg-slate-800 dark:bg-slate-700 text-white text-[11px] font-medium rounded-md opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50 shadow-lg border border-slate-700 dark:border-slate-600">
          History
        </div>
      </div>

      <div className="relative group">
        <button
          onClick={toggleDark}
          className="p-2 rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="Toggle dark mode"
        >
          {isDark ? <SunIcon /> : <MoonIcon />}
        </button>
        <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 px-2.5 py-1.5 bg-slate-800 dark:bg-slate-700 text-white text-[11px] font-medium rounded-md opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50 shadow-lg border border-slate-700 dark:border-slate-600">
          {isDark ? "Light mode" : "Dark mode"}
        </div>
      </div>

      {user ? (
        <UserAvatar user={user} onOpenApiSettings={onOpenApiSettings} onOpenFeedback={onOpenFeedback} />
      ) : (
        <div className="relative group">
          <button
            onClick={openAuth}
            className="p-2 rounded-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Iniciar sesión"
          >
            <UserIcon />
          </button>
          <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 px-2.5 py-1.5 bg-slate-800 dark:bg-slate-700 text-white text-[11px] font-medium rounded-md opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50 shadow-lg border border-slate-700 dark:border-slate-600">
            Iniciar sesión
          </div>
        </div>
      )}
    </div>
  );
};

export default HeaderControls;