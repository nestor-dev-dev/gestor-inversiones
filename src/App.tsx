import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Info,
  Plus,
  Sparkles,
  Wrench,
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
import { AnalyticsHud } from './presentation/components/charts/AnalyticsHud';
import { KpiBar } from './presentation/components/layout/KpiBar';
import {
  TopNavbar,
  type HudSection,
} from './presentation/components/layout/TopNavbar';
import { AssetFormModal } from './presentation/components/portfolio/AssetFormModal';
import { PortfolioView } from './presentation/components/portfolio/PortfolioView';

interface ToastMessage {
  readonly text: string;
  readonly tone: 'success' | 'error' | 'info';
}

export default function App() {
  const { state, addHolding, updateHolding, loadDemoPortfolio } = usePortfolio();

  const [activeSection, setActiveSection] = useState<HudSection>('overview');
  const [selectedCategory, setSelectedCategory] =
    useState<AssetCategoryId | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Estado del modal de alta / edición
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [modalDefaultCategory, setModalDefaultCategory] =
    useState<AssetCategoryId>('equity_funds');
  const [editingHolding, setEditingHolding] =
    useState<PortfolioHolding | null>(null);

  const notify = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'info') => {
      setToast({ text, tone });
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleOpenAddAsset = useCallback(
    (defaultCategory?: AssetCategoryId) => {
      setEditingHolding(null);
      setModalDefaultCategory(
        defaultCategory ?? selectedCategory ?? 'equity_funds',
      );
      setIsAssetModalOpen(true);
    },
    [selectedCategory],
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
    notify('Plantilla demo cargada. ¡Explora los gráficos interactivos!', 'success');
  };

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
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <TopNavbar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        onOpenAddAsset={() => handleOpenAddAsset()}
        onNotify={notify}
      />

      {/* Notificación flotante (Toast) */}
      {toast && (
        <div className="fixed right-4 bottom-4 z-50 max-w-md">
          <div
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-xl backdrop-blur-md ${
              toast.tone === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
                : toast.tone === 'error'
                  ? 'border-rose-500/40 bg-rose-950/90 text-rose-200'
                  : 'border-indigo-500/40 bg-slate-900/95 text-slate-100'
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

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* Barra superior de KPIs siempre visible */}
        <KpiBar />

        {/* Banner de bienvenida cuando la cartera está vacía */}
        {state.holdings.length === 0 && activeSection === 'overview' && (
          <section className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-500/10 via-white to-cyan-500/10 p-6 shadow-sm dark:from-indigo-950/40 dark:via-slate-900 dark:to-cyan-950/30">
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
                  Todos tus datos se guardan exclusivamente en la caché local de tu navegador
                  (sin servidores ni cuentas). Prueba el HUD interactivo en 1 clic con la
                  plantilla inspirada en tu hoja de distribución.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleLoadDemo}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 transition-all hover:bg-indigo-500"
                >
                  <Sparkles className="h-4 w-4" />
                  Cargar plantilla demo
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAddAsset()}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Plus className="h-4 w-4" />
                  Añadir activo
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Contenido según la pestaña activa del HUD */}
        {activeSection === 'overview' && (
          <AnalyticsHud
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onGoToPortfolio={() => setActiveSection('portfolio')}
          />
        )}

        {activeSection === 'portfolio' && (
          <PortfolioView
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onOpenAddAsset={handleOpenAddAsset}
            onEditHolding={handleEditHolding}
            onNotify={notify}
          />
        )}

        {activeSection === 'rebalance' && (
          <SectionComingSoon
            title="Planificador de Aportación y Rebalanceo sin Ventas"
            iteration="Iteración 5"
            description="Define pesos objetivo y horquillas (como 80% / 18% / 2%) e introduce tu nueva aportación mensual para saber exactamente cuánto asignar a cada activo con 0 € en impuestos."
          />
        )}

        {activeSection === 'platforms' && (
          <SectionComingSoon
            title="Exposición por Plataformas, Alertas y Colchón de Emergencia"
            iteration="Iteración 5"
            description="Agrupación automática por bróker/banco, alertas configurables (FGD 100k €, concentración de bróker y umbral Modelo 721) más tu barra de progreso del colchón de emergencia."
          />
        )}
      </main>

      <footer className="mt-10 border-t border-slate-200/80 py-5 dark:border-slate-800/80">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-emerald-500" />
            <span>Persistencia local activa (localStorage) · Privacidad 100% cliente</span>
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

interface SectionComingSoonProps {
  readonly title: string;
  readonly iteration: string;
  readonly description: string;
}

function SectionComingSoon({
  title,
  iteration,
  description,
}: SectionComingSoonProps) {
  return (
    <section className="flex min-h-[280px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center dark:border-slate-800 dark:bg-slate-900/50">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-500 dark:text-indigo-400">
        <Wrench className="h-5 w-5" />
      </div>
      <span className="mt-3 rounded-full bg-indigo-500/15 px-3 py-0.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
        Disponible en {iteration}
      </span>
      <h2 className="mt-2.5 text-base font-semibold text-slate-900 dark:text-white">
        {title}
      </h2>
      <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        {description}
      </p>
    </section>
  );
}