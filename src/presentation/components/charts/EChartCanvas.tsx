import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { ECElementEvent, ECharts, EChartsOption } from 'echarts';

interface EChartCanvasProps {
  readonly option: EChartsOption;
  readonly className?: string;
  readonly height?: number | string;
  readonly onElementClick?: (params: ECElementEvent) => void;
  readonly onBlankClick?: () => void;
}

/**
 * Wrapper desacoplado de Apache ECharts:
 * - Gestiona el ciclo de vida (init/dispose) sin fugas de memoria.
 * - Redimensiona fluidamente con ResizeObserver al cambiar el layout o ventana.
 * - Soporta eventos de clic en elementos (drill-down) y en fondo vacío (limpiar resaltado).
 */
export function EChartCanvas({
  option,
  className = '',
  height = 320,
  onElementClick,
  onBlankClick,
}: EChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<ECharts | null>(null);
  const clickHandlerRef = useRef(onElementClick);
  const blankClickHandlerRef = useRef(onBlankClick);

  useEffect(() => {
    clickHandlerRef.current = onElementClick;
  }, [onElementClick]);

  useEffect(() => {
    blankClickHandlerRef.current = onBlankClick;
  }, [onBlankClick]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = echarts.init(container, undefined, { renderer: 'svg' });
    chartInstanceRef.current = chart;

    const handleClick = (params: ECElementEvent) => {
      clickHandlerRef.current?.(params);
    };
    chart.on('click', handleClick);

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

  return (
    <div
      ref={containerRef}
      style={{ height }}
      data-highlight-keep="true"
      className={`w-full select-none ${className}`}
    />
  );
}