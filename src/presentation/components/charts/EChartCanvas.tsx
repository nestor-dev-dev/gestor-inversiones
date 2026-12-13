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
  /** Activa zoom y pan universales (Ctrl+rueda, Ctrl +/-/0, pinch 2 dedos, arrastre) */
  readonly enableZoomControls?: boolean;
  /** Si es true (candado cerrado), 1 dedo/arrastre recorre puntos en vez de desplazar el gráfico */
  readonly isPanLocked?: boolean;
  readonly zoomWindow?: ChartZoomWindow;
  readonly minZoomSpan?: number;
  readonly onZoomChange?: (next: ChartZoomWindow) => void;
  /** Notifica el valor del eje X del punto actualmente inspeccionado (o null al salir/cerrar) */
  readonly onAxisPointChange?: (axisValue: number | string | null) => void;
  /** Incrementar para ocultar programáticamente el puntero/crosshair (ej. clic fuera) */
  readonly clearPointerToken?: number;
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
 * - Gestiona ciclo de vida (init/dispose) y ResizeObserver sin fugas de memoria.
 * - Soporta zoom/pan universal (Ctrl+rueda en captura, Ctrl +/-/0, pinch 2 dedos, arrastre 1 dedo/ratón).
 * - Soporta modo Candado (isPanLocked) para recorrer puntos con 1 dedo sin mover el zoom.
 * - Emite el punto inspeccionado (onAxisPointChange) para renderizar un panel externo sin tapar el gráfico.
 */
export function EChartCanvas({
  option,
  className = '',
  height = 320,
  onElementClick,
  onBlankClick,
  enableZoomControls = false,
  isPanLocked = false,
  zoomWindow,
  minZoomSpan = 0.25,
  onZoomChange,
  onAxisPointChange,
  clearPointerToken = 0,
}: EChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<ECharts | null>(null);

  const clickHandlerRef = useRef(onElementClick);
  const blankClickHandlerRef = useRef(onBlankClick);
  const zoomChangeHandlerRef = useRef(onZoomChange);
  const axisPointHandlerRef = useRef(onAxisPointChange);

  const enableZoomRef = useRef(enableZoomControls);
  const isPanLockedRef = useRef(isPanLocked);
  const minZoomSpanRef = useRef(minZoomSpan);
  const zoomRef = useRef<ChartZoomWindow>(zoomWindow ?? { start: 0, end: 100 });
  const lastTouchTimeRef = useRef(0);
  const lastReportedAxisValRef = useRef<number | string | null>(null);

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
    axisPointHandlerRef.current = onAxisPointChange;
  }, [onAxisPointChange]);

  useEffect(() => {
    enableZoomRef.current = enableZoomControls;
  }, [enableZoomControls]);

  useEffect(() => {
    isPanLockedRef.current = isPanLocked;
  }, [isPanLocked]);

  useEffect(() => {
    minZoomSpanRef.current = minZoomSpan;
  }, [minZoomSpan]);

  const hideAxisPointer = (notifyNull: boolean) => {
    const chart = chartInstanceRef.current;
    if (chart) {
      try {
        chart.dispatchAction({ type: 'hideTip' });
        chart.dispatchAction({
          type: 'updateAxisPointer',
          currTrigger: 'leave',
        });
      } catch {
        // Silencioso
      }
    }
    if (notifyNull && lastReportedAxisValRef.current !== null) {
      lastReportedAxisValRef.current = null;
      axisPointHandlerRef.current?.(null);
    }
  };

  const inspectAtClientPoint = (clientX: number, clientY: number) => {
    const container = containerRef.current;
    const chart = chartInstanceRef.current;
    if (!container || !chart) return;
    const rect = container.getBoundingClientRect();
    const localX = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const localY = Math.max(0, Math.min(rect.height, clientY - rect.top));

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

  const emitZoomChange = (next: ChartZoomWindow) => {
    const clean = clampZoomWindow(next.start, next.end, minZoomSpanRef.current);
    zoomRef.current = clean;
    zoomChangeHandlerRef.current?.(clean);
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

    const handleAxisPointer = (rawEvent: unknown) => {
      const ev = rawEvent as {
        axesInfo?: ReadonlyArray<{ value?: number | string }>;
      };
      const val = ev.axesInfo?.[0]?.value;
      if (typeof val === 'number' || typeof val === 'string') {
        if (lastReportedAxisValRef.current !== val) {
          lastReportedAxisValRef.current = val;
          axisPointHandlerRef.current?.(val);
        }
      }
    };
    chart.on('updateAxisPointer', handleAxisPointer);

    const handleGlobalOut = () => {
      // En táctil el punto permanece visible hasta tocar en otro sitio; en ratón desaparece al salir
      if (Date.now() - lastTouchTimeRef.current < 800) return;
      if (lastReportedAxisValRef.current !== null) {
        lastReportedAxisValRef.current = null;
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

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.off('click', handleClick);
      chart.off('updateAxisPointer', handleAxisPointer);
      chart.off('globalout', handleGlobalOut);
      zr.off('click', handleZrClick);
      chart.dispose();
      chartInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartInstanceRef.current;
    if (!chart) return;
    chart.setOption(option, { notMerge: true, lazyUpdate: true });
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
      hideAxisPointer(false);
      lastReportedAxisValRef.current = null;
    }
  }, [clearPointerToken]);

  // Gestos universales: Ctrl+rueda, Ctrl +/-/0, arrastre con ratón, pinch 2 dedos y 1 dedo (pan o scrub según candado)
  useEffect(() => {
    if (!enableZoomControls) return;
    const container = containerRef.current;
    if (!container) return;

    // 1) Ctrl + rueda (capturado en window comprobando si el cursor está sobre el gráfico -> 100% inmune a bloqueo de ECharts/navegador)
    const handleWheel = (event: WheelEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
      const target = event.target as Node | null;
      const rect = container.getBoundingClientRect();
      const insideRect =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;

      if (!insideRect && (!target || !container.contains(target))) return;

      event.preventDefault();
      event.stopPropagation();

      const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
      if (delta === 0) return;

      const anchor =
        rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
      // Rueda discreta de ratón vs pinch suave de trackpad
      const factor =
        Math.abs(delta) >= 40
          ? delta < 0
            ? 0.78
            : 1.28
          : Math.exp(Math.max(-120, Math.min(120, delta)) * 0.008);

      hideAxisPointer(true);
      const next = scaleZoomAroundAnchor(
        zoomRef.current,
        factor,
        anchor,
        minZoomSpanRef.current,
      );
      emitZoomChange(next);
    };

    // 2) Atajos de teclado (Ctrl +, Ctrl -, Ctrl 0, flechas)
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
          hideAxisPointer(true);
          emitZoomChange(
            scaleZoomAroundAnchor(
              zoomRef.current,
              0.72,
              0.5,
              minZoomSpanRef.current,
            ),
          );
          return;
        }

        if (isZoomOut) {
          event.preventDefault();
          event.stopPropagation();
          hideAxisPointer(true);
          emitZoomChange(
            scaleZoomAroundAnchor(
              zoomRef.current,
              1.38,
              0.5,
              minZoomSpanRef.current,
            ),
          );
          return;
        }

        if (isZoomReset) {
          event.preventDefault();
          event.stopPropagation();
          hideAxisPointer(true);
          emitZoomChange({ start: 0, end: 100 });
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
          );
        }
      }
    };

    // 3) Arrastre horizontal con ratón en PC (solo cuando el candado está abierto y hay zoom)
    let mouseDrag: {
      startX: number;
      initialWindow: ChartZoomWindow;
      moved: boolean;
    } | null = null;

    const handleMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || isPanLockedRef.current) return;
      const span = zoomRef.current.end - zoomRef.current.start;
      if (span >= 99.5) return;

      mouseDrag = {
        startX: event.clientX,
        initialWindow: zoomRef.current,
        moved: false,
      };
    };

    const handleMouseMove = (event: MouseEvent) => {
      if (!mouseDrag) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;

      const dx = event.clientX - mouseDrag.startX;
      if (!mouseDrag.moved && Math.abs(dx) < 5) return;

      mouseDrag.moved = true;
      hideAxisPointer(true);
      const span = mouseDrag.initialWindow.end - mouseDrag.initialWindow.start;
      const deltaPct = -(dx / rect.width) * span;
      emitZoomChange(
        shiftZoomWindow(
          mouseDrag.initialWindow,
          deltaPct,
          minZoomSpanRef.current,
        ),
      );
    };

    const handleMouseUp = () => {
      mouseDrag = null;
    };

    // 4) Gestos táctiles en móvil:
    //    - 2 dedos: siempre pinch-to-zoom sin abrir inspector
    //    - 1 dedo con candado CERRADO (o sin zoom): recorrer puntos suavemente
    //    - 1 dedo con candado ABIERTO y zoom activo: arrastrar para desplazar, o toque corto para inspeccionar ese punto
    let pinchState: {
      initialDist: number;
      initialMidX: number;
      initialWindow: ChartZoomWindow;
    } | null = null;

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

      if (event.touches.length >= 2) {
        event.preventDefault();
        event.stopPropagation();
        singleTouch = null;
        suppressInspectUntil = Date.now() + 450;
        hideAxisPointer(true);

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
        return;
      }

      if (event.touches.length === 1) {
        pinchState = null;
        if (Date.now() < suppressInspectUntil) {
          event.stopPropagation();
          hideAxisPointer(true);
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

        // En modo candado cerrado o sin zoom, inspecciona inmediatamente al apoyar el dedo
        if (!shouldPan) {
          inspectAtClientPoint(t.clientX, t.clientY);
        } else {
          // Interceptamos para no disparar el inspector mientras decide si quiere hacer pan
          event.stopPropagation();
        }
      }
    };

    const handleTouchMove = (event: TouchEvent) => {
      lastTouchTimeRef.current = Date.now();
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;

      if (event.touches.length >= 2) {
        event.preventDefault();
        event.stopPropagation();
        suppressInspectUntil = Date.now() + 450;
        hideAxisPointer(true);

        if (!pinchState) {
          const t1 = event.touches[0];
          const t2 = event.touches[1];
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

        emitZoomChange(
          shiftZoomWindow(scaled, panDeltaPct, minZoomSpanRef.current),
        );
        return;
      }

      if (event.touches.length === 1) {
        if (Date.now() < suppressInspectUntil) {
          event.stopPropagation();
          hideAxisPointer(true);
          return;
        }

        if (!singleTouch) return;
        const t = event.touches[0];
        const dx = t.clientX - singleTouch.startX;
        const dy = t.clientY - singleTouch.startY;

        if (singleTouch.axis === null && Math.hypot(dx, dy) > 8) {
          singleTouch.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
        }

        if (singleTouch.axis === 'x') {
          singleTouch.didDrag = true;
          event.preventDefault();
          event.stopPropagation();

          if (singleTouch.mode === 'pan') {
            hideAxisPointer(true);
            const span =
              singleTouch.initialWindow.end - singleTouch.initialWindow.start;
            const deltaPct = -(dx / rect.width) * span;
            emitZoomChange(
              shiftZoomWindow(
                singleTouch.initialWindow,
                deltaPct,
                minZoomSpanRef.current,
              ),
            );
          } else {
            // Modo candado cerrado o sin zoom: recorrer punto por punto suavemente
            inspectAtClientPoint(t.clientX, t.clientY);
          }
        }
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      lastTouchTimeRef.current = Date.now();

      if (pinchState !== null) {
        event.stopPropagation();
        suppressInspectUntil = Date.now() + 400;
        hideAxisPointer(true);
      } else if (
        singleTouch &&
        singleTouch.mode === 'pan' &&
        !singleTouch.didDrag &&
        event.changedTouches.length > 0 &&
        Date.now() >= suppressInspectUntil
      ) {
        // Toque corto en modo pan -> inspecciona exactamente ese punto
        const t = event.changedTouches[0];
        inspectAtClientPoint(t.clientX, t.clientY);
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
    window.addEventListener('mousemove', handleMouseMove);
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
        : ''
    : '';

  return (
    <div
      ref={containerRef}
      tabIndex={enableZoomControls ? 0 : undefined}
      style={{ height }}
      data-highlight-keep="true"
      className={`w-full select-none focus:outline-none ${cursorClass} ${className}`}
    />
  );
}