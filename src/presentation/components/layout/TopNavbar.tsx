import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Building2,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderOpen,
  Moon,
  PieChart,
  Plus,
  RefreshCw,
  Save,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react';
import { usePortfolio } from '../../../application/PortfolioContext';
import {
  LocalPortfoliosModal,
  type LocalPortfoliosModalTab,
} from './LocalPortfoliosModal';

export type HudSection =
  | 'overview'
  | 'variable'
  | 'portfolio'
  | 'rebalance'
  | 'platforms';

interface TopNavbarProps {
  readonly activeSection: HudSection;
  readonly onSelectSection: (section: HudSection) => void;
  readonly onOpenAddAsset: () => void;
  readonly onNotify: (
    message: string,
    tone?: 'success' | 'error' | 'info',
  ) => void;
  readonly sticky?: boolean;
  /** Solo en móvil + pestaña Variable al bajar: oculta logo y botones dejando solo el HUD principal */
  readonly compactMobile?: boolean;
}

const NAV_ITEMS: ReadonlyArray<{
  readonly id: HudSection;
  readonly label: string;
  readonly compactLabel: string;
  readonly icon: typeof PieChart;
}> = [
  { id: 'overview', label: 'Gráficos', compactLabel: 'Gráficos', icon: PieChart },
  {
    id: 'variable',
    label: 'Gráfico Variable',
    compactLabel: 'Variable',
    icon: SlidersHorizontal,
  },
  { id: 'portfolio', label: 'Cartera', compactLabel: 'Cartera', icon: Wallet },
  {
    id: 'rebalance',
    label: 'Rebalanceo',
    compactLabel: 'Rebalanceo',
    icon: Scale,
  },
  {
    id: 'platforms',
    label: 'Plataformas y Colchón',
    compactLabel: 'Plataformas',
    icon: Building2,
  },
];

export function TopNavbar({
  activeSection,
  onSelectSection,
  onOpenAddAsset,
  onNotify,
  sticky = true,
  compactMobile = false,
}: TopNavbarProps) {
  const {
    state,
    totalAlertsCount,
    savedPortfolios,
    activeSavedPortfolio,
    overwriteSavedPortfolioWithCurrent,
    togglePrivacyMode,
    toggleTheme,
    exportPortfolioJson,
    exportHoldingsCsv,
    importPortfolioJson,
    loadDemoPortfolio,
    resetPortfolio,
  } = usePortfolio();

  const [menuOpen, setMenuOpen] = useState(false);
  const [localModalTab, setLocalModalTab] =
    useState<LocalPortfoliosModalTab | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isDark = state.uiPreferences.theme === 'dark';
  const isPrivate = state.uiPreferences.privacyMode;

  useEffect(() => {
    if (compactMobile && menuOpen) {
      setMenuOpen(false);
    }
  }, [compactMobile, menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    window.addEventListener('scroll', handleScroll, {
      capture: true,
      passive: true,
    });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener(
        'pointerdown',
        handleOutsidePointerDown,
        true,
      );
      window.removeEventListener('scroll', handleScroll, { capture: true });
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const handleOpenLocalModal = (tab: LocalPortfoliosModalTab) => {
    setMenuOpen(false);
    setLocalModalTab(tab);
  };

  const handleQuickOverwriteActive = () => {
    if (!activeSavedPortfolio) return;
    const updated = overwriteSavedPortfolioWithCurrent(activeSavedPortfolio.id);
    setMenuOpen(false);
    if (updated) {
      onNotify(
        `Modificaciones actuales guardadas en "${updated.name}".`,
        'success',
      );
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setMenuOpen(false);

    if (!file) return;

    try {
      const text = await file.text();
      const result = importPortfolioJson(text);
      if (result.ok) {
        onNotify(
          `Copia restaurada: ${result.state.holdings.length} posiciones cargadas.`,
          'success',
        );
      } else {
        onNotify(result.error, 'error');
      }
    } catch {
      onNotify('No se pudo leer el archivo seleccionado.', 'error');
    }
  };

  const handleLoadDemo = () => {
    setMenuOpen(false);
    loadDemoPortfolio();
    onNotify('Plantilla de ejemplo cargada en tu caché local.', 'info');
  };

  const handleReset = () => {
    setMenuOpen(false);
    const confirmed = window.confirm(
      '¿Seguro que quieres vaciar toda la cartera? Te recomendamos guardarla en local o exportar un JSON antes.',
    );
    if (!confirmed) return;
    resetPortfolio();
    onNotify('Cartera vaciada correctamente.', 'info');
  };

  return (
    <>
      <header
        className={`${
          sticky ? 'sticky top-0' : 'relative'
        } z-40 border-b border-slate-200/80 bg-white/98 dark:border-slate-800/80 dark:bg-slate-950/98`}
      >
        <div
          className={`mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-0 px-3 transition-[padding] duration-150 ease-out sm:px-6 md:gap-3 md:py-2.5 ${
            compactMobile ? 'py-1.5' : 'py-2'
          }`}
        >
          {/* En móvil (<md), Marca + Acciones se pliegan juntas en 150ms; en md+ md:contents mantiene el layout intacto */}
          <div
            aria-hidden={compactMobile}
            className={`grid w-full transition-[grid-template-rows,opacity] duration-150 ease-out md:contents ${
              compactMobile
                ? 'pointer-events-none grid-rows-[0fr] opacity-0 md:pointer-events-auto md:opacity-100'
                : 'grid-rows-[1fr] opacity-100'
            }`}
          >
            <div
              className={`${
                compactMobile ? 'overflow-hidden' : 'overflow-visible'
              } md:contents`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 md:contents">
                {/* Marca + Logo */}
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white shadow-lg shadow-indigo-500/20 sm:h-9 sm:w-9">
                    <PieChart className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                  <h1 className="truncate text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-white">
                    Patrimonio<span className="text-indigo-500">Pro</span>
                  </h1>
                </div>

                {/* Acciones rápidas */}
                <div className="order-2 flex shrink-0 items-center gap-1.5 sm:gap-2 lg:order-3">
                  {/* Modo Privacidad */}
                  <button
                    type="button"
                    onClick={togglePrivacyMode}
                    title={
                      isPrivate
                        ? 'Mostrar importes'
                        : 'Modo privacidad (ocultar euros)'
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors sm:px-2.5 sm:py-2 ${
                      isPrivate
                        ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isPrivate ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                    <span className="hidden 2xl:inline">
                      {isPrivate ? 'Oculto' : 'Privacidad'}
                    </span>
                  </button>

                  {/* Toggle Oscuro / Claro */}
                  <button
                    type="button"
                    onClick={toggleTheme}
                    title={
                      isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'
                    }
                    className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 transition-colors hover:bg-slate-50 sm:p-2 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {isDark ? (
                      <Sun className="h-4 w-4" />
                    ) : (
                      <Moon className="h-4 w-4" />
                    )}
                  </button>

                  {/* Menú de Datos / Guardados en local / Backup */}
                  <div className="z-50 sm:relative" ref={menuRef}>
                    <button
                      type="button"
                      onClick={() => setMenuOpen((prev) => !prev)}
                      aria-label="Opciones de guardado local y copia de seguridad"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:gap-1.5 sm:px-2.5 sm:py-2 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Download className="h-4 w-4" />
                      <span className="hidden sm:inline">Datos</span>
                      {activeSavedPortfolio && (
                        <span
                          title={`Cartera local activa: ${activeSavedPortfolio.name}`}
                          className={`h-2 w-2 rounded-full ${
                            activeSavedPortfolio.autoSave
                              ? 'bg-emerald-500'
                              : 'bg-indigo-500'
                          }`}
                        />
                      )}
                      <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                    </button>

                    {menuOpen && (
                      <div className="absolute inset-x-3 z-50 mt-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl sm:inset-x-auto sm:right-0 sm:w-64 dark:border-slate-700 dark:bg-slate-900">
                        {activeSavedPortfolio && (
                          <div className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-1.5 text-[11px]">
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-indigo-700 dark:text-indigo-200">
                                {activeSavedPortfolio.name}
                              </p>
                              <p className="text-[10px] text-indigo-600/80 dark:text-indigo-300/80">
                                {activeSavedPortfolio.autoSave
                                  ? 'Autoguardado activo'
                                  : 'Guardado manual'}
                              </p>
                            </div>
                            {activeSavedPortfolio.autoSave ? (
                              <RefreshCw className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            ) : (
                              <button
                                type="button"
                                onClick={handleQuickOverwriteActive}
                                title="Guardar tus modificaciones actuales en este perfil"
                                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white transition-colors hover:bg-emerald-500"
                              >
                                <Save className="h-3 w-3" />
                                <span>Actualizar</span>
                              </button>
                            )}
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => handleOpenLocalModal('save')}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                        >
                          <Save className="h-4 w-4 text-indigo-500 dark:text-indigo-400" />
                          <span>Guardar en local</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenLocalModal('list')}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800"
                        >
                          <span className="flex items-center gap-2.5">
                            <FolderOpen className="h-4 w-4 text-cyan-500 dark:text-cyan-400" />
                            <span>Guardados</span>
                          </span>
                          <span className="tabular-nums-pro rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {savedPortfolios.length}
                          </span>
                        </button>

                        <div className="my-1.5 border-t border-slate-200 dark:border-slate-800" />

                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            exportPortfolioJson();
                            onNotify(
                              'Copia de seguridad JSON descargada.',
                              'success',
                            );
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Download className="h-4 w-4 text-indigo-400" />
                          Exportar Backup (.json)
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            exportHoldingsCsv();
                            onNotify(
                              'Cartera exportada a CSV para Excel.',
                              'success',
                            );
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                          Exportar Tabla (.csv)
                        </button>

                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Upload className="h-4 w-4 text-cyan-400" />
                          Importar Backup (.json)
                        </button>

                        <div className="my-1.5 border-t border-slate-200 dark:border-slate-800" />

                        <button
                          type="button"
                          onClick={handleLoadDemo}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Sparkles className="h-4 w-4 text-amber-400" />
                          Cargar plantilla demo
                        </button>

                        <button
                          type="button"
                          onClick={handleReset}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-4 w-4" />
                          Vaciar cartera
                        </button>
                      </div>
                    )}

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={handleImportFile}
                      className="hidden"
                    />
                  </div>

                  {/* Botón CTA Añadir Activo */}
                  <button
                    type="button"
                    onClick={onOpenAddAsset}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-indigo-600/25 transition-all hover:bg-indigo-500 active:scale-[0.98] sm:gap-1.5 sm:px-3 sm:py-2 sm:text-sm"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Añadir</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Navegación principal (HUD de 5 iconos — siempre visible) */}
          <nav
            aria-label="Secciones principales"
            className="order-3 grid w-full grid-cols-5 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:flex sm:w-full sm:items-center sm:gap-1 lg:order-2 lg:w-auto dark:border-slate-800 dark:bg-slate-900/80"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              const showAlertBadge =
                item.id === 'platforms' && totalAlertsCount > 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectSection(item.id)}
                  className={`relative flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-medium whitespace-nowrap transition-all active:scale-[0.96] sm:flex-1 sm:border-transparent sm:px-2.5 sm:py-1.5 lg:flex-initial xl:px-3 xl:text-sm ${
                    active
                      ? 'border-indigo-500/50 bg-white text-indigo-600 shadow-sm ring-1 ring-indigo-500/25 sm:ring-0 dark:border-indigo-400/50 dark:bg-slate-800 dark:text-indigo-300'
                      : 'border-slate-200/80 bg-white/60 text-slate-600 hover:bg-white hover:text-slate-900 sm:bg-transparent dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100 sm:dark:bg-transparent'
                  }`}
                >
                  <Icon className="h-5 w-5 shrink-0 sm:h-4 sm:w-4" />
                  <span className="hidden sm:inline xl:hidden">
                    {item.compactLabel}
                  </span>
                  <span className="hidden xl:inline">{item.label}</span>
                  {showAlertBadge && (
                    <span className="absolute top-1 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500/25 px-1 text-[10px] font-semibold text-amber-600 sm:static sm:ml-0.5 dark:text-amber-400">
                      {totalAlertsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <LocalPortfoliosModal
        isOpen={localModalTab !== null}
        initialTab={localModalTab ?? 'list'}
        onClose={() => setLocalModalTab(null)}
        onNotify={onNotify}
      />
    </>
  );
}