import { memo, useEffect, useRef } from 'react';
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
  /** Notifica cuando el usuario activa o desactiva series desde la leyenda nativa de ECharts */
  readonly onLegendSelectChanged?: (
    selected: Readonly<Record<string, boolean>>,
  ) => void;
  /** Activa zoom y pan universales (Ctrl+rueda, Ctrl +/-/0, pinch 2 dedos, arrastre) */
  readonly enableZoomControls?: boolean;
  /**
   * Candado de posición:
   * - false (abierto): 1 dedo desplaza (pan) y 2 dedos hacen zoom (pinch).
   * - true (cerrado): 1 dedo recorre puntos y 2 dedos miden variación % entre ambos puntos.
   */
  readonly isPanLocked?: boolean;
  readonly zoomWindow?: ChartZoomWindow;
  readonly minZoomSpan?: number;
  readonly onZoomChange?: (next: ChartZoomWindow) => void;
  /** Notifica el valor del eje X del punto actualmente inspeccionado (hover/touch) */
  readonly onAxisPointChange?: (axisValue: number | string | null) => void;
  /** Notifica cuando el usuario hace clic o toque limpio para fijar el punto en el inspector */
  readonly onAxisPointPin?: (axisValue: number | string) => void;
  /**
   * Comparador de rango entre 2 puntos:
   * - Móvil (con candado puesto): pulsar con 2 dedos al mismo tiempo sobre el gráfico y moverlos.
   * - PC: mantener Shift + arrastrar con el ratón.
   */
  readonly onAxisRangeChange?: (
    range: readonly [number, number] | null,
  ) => void;
  /** Incrementar para ocultar programáticamente el puntero/crosshair (ej. clic fuera) */
  readonly clearPointerToken?: number;
}

interface CachedBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const TEXT_INPUT_TYPES = new Set([
  'text',
  'number',
  'date',
  'datetime-local',
  'search',
  'email',
  'password',
  'tel',
  'url',
]);

function isTypingInField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    return true;
  }
  if (el instanceof HTMLElement && el.isContentEditable) {
    return true;
  }
  if (el instanceof HTMLInputElement) {
    return TEXT_INPUT_TYPES.has((el.type || 'text').toLowerCase());
  }
  return false;
}

/** Usa Canvas acelerado en navegadores reales (120–155 fps fluidos) y SVG como respaldo en entornos sin Canvas 2D */
function supportsCanvas2D(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas &&
        typeof canvas.getContext === 'function' &&
        canvas.getContext('2d'),
    );
  } catch {
    return false;
  }
}

function getSeriesCount(option: EChartsOption): number {
  const s = option.series;
  if (Array.isArray(s)) return s.length;
  return s ? 1 : 0;
}

function getSeriesNames(option: EChartsOption): Set<string> {
  const names = new Set<string>();
  const raw = option.series;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const s of list) {
    if (s && typeof s === 'object' && typeof s.name === 'string' && s.name) {
      names.add(s.name);
    }
  }
  return names;
}

/**
 * Firma estructural del gráfico: solo si cambian ejes, tipos o listado de series
 * hace falta `notMerge: true`. En gestos de rango/zoom/pin usa actualización incremental ultrarrápida.
 */
function buildOptionStructureKey(option: EChartsOption): string {
  const xAxisObj = Array.isArray(option.xAxis) ? option.xAxis[0] : option.xAxis;
  const xType =
    xAxisObj && typeof xAxisObj === 'object' && 'type' in xAxisObj
      ? String(xAxisObj.type ?? '')
      : '';

  const raw = option.series;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const seriesSig = list
    .map((s) => {
      if (!s || typeof s !== 'object') return '';
      const name = typeof s.name === 'string' ? s.name : '';
      const type = 'type' in s ? String(s.type ?? '') : '';
      const stack = 'stack' in s ? String(s.stack ?? '') : '';
      return `${type}:${stack}:${name}`;
    })
    .join('|');

  return `${xType}::${seriesSig}`;
}

/**
 * Conserva las series ocultadas manualmente en la leyenda nativa de ECharts
 * al volver a ejecutar `setOption(..., { notMerge: true })`.
 */
function applyPreservedLegendSelection(
  option: EChartsOption,
  saved: Readonly<Record<string, boolean>>,
): EChartsOption {
  const savedKeys = Object.keys(saved);
  if (
    savedKeys.length === 0 ||
    !option.legend ||
    Array.isArray(option.legend) ||
    option.legend.selected
  ) {
    return option;
  }

  const validNames = getSeriesNames(option);
  const filtered: Record<string, boolean> = {};
  let hasAny = false;
  for (const key of savedKeys) {
    if (validNames.has(key)) {
      filtered[key] = saved[key];
      hasAny = true;
    }
  }
  if (!hasAny) return option;

  return {
    ...option,
    legend: {
      ...option.legend,
      selected: filtered,
    },
  };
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

export const EChartCanvas = memo(function EChartCanvas({
  option,
  className = '',
  height = 320,
  onElementClick,
  onBlankClick,
  onLegendSelectChanged,
  enableZoomControls = false,
  isPanLocked = false,
  zoomWindow,
  minZoomSpan = 0.25,
  onZoomChange,
  onAxisPointChange,
  onAxisPointPin,
  onAxisRangeChange,
  clearPointerToken = 0,
}: EChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<ECharts | null>(null);
  const seriesCountRef = useRef<number>(getSeriesCount(option));
  const lastStructureKeyRef = useRef<string>('');
  const legendSelectedRef = useRef<Record<string, boolean>>({});
  const cachedBoxRef = useRef<CachedBox | null>(null);
  const lastResizedDimsRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  /** Evita despachar hideTip/downplay en cada scroll cuando no hay ningún tooltip o crosshair activo */
  const hasActiveVisualsRef = useRef(false);

  const clickHandlerRef = useRef(onElementClick);
  const blankClickHandlerRef = useRef(onBlankClick);
  const legendSelectHandlerRef = useRef(onLegendSelectChanged);
  const zoomChangeHandlerRef = useRef(onZoomChange);
  const axisPointHandlerRef = useRef(onAxisPointChange);
  const axisPointPinHandlerRef = useRef(onAxisPointPin);
  const axisRangeHandlerRef = useRef(onAxisRangeChange);

  const enableZoomRef = useRef(enableZoomControls);
  const isPanLockedRef = useRef(isPanLocked);
  const minZoomSpanRef = useRef(minZoomSpan);
  const zoomRef = useRef<ChartZoomWindow>(zoomWindow ?? { start: 0, end: 100 });
  const lastTouchTimeRef = useRef(0);
  const lastScrollYRef = useRef(
    typeof window !== 'undefined' ? window.scrollY : 0,
  );
  const lastReportedAxisValRef = useRef<number | string | null>(null);
  const lastReportedRangeRef = useRef<readonly [number, number] | null>(null);
  const lastMouseDraggedRef = useRef(false);

  // Slots de rAF para garantizar 1 sola notificación por frame nativo (120–155 Hz)
  const pendingZoomRafRef = useRef(0);
  const pendingZoomValRef = useRef<ChartZoomWindow | null>(null);
  const pendingRangeRafRef = useRef(0);
  const pendingRangeValRef = useRef<readonly [number, number] | null>(null);
  const pendingHoverRafRef = useRef(0);
  const pendingHoverValRef = useRef<number | string | null>(null);
  const pendingScrubRafRef = useRef(0);
  const pendingScrubCoordsRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    clickHandlerRef.current = onElementClick;
  }, [onElementClick]);

  useEffect(() => {
    blankClickHandlerRef.current = onBlankClick;
  }, [onBlankClick]);

  useEffect(() => {
    legendSelectHandlerRef.current = onLegendSelectChanged;
  }, [onLegendSelectChanged]);

  useEffect(() => {
    zoomChangeHandlerRef.current = onZoomChange;
  }, [onZoomChange]);

  useEffect(() => {
    axisPointHandlerRef.current = onAxisPointChange;
  }, [onAxisPointChange]);

  useEffect(() => {
    axisPointPinHandlerRef.current = onAxisPointPin;
  }, [onAxisPointPin]);

  useEffect(() => {
    axisRangeHandlerRef.current = onAxisRangeChange;
  }, [onAxisRangeChange]);

  useEffect(() => {
    enableZoomRef.current = enableZoomControls;
  }, [enableZoomControls]);

  useEffect(() => {
    isPanLockedRef.current = isPanLocked;
  }, [isPanLocked]);

  useEffect(() => {
    minZoomSpanRef.current = minZoomSpan;
  }, [minZoomSpan]);

  const refreshCachedBox = (): CachedBox | null => {
    const container = containerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    const box: CachedBox = {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
    cachedBoxRef.current = box;
    return box;
  };

  const getBox = (): CachedBox | null => {
    const box = cachedBoxRef.current;
    if (box && box.width > 0 && box.height > 0) return box;
    return refreshCachedBox();
  };

  const cancelPendingGestureFrames = () => {
    if (typeof window === 'undefined') return;
    if (pendingZoomRafRef.current !== 0) {
      window.cancelAnimationFrame(pendingZoomRafRef.current);
      pendingZoomRafRef.current = 0;
    }
    if (pendingRangeRafRef.current !== 0) {
      window.cancelAnimationFrame(pendingRangeRafRef.current);
      pendingRangeRafRef.current = 0;
    }
    if (pendingHoverRafRef.current !== 0) {
      window.cancelAnimationFrame(pendingHoverRafRef.current);
      pendingHoverRafRef.current = 0;
    }
    if (pendingScrubRafRef.current !== 0) {
      window.cancelAnimationFrame(pendingScrubRafRef.current);
      pendingScrubRafRef.current = 0;
    }
  };

  const dismissChartVisuals = (notifyNull: boolean) => {
    if (!hasActiveVisualsRef.current && lastReportedAxisValRef.current === null) {
      return;
    }

    hasActiveVisualsRef.current = false;
    const chart = chartInstanceRef.current;
    if (chart) {
      try {
        chart.dispatchAction({ type: 'hideTip' });
        chart.dispatchAction({
          type: 'updateAxisPointer',
          currTrigger: 'leave',
        });
        const count = seriesCountRef.current;
        if (count > 0) {
          for (let i = 0; i < count; i += 1) {
            chart.dispatchAction({ type: 'downplay', seriesIndex: i });
          }
        } else {
          chart.dispatchAction({ type: 'downplay' });
        }
      } catch {
        // Silencioso
      }
    }
    if (notifyNull && lastReportedAxisValRef.current !== null) {
      lastReportedAxisValRef.current = null;
      pendingHoverValRef.current = null;
      axisPointHandlerRef.current?.(null);
    }
  };

  const inspectAtClientPoint = (clientX: number, clientY: number) => {
    const chart = chartInstanceRef.current;
    const box = getBox();
    if (!box || !chart) return;
    const localX = Math.max(0, Math.min(box.width, clientX - box.left));
    const localY = Math.max(0, Math.min(box.height, clientY - box.top));
    hasActiveVisualsRef.current = true;

    try {
      chart.dispatchAction({
        type: 'showTip',
        x: localX,
        y: localY,
      });
    } catch {
      // Silencioso
    }
  };

  /** Convierte un punto de pantalla (dedo/ratón) a valor del eje X usando el box cacheado sin reflow */
  const pixelToAxisX = (clientX: number, clientY: number): number | null => {
    const chart = chartInstanceRef.current;
    const box = getBox();
    if (!box || !chart || box.width <= 0 || box.height <= 0) return null;

    const localX = Math.max(0, Math.min(box.width, clientX - box.left));
    const midY = box.height * 0.5;
    const localY = Math.max(0, Math.min(box.height, clientY - box.top));

    const tryConvert = (x: number, y: number): number | null => {
      try {
        const converted = chart.convertFromPixel({ seriesIndex: 0 }, [x, y]);
        if (
          Array.isArray(converted) &&
          typeof converted[0] === 'number' &&
          Number.isFinite(converted[0])
        ) {
          return converted[0];
        }
        if (typeof converted === 'number' && Number.isFinite(converted)) {
          return converted;
        }
      } catch {
        // Silencioso
      }
      return null;
    };

    return (
      tryConvert(localX, midY) ??
      tryConvert(localX, localY) ??
      tryConvert(Math.min(box.width - 12, Math.max(44, localX)), midY)
    );
  };

  /** Resuelve el valor del eje X y notifica pin (síncrono en toque/clic, rAF en arrastre continuo) */
  const pinPointAtClientCoords = (clientX: number, clientY: number) => {
    inspectAtClientPoint(clientX, clientY);
    const val = pixelToAxisX(clientX, clientY) ?? lastReportedAxisValRef.current;
    if (val !== null) {
      hasActiveVisualsRef.current = true;
      lastReportedAxisValRef.current = val;
      lastReportedRangeRef.current = null;
      lastScrollYRef.current =
        typeof window !== 'undefined' ? window.scrollY : 0;
      axisPointPinHandlerRef.current?.(val);
    }
  };

  const scheduleScrubPin = (clientX: number, clientY: number) => {
    pendingScrubCoordsRef.current = { x: clientX, y: clientY };
    if (pendingScrubRafRef.current !== 0) return;
    pendingScrubRafRef.current = window.requestAnimationFrame(() => {
      pendingScrubRafRef.current = 0;
      const coords = pendingScrubCoordsRef.current;
      if (coords) {
        pinPointAtClientCoords(coords.x, coords.y);
      }
    });
  };

  const emitRangeChange = (rawA: number, rawB: number, immediate = false) => {
    const next: readonly [number, number] =
      rawA <= rawB ? [rawA, rawB] : [rawB, rawA];
    const prev = lastReportedRangeRef.current;
    if (prev && prev[0] === next[0] && prev[1] === next[1]) return;
    lastReportedRangeRef.current = next;
    lastScrollYRef.current =
      typeof window !== 'undefined' ? window.scrollY : 0;

    if (immediate) {
      if (pendingRangeRafRef.current !== 0) {
        window.cancelAnimationFrame(pendingRangeRafRef.current);
        pendingRangeRafRef.current = 0;
      }
      axisRangeHandlerRef.current?.(next);
      return;
    }

    pendingRangeValRef.current = next;
    if (pendingRangeRafRef.current !== 0) return;
    pendingRangeRafRef.current = window.requestAnimationFrame(() => {
      pendingRangeRafRef.current = 0;
      if (pendingRangeValRef.current) {
        axisRangeHandlerRef.current?.(pendingRangeValRef.current);
      }
    });
  };

  const emitZoomChange = (next: ChartZoomWindow, immediate = false) => {
    const clean = clampZoomWindow(next.start, next.end, minZoomSpanRef.current);
    const prev = zoomRef.current;
    if (prev.start === clean.start && prev.end === clean.end) return;
    zoomRef.current = clean;

    if (immediate) {
      if (pendingZoomRafRef.current !== 0) {
        window.cancelAnimationFrame(pendingZoomRafRef.current);
        pendingZoomRafRef.current = 0;
      }
      zoomChangeHandlerRef.current?.(clean);
      return;
    }

    pendingZoomValRef.current = clean;
    if (pendingZoomRafRef.current !== 0) return;
    pendingZoomRafRef.current = window.requestAnimationFrame(() => {
      pendingZoomRafRef.current = 0;
      if (pendingZoomValRef.current) {
        zoomChangeHandlerRef.current?.(pendingZoomValRef.current);
      }
    });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = supportsCanvas2D() ? 'canvas' : 'svg';
    const chart = echarts.init(container, undefined, {
      renderer,
      devicePixelRatio:
        typeof window !== 'undefined'
          ? Math.min(2, window.devicePixelRatio || 1)
          : 1,
    });
    chartInstanceRef.current = chart;
    lastStructureKeyRef.current = '';
    const initialBox = refreshCachedBox();
    if (initialBox) {
      lastResizedDimsRef.current = {
        w: Math.round(initialBox.width),
        h: Math.round(initialBox.height),
      };
    }

    const markVisualsActive = () => {
      hasActiveVisualsRef.current = true;
    };

    const handleClick = (params: ECElementEvent) => {
      hasActiveVisualsRef.current = true;
      clickHandlerRef.current?.(params);
    };
    chart.on('click', handleClick);
    chart.on('mouseover', markVisualsActive);
    chart.on('highlight', markVisualsActive);

    const handleLegendSelectChanged = (rawEvent: unknown) => {
      const ev = rawEvent as { selected?: Record<string, boolean> };
      if (!ev?.selected || typeof ev.selected !== 'object') return;
      const nextSelected = { ...ev.selected };
      legendSelectedRef.current = nextSelected;
      legendSelectHandlerRef.current?.(nextSelected);
    };
    chart.on('legendselectchanged', handleLegendSelectChanged);

    // Coalesce del hover a 1 actualización por frame para ir fluido a 155 Hz en PC
    const handleAxisPointer = (rawEvent: unknown) => {
      if (Date.now() - lastTouchTimeRef.current < 900) return;
      const ev = rawEvent as {
        axesInfo?: ReadonlyArray<{ value?: number | string }>;
      };
      const val = ev.axesInfo?.[0]?.value;
      if (typeof val === 'number' || typeof val === 'string') {
        hasActiveVisualsRef.current = true;
        if (lastReportedAxisValRef.current === val) return;
        lastReportedAxisValRef.current = val;
        pendingHoverValRef.current = val;
        if (pendingHoverRafRef.current !== 0) return;
        pendingHoverRafRef.current = window.requestAnimationFrame(() => {
          pendingHoverRafRef.current = 0;
          axisPointHandlerRef.current?.(pendingHoverValRef.current);
        });
      }
    };
    chart.on('updateAxisPointer', handleAxisPointer);

    const handleGlobalOut = () => {
      if (Date.now() - lastTouchTimeRef.current < 900) return;
      hasActiveVisualsRef.current = false;
      if (lastReportedAxisValRef.current !== null) {
        lastReportedAxisValRef.current = null;
        pendingHoverValRef.current = null;
        if (pendingHoverRafRef.current !== 0) {
          window.cancelAnimationFrame(pendingHoverRafRef.current);
          pendingHoverRafRef.current = 0;
        }
        axisPointHandlerRef.current?.(null);
      }
    };
    chart.on('globalout', handleGlobalOut);

    const zr = chart.getZr();
    const handleZrClick = (event: { target?: unknown }) => {
      if (!event.target) {
        blankClickHandlerRef.current?.();
      }
    };
    zr.on('click', handleZrClick);

    const handleContainerPointerDown = () => {
      if (!enableZoomRef.current) {
        hasActiveVisualsRef.current = true;
      }
    };
    container.addEventListener('pointerdown', handleContainerPointerDown, {
      passive: true,
    });

    // Oculta tooltips/crosshair al tocar limpiamente fuera (solo si hay algo activo)
    let outsideTap: {
      readonly pointerId: number;
      readonly startX: number;
      readonly startY: number;
    } | null = null;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        !hasActiveVisualsRef.current &&
        lastReportedAxisValRef.current === null
      ) {
        outsideTap = null;
        return;
      }
      const target = event.target as Node | null;
      if (target && container.contains(target)) {
        outsideTap = null;
        return;
      }
      if (
        enableZoomRef.current &&
        target instanceof Element &&
        target.closest('[data-chart-inspector="true"]')
      ) {
        outsideTap = null;
        return;
      }
      outsideTap = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
      };
    };

    const handleOutsidePointerMove = (event: PointerEvent) => {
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

    const handleOutsidePointerUp = (event: PointerEvent) => {
      if (!outsideTap || event.pointerId !== outsideTap.pointerId) return;
      const dist = Math.hypot(
        event.clientX - outsideTap.startX,
        event.clientY - outsideTap.startY,
      );
      outsideTap = null;
      if (dist <= 10) {
        dismissChartVisuals(true);
      }
    };

    const handleOutsidePointerCancel = () => {
      outsideTap = null;
    };

    // Fast-path en scroll: si no hay tooltip/crosshair abierto, sale en O(1) sin tocar el DOM ni ECharts
    const handleGlobalScroll = (event: Event) => {
      if (
        !hasActiveVisualsRef.current &&
        lastReportedAxisValRef.current === null
      ) {
        return;
      }

      const target = event.target;
      const isInspectorScroll =
        target instanceof Element &&
        Boolean(target.closest('[data-chart-inspector="true"]'));
      const chartIsInsideInspector = Boolean(
        container.closest('[data-chart-inspector="true"]'),
      );

      if (isInspectorScroll && !chartIsInsideInspector) {
        return;
      }

      if (enableZoomRef.current && typeof window !== 'undefined') {
        const dy = Math.abs(window.scrollY - lastScrollYRef.current);
        if (dy < 28) return;
        lastScrollYRef.current = window.scrollY;
      }

      dismissChartVisuals(!enableZoomRef.current);
    };

    const handleWindowBlur = () => {
      dismissChartVisuals(true);
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    document.addEventListener('pointermove', handleOutsidePointerMove, true);
    document.addEventListener('pointerup', handleOutsidePointerUp, true);
    document.addEventListener(
      'pointercancel',
      handleOutsidePointerCancel,
      true,
    );
    window.addEventListener('scroll', handleGlobalScroll, {
      capture: true,
      passive: true,
    });
    window.addEventListener('blur', handleWindowBlur);

    // ResizeObserver limpio: solo redimensiona si el tamaño cambia >= 2px (0 llamadas durante scroll normal)
    let resizeRafId = 0;
    let settleTimerId = 0;
    let lastResizeAt = 0;
    let nextW = lastResizedDimsRef.current.w;
    let nextH = lastResizedDimsRef.current.h;

    const commitResize = () => {
      if (nextW <= 0 || nextH <= 0) return;
      if (
        Math.abs(nextW - lastResizedDimsRef.current.w) < 2 &&
        Math.abs(nextH - lastResizedDimsRef.current.h) < 2
      ) {
        return;
      }
      lastResizeAt = performance.now();
      lastResizedDimsRef.current = { w: nextW, h: nextH };
      cachedBoxRef.current = null;
      chartInstanceRef.current?.resize({
        width: nextW,
        height: nextH,
        silent: true,
      });
    };

    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      nextW = Math.round(entry.contentRect.width);
      nextH = Math.round(entry.contentRect.height);
      if (nextW <= 0 || nextH <= 0) return;

      const widthChanged = Math.abs(nextW - lastResizedDimsRef.current.w) >= 2;
      const heightChanged = Math.abs(nextH - lastResizedDimsRef.current.h) >= 2;
      if (!widthChanged && !heightChanged) return;

      if (settleTimerId !== 0) {
        window.clearTimeout(settleTimerId);
        settleTimerId = 0;
      }

      if (widthChanged || performance.now() - lastResizeAt >= 48) {
        if (resizeRafId === 0) {
          resizeRafId = window.requestAnimationFrame(() => {
            resizeRafId = 0;
            commitResize();
          });
        }
      }

      settleTimerId = window.setTimeout(() => {
        settleTimerId = 0;
        commitResize();
      }, 45);
    });
    observer.observe(container);

    return () => {
      if (resizeRafId !== 0) {
        window.cancelAnimationFrame(resizeRafId);
      }
      if (settleTimerId !== 0) {
        window.clearTimeout(settleTimerId);
      }
      cancelPendingGestureFrames();
      observer.disconnect();
      container.removeEventListener('pointerdown', handleContainerPointerDown);
      document.removeEventListener(
        'pointerdown',
        handleOutsidePointerDown,
        true,
      );
      document.removeEventListener(
        'pointermove',
        handleOutsidePointerMove,
        true,
      );
      document.removeEventListener('pointerup', handleOutsidePointerUp, true);
      document.removeEventListener(
        'pointercancel',
        handleOutsidePointerCancel,
        true,
      );
      window.removeEventListener('scroll', handleGlobalScroll, {
        capture: true,
      });
      window.removeEventListener('blur', handleWindowBlur);
      chart.off('click', handleClick);
      chart.off('mouseover', markVisualsActive);
      chart.off('highlight', markVisualsActive);
      chart.off('legendselectchanged', handleLegendSelectChanged);
      chart.off('updateAxisPointer', handleAxisPointer);
      chart.off('globalout', handleGlobalOut);
      zr.off('click', handleZrClick);
      chart.dispose();
      chartInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    seriesCountRef.current = getSeriesCount(option);
    const chart = chartInstanceRef.current;
    if (!chart) return;

    const structureKey = buildOptionStructureKey(option);
    const structureChanged = structureKey !== lastStructureKeyRef.current;
    lastStructureKeyRef.current = structureKey;

    const effectiveOption = applyPreservedLegendSelection(
      option,
      legendSelectedRef.current,
    );

    chart.setOption(effectiveOption, {
      notMerge: structureChanged,
      lazyUpdate: true,
    });
  }, [option]);

  useEffect(() => {
    if (!enableZoomControls || !zoomWindow) return;
    zoomRef.current = clampZoomWindow(
      zoomWindow.start,
      zoomWindow.end,
      minZoomSpan,
    );
  }, [enableZoomControls, minZoomSpan, zoomWindow]);

  useEffect(() => {
    if (clearPointerToken > 0) {
      dismissChartVisuals(false);
      lastReportedAxisValRef.current = null;
      lastReportedRangeRef.current = null;
    }
  }, [clearPointerToken]);

  useEffect(() => {
    if (!enableZoomControls) return;
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (event: WheelEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
      const target = event.target as Node | null;
      const box = refreshCachedBox();
      if (!box) return;
      const insideRect =
        event.clientX >= box.left &&
        event.clientX <= box.left + box.width &&
        event.clientY >= box.top &&
        event.clientY <= box.top + box.height;

      if (!insideRect && (!target || !container.contains(target))) return;

      event.preventDefault();
      event.stopPropagation();

      const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
      if (delta === 0) return;

      const anchor = box.width > 0 ? (event.clientX - box.left) / box.width : 0.5;
      const factor =
        Math.abs(delta) >= 40
          ? delta < 0
            ? 0.78
            : 1.28
          : Math.exp(Math.max(-120, Math.min(120, delta)) * 0.008);

      dismissChartVisuals(true);
      const next = scaleZoomAroundAnchor(
        zoomRef.current,
        factor,
        anchor,
        minZoomSpanRef.current,
      );
      emitZoomChange(next);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTypingInField(document.activeElement)) return;

      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const isZoomIn =
          event.key === '+' ||
          event.key === '=' ||
          event.code === 'Equal' ||
          event.code === 'NumpadAdd' ||
          event.code === 'BracketRight';

        const isZoomOut =
          event.key === '-' ||
          event.key === '_' ||
          event.code === 'Minus' ||
          event.code === 'NumpadSubtract' ||
          event.code === 'Slash';

        const isZoomReset =
          event.key === '0' ||
          event.code === 'Digit0' ||
          event.code === 'Numpad0';

        if (isZoomIn) {
          event.preventDefault();
          event.stopPropagation();
          dismissChartVisuals(true);
          emitZoomChange(
            scaleZoomAroundAnchor(
              zoomRef.current,
              0.72,
              0.5,
              minZoomSpanRef.current,
            ),
            true,
          );
          return;
        }

        if (isZoomOut) {
          event.preventDefault();
          event.stopPropagation();
          dismissChartVisuals(true);
          emitZoomChange(
            scaleZoomAroundAnchor(
              zoomRef.current,
              1.38,
              0.5,
              minZoomSpanRef.current,
            ),
            true,
          );
          return;
        }

        if (isZoomReset) {
          event.preventDefault();
          event.stopPropagation();
          dismissChartVisuals(true);
          emitZoomChange({ start: 0, end: 100 }, true);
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
          emitZoomChange(
            shiftZoomWindow(
              zoomRef.current,
              event.key === 'ArrowLeft' ? -step : step,
              minZoomSpanRef.current,
            ),
            true,
          );
        }
      }
    };

    let mouseDrag: {
      startX: number;
      initialWindow: ChartZoomWindow;
      moved: boolean;
    } | null = null;

    let mouseRangeAnchor: number | null = null;

    const handleMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      lastMouseDraggedRef.current = false;
      refreshCachedBox();

      // PC: Shift + arrastrar activa el comparador de rango entre 2 puntos
      if (event.shiftKey && axisRangeHandlerRef.current) {
        const startAxisVal = pixelToAxisX(event.clientX, event.clientY);
        if (startAxisVal !== null) {
          event.preventDefault();
          mouseRangeAnchor = startAxisVal;
          lastMouseDraggedRef.current = true;
          dismissChartVisuals(true);
          emitRangeChange(startAxisVal, startAxisVal, true);
          return;
        }
      }

      if (isPanLockedRef.current) return;
      const span = zoomRef.current.end - zoomRef.current.start;
      if (span >= 99.5) return;

      mouseDrag = {
        startX: event.clientX,
        initialWindow: zoomRef.current,
        moved: false,
      };
    };

    const handleMouseMove = (event: MouseEvent) => {
      if (mouseRangeAnchor !== null) {
        const currAxisVal = pixelToAxisX(event.clientX, event.clientY);
        if (currAxisVal !== null) {
          emitRangeChange(mouseRangeAnchor, currAxisVal);
        }
        return;
      }

      if (!mouseDrag) return;
      const box = getBox();
      if (!box || box.width <= 0) return;

      const dx = event.clientX - mouseDrag.startX;
      if (!mouseDrag.moved && Math.abs(dx) < 5) return;

      mouseDrag.moved = true;
      lastMouseDraggedRef.current = true;
      dismissChartVisuals(true);
      const span = mouseDrag.initialWindow.end - mouseDrag.initialWindow.start;
      const deltaPct = -(dx / box.width) * span;
      emitZoomChange(
        shiftZoomWindow(
          mouseDrag.initialWindow,
          deltaPct,
          minZoomSpanRef.current,
        ),
      );
    };

    const handleMouseUp = () => {
      if (mouseRangeAnchor !== null) {
        mouseRangeAnchor = null;
      }
      mouseDrag = null;
    };

    const handleContainerClick = (event: MouseEvent) => {
      if (Date.now() - lastTouchTimeRef.current < 900) return;
      if (lastMouseDraggedRef.current) {
        lastMouseDraggedRef.current = false;
        return;
      }

      refreshCachedBox();
      pinPointAtClientCoords(event.clientX, event.clientY);
    };

    let pinchState: {
      initialDist: number;
      initialMidX: number;
      initialWindow: ChartZoomWindow;
    } | null = null;

    let rangeTouchActive = false;

    let singleTouch: {
      startX: number;
      startY: number;
      initialWindow: ChartZoomWindow;
      axis: 'x' | 'y' | null;
      mode: 'pan' | 'scrub';
      didDrag: boolean;
    } | null = null;

    let suppressInspectUntil = 0;

    const handleTouchStart = (event: TouchEvent) => {
      lastTouchTimeRef.current = Date.now();
      refreshCachedBox();

      if (event.touches.length >= 2) {
        event.preventDefault();
        event.stopPropagation();
        singleTouch = null;
        suppressInspectUntil = Date.now() + 450;
        dismissChartVisuals(true);

        const t1 = event.touches[0];
        const t2 = event.touches[1];

        // Candado puesto (🔒): 2 dedos simultáneos miden variación % entre ambos puntos.
        // Candado quitado (🔓): 2 dedos hacen pinch-to-zoom normal.
        if (isPanLockedRef.current && axisRangeHandlerRef.current) {
          rangeTouchActive = true;
          pinchState = null;
          const x1 = pixelToAxisX(t1.clientX, t1.clientY);
          const x2 = pixelToAxisX(t2.clientX, t2.clientY);
          if (x1 !== null && x2 !== null) {
            emitRangeChange(x1, x2, true);
          }
          return;
        }

        rangeTouchActive = false;
        if (lastReportedRangeRef.current !== null) {
          lastReportedRangeRef.current = null;
          axisRangeHandlerRef.current?.(null);
        }

        const dist = Math.hypot(
          t2.clientX - t1.clientX,
          t2.clientY - t1.clientY,
        );
        pinchState = {
          initialDist: Math.max(10, dist),
          initialMidX: (t1.clientX + t2.clientX) / 2,
          initialWindow: zoomRef.current,
        };
        return;
      }

      if (event.touches.length === 1) {
        pinchState = null;
        if (rangeTouchActive || Date.now() < suppressInspectUntil) {
          event.stopPropagation();
          dismissChartVisuals(true);
          return;
        }

        const t = event.touches[0];
        const span = zoomRef.current.end - zoomRef.current.start;
        const shouldPan = !isPanLockedRef.current && span < 99.5;

        singleTouch = {
          startX: t.clientX,
          startY: t.clientY,
          initialWindow: zoomRef.current,
          axis: null,
          mode: shouldPan ? 'pan' : 'scrub',
          didDrag: false,
        };
      }
    };

    const handleTouchMove = (event: TouchEvent) => {
      lastTouchTimeRef.current = Date.now();
      const box = getBox();
      if (!box || box.width <= 0) return;

      if (event.touches.length >= 2) {
        event.preventDefault();
        event.stopPropagation();
        suppressInspectUntil = Date.now() + 450;
        dismissChartVisuals(true);

        const t1 = event.touches[0];
        const t2 = event.touches[1];

        if (isPanLockedRef.current && axisRangeHandlerRef.current) {
          rangeTouchActive = true;
          pinchState = null;
          const x1 = pixelToAxisX(t1.clientX, t1.clientY);
          const x2 = pixelToAxisX(t2.clientX, t2.clientY);
          if (x1 !== null && x2 !== null) {
            emitRangeChange(x1, x2);
          }
          return;
        }

        rangeTouchActive = false;
        if (!pinchState) {
          pinchState = {
            initialDist: Math.max(
              10,
              Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY),
            ),
            initialMidX: (t1.clientX + t2.clientX) / 2,
            initialWindow: zoomRef.current,
          };
          return;
        }

        const currentDist = Math.hypot(
          t2.clientX - t1.clientX,
          t2.clientY - t1.clientY,
        );
        if (currentDist < 10) return;

        const currentMidX = (t1.clientX + t2.clientX) / 2;
        const scale = pinchState.initialDist / currentDist;
        const anchor = (pinchState.initialMidX - box.left) / box.width;

        const scaled = scaleZoomAroundAnchor(
          pinchState.initialWindow,
          scale,
          anchor,
          minZoomSpanRef.current,
        );
        const scaledSpan = scaled.end - scaled.start;
        const panDeltaPct =
          -((currentMidX - pinchState.initialMidX) / box.width) * scaledSpan;

        emitZoomChange(
          shiftZoomWindow(scaled, panDeltaPct, minZoomSpanRef.current),
        );
        return;
      }

      if (event.touches.length === 1) {
        if (rangeTouchActive || Date.now() < suppressInspectUntil) {
          event.stopPropagation();
          dismissChartVisuals(true);
          return;
        }

        if (!singleTouch) return;
        const t = event.touches[0];
        const dx = t.clientX - singleTouch.startX;
        const dy = t.clientY - singleTouch.startY;

        if (singleTouch.axis === null && Math.hypot(dx, dy) > 8) {
          singleTouch.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
        }

        if (singleTouch.axis === 'y') {
          singleTouch.didDrag = true;
          return;
        }

        if (singleTouch.axis === 'x') {
          singleTouch.didDrag = true;
          event.preventDefault();
          event.stopPropagation();

          if (singleTouch.mode === 'pan') {
            dismissChartVisuals(true);
            const span =
              singleTouch.initialWindow.end - singleTouch.initialWindow.start;
            const deltaPct = -(dx / box.width) * span;
            emitZoomChange(
              shiftZoomWindow(
                singleTouch.initialWindow,
                deltaPct,
                minZoomSpanRef.current,
              ),
            );
          } else {
            scheduleScrubPin(t.clientX, t.clientY);
          }
        }
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      lastTouchTimeRef.current = Date.now();

      if (rangeTouchActive) {
        event.stopPropagation();
        suppressInspectUntil = Date.now() + 400;
        if (event.touches.length === 0) {
          rangeTouchActive = false;
        }
        singleTouch = null;
        return;
      }

      if (pinchState !== null) {
        event.stopPropagation();
        suppressInspectUntil = Date.now() + 400;
        dismissChartVisuals(true);
      } else if (
        singleTouch &&
        !singleTouch.didDrag &&
        event.changedTouches.length > 0 &&
        Date.now() >= suppressInspectUntil
      ) {
        const t = event.changedTouches[0];
        pinPointAtClientCoords(t.clientX, t.clientY);
      }

      if (event.touches.length < 2) {
        pinchState = null;
      }
      if (event.touches.length === 0) {
        singleTouch = null;
      }
    };

    window.addEventListener('wheel', handleWheel, {
      capture: true,
      passive: false,
    });
    window.addEventListener('keydown', handleKeyDown, true);
    container.addEventListener('mousedown', handleMouseDown);
    container.addEventListener('click', handleContainerClick);
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mouseup', handleMouseUp);
    container.addEventListener('touchstart', handleTouchStart, {
      capture: true,
      passive: false,
    });
    container.addEventListener('touchmove', handleTouchMove, {
      capture: true,
      passive: false,
    });
    container.addEventListener('touchend', handleTouchEnd, { capture: true });
    container.addEventListener('touchcancel', handleTouchEnd, {
      capture: true,
    });

    return () => {
      window.removeEventListener('wheel', handleWheel, { capture: true });
      window.removeEventListener('keydown', handleKeyDown, true);
      container.removeEventListener('mousedown', handleMouseDown);
      container.removeEventListener('click', handleContainerClick);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      container.removeEventListener('touchstart', handleTouchStart, {
        capture: true,
      });
      container.removeEventListener('touchmove', handleTouchMove, {
        capture: true,
      });
      container.removeEventListener('touchend', handleTouchEnd, {
        capture: true,
      });
      container.removeEventListener('touchcancel', handleTouchEnd, {
        capture: true,
      });
    };
  }, [enableZoomControls]);

  const isZoomedNow =
    enableZoomControls &&
    zoomWindow !== undefined &&
    zoomWindow.end - zoomWindow.start < 99.5;

  const cursorClass = enableZoomControls
    ? isPanLocked
      ? 'cursor-crosshair'
      : isZoomedNow
        ? 'cursor-grab active:cursor-grabbing'
        : 'cursor-pointer'
    : '';

  return (
    <div
      ref={containerRef}
      tabIndex={enableZoomControls ? 0 : undefined}
      style={{ height, contain: 'layout style' }}
      data-highlight-keep="true"
      className={`relative isolate w-full overflow-hidden select-none focus:outline-none ${cursorClass} ${className}`}
    />
  );
});