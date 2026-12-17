import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Info,
  Plus,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { usePortfolio } from './application/PortfolioContext';
import type {
  NewHoldingInput,
  UpdateHoldingInput,
} from './application/portfolioReducer';
import type {
  AssetCategoryId,
  PortfolioHolding,
} from './domain/models/asset';
import {
  loadWorkspaceUiState,
  patchWorkspaceUiState,
} from './infrastructure/storage/workspaceUiRepository';
import { AnalyticsHud } from './presentation/components/charts/AnalyticsHud';
import {
  KpiBar,
  type HudHighlight,
} from './presentation/components/layout/KpiBar';
import {
  TopNavbar,
  type HudSection,
} from './presentation/components/layout/TopNavbar';
import { PlatformsAndSafetyView } from './presentation/components/platforms/PlatformsAndSafetyView';
import { AssetFormModal } from './presentation/components/portfolio/AssetFormModal';
import { PortfolioView } from './presentation/components/portfolio/PortfolioView';
import { RebalancePlannerView } from './presentation/components/rebalance/RebalancePlannerView';
import { VariableWorkspaceView } from './presentation/components/variable/VariableWorkspaceView';

interface ToastMessage {
  readonly text: string;
  readonly tone: 'success' | 'error' | 'info';
}

function scrollPageToTop(): void {
  if (typeof window === 'undefined') return;
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

export default function App() {
  const { state, addHolding, updateHolding, loadDemoPortfolio } = usePortfolio();

  const [activeSection, setActiveSection] = useState<HudSection>(
    () => loadWorkspaceUiState().activeSection,
  );
  const [selectedCategory, setSelectedCategory] =
    useState<AssetCategoryId | null>(
      () => loadWorkspaceUiState().selectedCategory,
    );
  const [hudHighlight, setHudHighlight] = useState<HudHighlight>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [isMdDesktop, setIsMdDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : true,
  );

  const appRootRef = useRef<HTMLDivElement | null>(null);
  const stickyHeaderRef = useRef<HTMLDivElement | null>(null);
  const stickyHeaderHeightRef = useRef(0);

  // Estado del modal de alta / edición
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [modalDefaultCategory, setModalDefaultCategory] =
    useState<AssetCategoryId>('equity_funds');
  const [editingHolding, setEditingHolding] =
    useState<PortfolioHolding | null>(null);

  // Solo en móvil (<md) + pestaña Variable: Logo/botones y KPIs hacen scroll natural y solo el HUD de 5 iconos queda sticky
  const isMobileVariableSplit = activeSection === 'variable' && !isMdDesktop;

  // KPIs interactivos en Gráficos, Cartera y Plataformas y Colchón
  const isHighlightInteractive =
    activeSection === 'overview' ||
    activeSection === 'portfolio' ||
    activeSection === 'platforms';

  const notify = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      setToast({ text, tone });
    },
    [],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const handleChange = (e: MediaQueryListEvent) => setIsMdDesktop(e.matches);
    setIsMdDesktop(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Desactiva el scroll-anchoring automático del navegador para evitar saltos fantasmas al desplegar paneles
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevHtml = document.documentElement.style.overflowAnchor;
    const prevBody = document.body.style.overflowAnchor;
    document.documentElement.style.overflowAnchor = 'none';
    document.body.style.overflowAnchor = 'none';
    return () => {
      document.documentElement.style.overflowAnchor = prevHtml;
      document.body.style.overflowAnchor = prevBody;
    };
  }, []);

  // Cada sección arranca siempre arriba del todo
  useEffect(() => {
    scrollPageToTop();
  }, [activeSection]);

  // Sincroniza --sticky-header-height directo en el DOM (0 re-renders de React)
  useEffect(() => {
    const headerEl = stickyHeaderRef.current;
    const rootEl = appRootRef.current;
    if (!headerEl || !rootEl) return;

    const applyHeight = (rawHeight: number) => {
      const next = Math.max(0, Math.round(rawHeight));
      if (stickyHeaderHeightRef.current === next) return;
      stickyHeaderHeightRef.current = next;
      rootEl.style.setProperty('--sticky-header-height', `${next}px`);
    };

    applyHeight(headerEl.getBoundingClientRect().height);

    if (typeof ResizeObserver !== 'undefined') {
      let rafId = 0;
      let latestH = stickyHeaderHeightRef.current;
      const observer = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const borderBox = entry.borderBoxSize?.[0]?.blockSize;
        latestH =
          typeof borderBox === 'number' && borderBox > 0
            ? borderBox
            : entry.contentRect.height;
        if (rafId !== 0) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          applyHeight(latestH);
        });
      });
      observer.observe(headerEl);
      return () => {
        observer.disconnect();
        if (rafId !== 0) window.cancelAnimationFrame(rafId);
      };
    }

    const handleResize = () =>
      applyHeight(headerEl.getBoundingClientRect().height);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [activeSection, isMobileVariableSplit]);

  // Limpia el resaltado activo SOLO con un toque limpio fuera (NO al deslizar/scrollear en móvil)
  useEffect(() => {
    if (!isHighlightInteractive || hudHighlight === null || isAssetModalOpen) {
      return;
    }

    let outsideTap: {
      readonly pointerId: number;
      readonly startX: number;
      readonly startY: number;
    } | null = null;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || target.closest('[data-highlight-keep="true"]')) {
        outsideTap = null;
        return;
      }
      outsideTap = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
      };
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!outsideTap || event.pointerId !== outsideTap.pointerId) return;
      if (
        Math.hypot(
          event.clientX - outsideTap.startX,
          event.clientY - outsideTap.startY,
        ) > 10
      ) {
        outsideTap = null;
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (!outsideTap || event.pointerId !== outsideTap.pointerId) return;
      const dist = Math.hypot(
        event.clientX - outsideTap.startX,
        event.clientY - outsideTap.startY,
      );
      outsideTap = null;
      if (dist <= 10) {
        setHudHighlight(null);
      }
    };

    const handlePointerCancel = () => {
      outsideTap = null;
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('pointermove', handlePointerMove, true);
    document.addEventListener('pointerup', handlePointerUp, true);
    document.addEventListener('pointercancel', handlePointerCancel, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointermove', handlePointerMove, true);
      document.removeEventListener('pointerup', handlePointerUp, true);
      document.removeEventListener('pointercancel', handlePointerCancel, true);
    };
  }, [hudHighlight, isAssetModalOpen, isHighlightInteractive]);

  const handleSelectSection = useCallback((section: HudSection) => {
    setHudHighlight(null);
    setActiveSection(section);
    patchWorkspaceUiState({ activeSection: section });
    scrollPageToTop();
  }, []);

  const handleSelectCategory = useCallback(
    (category: AssetCategoryId | null) => {
      setSelectedCategory(category);
      patchWorkspaceUiState({ selectedCategory: category });
    },
    [],
  );

  const handleOpenAddAsset = useCallback(
    (defaultCategory?: AssetCategoryId) => {
      setEditingHolding(null);
      const fallbackCat =
        hudHighlight?.type === 'category'
          ? hudHighlight.category
          : selectedCategory ?? 'equity_funds';
      setModalDefaultCategory(defaultCategory ?? fallbackCat);
      setIsAssetModalOpen(true);
    },
    [hudHighlight, selectedCategory],
  );

  const handleEditHolding = useCallback((holding: PortfolioHolding) => {
    setEditingHolding(holding);
    setModalDefaultCategory(holding.category);
    setIsAssetModalOpen(true);
  }, []);

  const handleCloseAssetModal = useCallback(() => {
    setIsAssetModalOpen(false);
    setEditingHolding(null);
  }, []);

  const handleSaveNewHolding = useCallback(
    (input: NewHoldingInput) => {
      addHolding(input);
      setIsAssetModalOpen(false);
      notify(`"${input.name}" añadido a tu cartera.`, 'success');
    },
    [addHolding, notify],
  );

  const handleSaveEditedHolding = useCallback(
    (id: string, patch: UpdateHoldingInput) => {
      updateHolding(id, patch);
      setIsAssetModalOpen(false);
      setEditingHolding(null);
      notify(
        `Cambios guardados en "${patch.name ?? 'la posición'}".`,
        'success',
      );
    },
    [notify, updateHolding],
  );

  const handleLoadDemo = () => {
    loadDemoPortfolio();
    notify(
      'Plantilla demo cargada con histórico de checkpoints. ¡Explora todos los gráficos!',
      'success',
    );
  };

  const handleGoToPortfolioFromHud = useCallback(() => {
    const nextCategory =
      hudHighlight?.type === 'category' ? hudHighlight.category : null;
    if (nextCategory) {
      setSelectedCategory(nextCategory);
    }
    setHudHighlight(null);
    setActiveSection('portfolio');
    patchWorkspaceUiState({
      activeSection: 'portfolio',
      ...(nextCategory ? { selectedCategory: nextCategory } : {}),
    });
    scrollPageToTop();
  }, [hudHighlight]);

  const formattedLastUpdate = new Date(state.lastUpdatedAt).toLocaleString(
    'es-ES',
    {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    },
  );

  return (
    <div
      ref={appRootRef}
      style={{ overflowAnchor: 'none' }}
      className="min-h-screen overflow-x-clip bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100"
    >
      {isMobileVariableSplit ? (
        <>
          {/* Móvil + Variable: Marca y botones se ocultan con scroll nativo (0 JS, 120 FPS) */}
          <TopNavbar
            activeSection={activeSection}
            onSelectSection={handleSelectSection}
            onOpenAddAsset={() => handleOpenAddAsset()}
            onNotify={notify}
            sticky={false}
            renderPart="brand"
          />

          {/* Única barra fija arriba: HUD principal de 5 iconos */}
          <div
            ref={stickyHeaderRef}
            className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/98 dark:border-slate-800/80 dark:bg-slate-950/98"
          >
            <TopNavbar
              activeSection={activeSection}
              onSelectSection={handleSelectSection}
              onOpenAddAsset={() => handleOpenAddAsset()}
              onNotify={notify}
              sticky={false}
              renderPart="nav"
            />
          </div>

          {/* 4 KPIs: desaparecen bajo el HUD al bajar y solo reaparecen al llegar arriba del todo */}
          <div className="border-b border-slate-200/80 bg-slate-50/98 dark:border-slate-800/80 dark:bg-slate-950/98">
            <div className="mx-auto max-w-[1600px] px-3 py-1.5">
              <KpiBar
                layout="pinned"
                highlight={null}
                onHighlightChange={setHudHighlight}
                interactive={false}
              />
            </div>
          </div>
        </>
      ) : (
        /* PC (md+) y resto de pestañas en móvil: cabecera unificada fija */
        <div
          ref={stickyHeaderRef}
          className="sticky top-0 z-30 border-b border-slate-200/80 bg-slate-50/98 dark:border-slate-800/80 dark:bg-slate-950/98"
        >
          <TopNavbar
            activeSection={activeSection}
            onSelectSection={handleSelectSection}
            onOpenAddAsset={() => handleOpenAddAsset()}
            onNotify={notify}
            sticky={false}
            renderPart="full"
          />

          <div className="mx-auto max-w-[1600px] px-3 py-1.5 sm:px-6 sm:py-2.5">
            <KpiBar
              layout="pinned"
              highlight={isHighlightInteractive ? hudHighlight : null}
              onHighlightChange={setHudHighlight}
              interactive={isHighlightInteractive}
            />
          </div>
        </div>
      )}

      {/* Notificación flotante (Toast) */}
      {toast && (
        <div className="fixed right-3 bottom-3 left-3 z-50 sm:right-4 sm:bottom-4 sm:left-auto sm:max-w-md">
          <div
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-xl ${
              toast.tone === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/95 text-emerald-200'
                : toast.tone === 'error'
                  ? 'border-rose-500/40 bg-rose-950/95 text-rose-200'
                  : 'border-indigo-500/40 bg-slate-900/98 text-slate-100'
            }`}
          >
            {toast.tone === 'success' && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            )}
            {toast.tone === 'error' && (
              <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            {toast.tone === 'info' && (
              <Info className="h-4 w-4 shrink-0 text-indigo-400" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1600px] space-y-4 px-3 py-3 sm:space-y-6 sm:px-6 sm:py-5">
        {/* Banner de bienvenida cuando la cartera está vacía */}
        {state.holdings.length === 0 && activeSection === 'overview' && (
          <section className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-500/10 via-white to-cyan-500/10 p-5 shadow-sm sm:p-6 dark:from-indigo-950/40 dark:via-slate-900 dark:to-cyan-950/30">
            <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
              <div className="max-w-2xl">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-3 py-1 text-xs font-semibold text-indigo-600 dark:text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Tu cartera está lista para despegar
                </span>
                <h2 className="mt-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                  Empieza cargando la plantilla de ejemplo o añade tus activos
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Todos tus datos se guardan exclusivamente en la caché local de
                  tu navegador (sin servidores ni cuentas). Prueba el HUD
                  interactivo en 1 clic con la plantilla de ejemplo.
                </p>
              </div>

              <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
                <button
                  type="button"
                  onClick={handleLoadDemo}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 transition-all hover:bg-indigo-500 sm:flex-initial"
                >
                  <Sparkles className="h-4 w-4" />
                  Cargar plantilla demo
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAddAsset()}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 sm:flex-initial dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Plus className="h-4 w-4" />
                  Añadir activo
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Contenido según la pestaña activa */}
        {activeSection === 'overview' && (
          <AnalyticsHud
            highlight={hudHighlight}
            onHighlightChange={setHudHighlight}
            onGoToPortfolio={handleGoToPortfolioFromHud}
          />
        )}

        {activeSection === 'variable' && (
          <VariableWorkspaceView
            onOpenAddAsset={() => handleOpenAddAsset()}
            onNotify={notify}
          />
        )}

        {activeSection === 'portfolio' && (
          <PortfolioView
            selectedCategory={selectedCategory}
            onSelectCategory={handleSelectCategory}
            highlight={hudHighlight}
            onOpenAddAsset={handleOpenAddAsset}
            onEditHolding={handleEditHolding}
            onNotify={notify}
          />
        )}

        {activeSection === 'rebalance' && (
          <RebalancePlannerView onNotify={notify} />
        )}

        {activeSection === 'platforms' && (
          <PlatformsAndSafetyView
            highlight={hudHighlight}
            onHighlightChange={setHudHighlight}
          />
        )}
      </main>

      <footer className="mt-10 border-t border-slate-200/80 py-5 dark:border-slate-800/80">
        <div className="mx-auto flex max-w-[1600px] flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-emerald-500" />
            <span>
              Persistencia local activa (localStorage) · Privacidad 100% cliente
            </span>
          </div>
          <span>Última actualización: {formattedLastUpdate}</span>
        </div>
      </footer>

      {/* Modal de Catálogo en 2 pasos / Personalizado / Edición */}
      <AssetFormModal
        isOpen={isAssetModalOpen}
        defaultCategory={modalDefaultCategory}
        editingHolding={editingHolding}
        onClose={handleCloseAssetModal}
        onSaveNew={handleSaveNewHolding}
        onSaveEdit={handleSaveEditedHolding}
      />
    </div>
  );
}