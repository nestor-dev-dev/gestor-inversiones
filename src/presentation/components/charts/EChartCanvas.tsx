import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { ECElementEvent, ECharts, EChartsOption } from 'echarts';

export interface ChartZoomWindow {
  /** Porcentaje de inicio del eje X (0–100) */
  readonly start: number;
  /** Porcentaje de fin del eje X (0–100) */
  readonly end: number;
}

interface EChartCanvasProps {
  readonly option: EChartsOption;
  readonly className?: string;
  readonly height?: number | string;
  readonly onElementClick?: (params: ECElementEvent) => void;
  readonly onBlankClick?: () => void;
  /** Activa zoom y pan universales (Ctrl+rueda, Ctrl +/-, pinch 2 dedos, arrastre) */
  readonly enableZoomControls?: boolean;
  readonly zoomWindow?: ChartZoomWindow;
  readonly minZoomSpan?: number;
  readonly onZoomChange?: (next: ChartZoomWindow) => void;
}

function clampZoomWindow(
  rawStart: number,
  rawEnd: number,
  minSpan: number,
): ChartZoomWindow {
  const safeMin = Math.max(0.05, Math.min(50, minSpan));
  let start = Number.isFinite(rawStart) ? rawStart : 0;
  let end = Number.isFinite(rawEnd) ? rawEnd : 100;

  if (end < start) {
    [start, end] = [end, start];
  }

  let span = end - start;
  if (span < safeMin) {
    const mid = (start + end) / 2;
    start = mid - safeMin / 2;
    end = mid + safeMin / 2;
    span = safeMin;
  }

  if (span >= 100) {
    return { start: 0, end: 100 };
  }

  if (start < 0) {
    end = Math.min(100, end - start);
    start = 0;
  }
  if (end > 100) {
    start = Math.max(0, start - (end - 100));
    end = 100;
  }

  return {
    start: Math.round(start * 1000) / 1000,
    end: Math.round(end * 1000) / 1000,
  };
}

function scaleZoomAroundAnchor(
  current: ChartZoomWindow,
  scaleFactor: number,
  anchorRatio: number,
  minSpan: number,
): ChartZoomWindow {
  const clampedAnchor = Math.max(0, Math.min(1, anchorRatio));
  const currentSpan = current.end - current.start;
  const nextSpan = Math.max(minSpan, Math.min(100, currentSpan * scaleFactor));
  const anchorValue = current.start + currentSpan * clampedAnchor;
  const nextStart = anchorValue - nextSpan * clampedAnchor;
  const nextEnd = nextStart + nextSpan;
  return clampZoomWindow(nextStart, nextEnd, minSpan);
}

function shiftZoomWindow(
  current: ChartZoomWindow,
  deltaPct: number,
  minSpan: number,
): ChartZoomWindow {
  const span = current.end - current.start;
  if (span >= 99.9) return { start: 0, end: 100 };

  let nextStart = current.start + deltaPct;
  let nextEnd = nextStart + span;

  if (nextStart < 0) {
    nextStart = 0;
    nextEnd = span;
  } else if (nextEnd > 100) {
    nextEnd = 100;
    nextStart = 100 - span;
  }

  return clampZoomWindow(nextStart, nextEnd, minSpan);
}

/**
 * Wrapper desacoplado de Apache ECharts:
 * - Gestiona el ciclo de vida (init/dispose) sin fugas de memoria.
 * - Redimensiona fluidamente con ResizeObserver al cambiar el layout o ventana.
 * - Soporta eventos de clic en elementos (drill-down) y en fondo vacío (limpiar resaltado).
 * - Opcionalmente soporta zoom/pan universal (Ctrl+rueda, Ctrl +/-/0, pinch 2 dedos, pan táctil y ratón).
 */
export function EChartCanvas({
  option,
  className = '',
  height = 320,
  onElementClick,
  onBlankClick,
  enableZoomControls = false,
  zoomWindow,
  minZoomSpan = 0.25,
  onZoomChange,
}: EChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<ECharts | null>(null);
  const clickHandlerRef = useRef(onElementClick);
  const blankClickHandlerRef = useRef(onBlankClick);
  const zoomChangeHandlerRef = useRef(onZoomChange);
  const enableZoomRef = useRef(enableZoomControls);
  const minZoomSpanRef = useRef(minZoomSpan);
  const zoomRef = useRef<ChartZoomWindow>(zoomWindow ?? { start: 0, end: 100 });
  const isHoveredRef = useRef(false);

  useEffect(() => {
    clickHandlerRef.current = onElementClick;
  }, [onElementClick]);

  useEffect(() => {
    blankClickHandlerRef.current = onBlankClick;
  }, [onBlankClick]);

  useEffect(() => {
    zoomChangeHandlerRef.current = onZoomChange;
  }, [onZoomChange]);

  useEffect(() => {
    enableZoomRef.current = enableZoomControls;
  }, [enableZoomControls]);

  useEffect(() => {
    minZoomSpanRef.current = minZoomSpan;
  }, [minZoomSpan]);

  const applyZoomToChart = (next: ChartZoomWindow, notifyParent: boolean) => {
    const clean = clampZoomWindow(next.start, next.end, minZoomSpanRef.current);
    zoomRef.current = clean;

    const chart = chartInstanceRef.current;
    if (chart) {
      try {
        chart.dispatchAction({
          type: 'dataZoom',
          start: clean.start,
          end: clean.end,
        });
      } catch {
        // Silencioso si la opción actual no incluye dataZoom
      }
    }

    if (notifyParent) {
      zoomChangeHandlerRef.current?.(clean);
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = echarts.init(container, undefined, { renderer: 'svg' });
    chartInstanceRef.current = chart;

    const handleClick = (params: ECElementEvent) => {
      clickHandlerRef.current?.(params);
    };
    chart.on('click', handleClick);

    const handleDataZoom = (rawParams: unknown) => {
      if (!enableZoomRef.current) return;
      const params = rawParams as {
        start?: number;
        end?: number;
        batch?: ReadonlyArray<{ start?: number; end?: number }>;
      };
      const item = params.batch?.[0] ?? params;
      if (typeof item.start === 'number' && typeof item.end === 'number') {
        const clean = clampZoomWindow(
          item.start,
          item.end,
          minZoomSpanRef.current,
        );
        if (
          Math.abs(clean.start - zoomRef.current.start) > 0.005 ||
          Math.abs(clean.end - zoomRef.current.end) > 0.005
        ) {
          zoomRef.current = clean;
          zoomChangeHandlerRef.current?.(clean);
        }
      }
    };
    chart.on('datazoom', handleDataZoom);

    const zr = chart.getZr();
    const handleZrClick = (event: { target?: unknown }) => {
      if (!event.target) {
        blankClickHandlerRef.current?.();
      }
    };
    zr.on('click', handleZrClick);

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.off('click', handleClick);
      chart.off('datazoom', handleDataZoom);
      zr.off('click', handleZrClick);
      chart.dispose();
      chartInstanceRef.current = null;
    };
  }, []);

  // Actualiza opción de ECharts y reaplica la ventana de zoom activa sin perder posición
  useEffect(() => {
    const chart = chartInstanceRef.current;
    if (!chart) return;
    chart.setOption(option, { notMerge: true, lazyUpdate: true });

    if (enableZoomRef.current) {
      const current = zoomRef.current;
      if (current.start > 0 || current.end < 100) {
        try {
          chart.dispatchAction({
            type: 'dataZoom',
            start: current.start,
            end: current.end,
          });
        } catch {
          // Silencioso si no aplica dataZoom
        }
      }
    }
  }, [option]);

  // Sincroniza cambios externos de zoomWindow (por ejemplo desde el slider doble o botones)
  useEffect(() => {
    if (!enableZoomControls || !zoomWindow) return;
    const clean = clampZoomWindow(
      zoomWindow.start,
      zoomWindow.end,
      minZoomSpan,
    );
    if (
      Math.abs(clean.start - zoomRef.current.start) > 0.005 ||
      Math.abs(clean.end - zoomRef.current.end) > 0.005
    ) {
      applyZoomToChart(clean, false);
    }
  }, [enableZoomControls, minZoomSpan, zoomWindow]);

  // Gestos universales de zoom y pan (Ctrl+rueda, Ctrl +/-/0, pinch táctil 2 dedos, pan 1 dedo)
  useEffect(() => {
    if (!enableZoomControls) return;
    const container = containerRef.current;
    if (!container) return;

    const handleMouseEnter = () => {
      isHoveredRef.current = true;
    };
    const handleMouseLeave = () => {
      isHoveredRef.current = false;
    };

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();

      const rect = container.getBoundingClientRect();
      const anchor =
        rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
      const factor = event.deltaY < 0 ? 0.78 : 1.28;
      const next = scaleZoomAroundAnchor(
        zoomRef.current,
        factor,
        anchor,
        minZoomSpanRef.current,
      );
      applyZoomToChart(next, true);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const isActiveTarget =
        isHoveredRef.current ||
        document.activeElement === container ||
        container.contains(document.activeElement);
      if (!isActiveTarget) return;

      // No interferir si el usuario está escribiendo dentro de un input
      const activeTag = document.activeElement?.tagName;
      if (
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        activeTag === 'SELECT'
      ) {
        return;
      }

      if (event.ctrlKey || event.metaKey) {
        if (
          event.key === '+' ||
          event.key === '=' ||
          event.code === 'NumpadAdd'
        ) {
          event.preventDefault();
          const next = scaleZoomAroundAnchor(
            zoomRef.current,
            0.75,
            0.5,
            minZoomSpanRef.current,
          );
          applyZoomToChart(next, true);
          return;
        }
        if (
          event.key === '-' ||
          event.key === '_' ||
          event.code === 'NumpadSubtract'
        ) {
          event.preventDefault();
          const next = scaleZoomAroundAnchor(
            zoomRef.current,
            1.333,
            0.5,
            minZoomSpanRef.current,
          );
          applyZoomToChart(next, true);
          return;
        }
        if (event.key === '0' || event.code === 'Numpad0') {
          event.preventDefault();
          applyZoomToChart({ start: 0, end: 100 }, true);
          return;
        }
      }

      if (
        document.activeElement === container &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      ) {
        const span = zoomRef.current.end - zoomRef.current.start;
        if (span < 99.5) {
          event.preventDefault();
          const step = Math.max(1, span * 0.12);
          const next = shiftZoomWindow(
            zoomRef.current,
            event.key === 'ArrowLeft' ? -step : step,
            minZoomSpanRef.current,
          );
          applyZoomToChart(next, true);
        }
      }
    };

    // Estado táctil: pinch con 2 dedos y arrastre horizontal con 1 dedo
    let pinchState: {
      initialDist: number;
      initialMidX: number;
      initialWindow: ChartZoomWindow;
    } | null = null;

    let panState: {
      startX: number;
      startY: number;
      initialWindow: ChartZoomWindow;
      axis: 'x' | 'y' | null;
    } | null = null;

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        panState = null;
        const t1 = event.touches[0];
        const t2 = event.touches[1];
        const dist = Math.hypot(
          t2.clientX - t1.clientX,
          t2.clientY - t1.clientY,
        );
        pinchState = {
          initialDist: Math.max(10, dist),
          initialMidX: (t1.clientX + t2.clientX) / 2,
          initialWindow: zoomRef.current,
        };
      } else if (event.touches.length === 1) {
        pinchState = null;
        const span = zoomRef.current.end - zoomRef.current.start;
        if (span < 99.5) {
          const t = event.touches[0];
          panState = {
            startX: t.clientX,
            startY: t.clientY,
            initialWindow: zoomRef.current,
            axis: null,
          };
        } else {
          panState = null;
        }
      }
    };

    const handleTouchMove = (event: TouchEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;

      if (event.touches.length === 2 && pinchState) {
        event.preventDefault();
        const t1 = event.touches[0];
        const t2 = event.touches[1];
        const currentDist = Math.hypot(
          t2.clientX - t1.clientX,
          t2.clientY - t1.clientY,
        );
        if (currentDist < 10) return;

        const currentMidX = (t1.clientX + t2.clientX) / 2;
        const scale = pinchState.initialDist / currentDist;
        const anchor = (pinchState.initialMidX - rect.left) / rect.width;

        const scaled = scaleZoomAroundAnchor(
          pinchState.initialWindow,
          scale,
          anchor,
          minZoomSpanRef.current,
        );
        const scaledSpan = scaled.end - scaled.start;
        const panDeltaPct =
          -((currentMidX - pinchState.initialMidX) / rect.width) * scaledSpan;

        const next = shiftZoomWindow(
          scaled,
          panDeltaPct,
          minZoomSpanRef.current,
        );
        applyZoomToChart(next, true);
        return;
      }

      if (event.touches.length === 1 && panState) {
        const t = event.touches[0];
        const dx = t.clientX - panState.startX;
        const dy = t.clientY - panState.startY;

        if (panState.axis === null && Math.hypot(dx, dy) > 8) {
          panState.axis = Math.abs(dx) > Math.abs(dy) * 1.1 ? 'x' : 'y';
        }

        if (panState.axis === 'x') {
          event.preventDefault();
          const span =
            panState.initialWindow.end - panState.initialWindow.start;
          const deltaPct = -(dx / rect.width) * span;
          const next = shiftZoomWindow(
            panState.initialWindow,
            deltaPct,
            minZoomSpanRef.current,
          );
          applyZoomToChart(next, true);
        }
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        pinchState = null;
      }
      if (event.touches.length === 0) {
        panState = null;
      }
    };

    container.addEventListener('mouseenter', handleMouseEnter);
    container.addEventListener('mouseleave', handleMouseLeave);
    container.addEventListener('wheel', handleWheel, { passive: false });
    container.addEventListener('touchstart', handleTouchStart, {
      passive: true,
    });
    container.addEventListener('touchmove', handleTouchMove, {
      passive: false,
    });
    container.addEventListener('touchend', handleTouchEnd, { passive: true });
    container.addEventListener('touchcancel', handleTouchEnd, {
      passive: true,
    });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      container.removeEventListener('mouseenter', handleMouseEnter);
      container.removeEventListener('mouseleave', handleMouseLeave);
      container.removeEventListener('wheel', handleWheel);
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', handleTouchEnd);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enableZoomControls]);

  return (
    <div
      ref={containerRef}
      tabIndex={enableZoomControls ? 0 : undefined}
      style={{ height }}
      data-highlight-keep="true"
      className={`w-full select-none focus:outline-none ${className}`}
    />
  );
}