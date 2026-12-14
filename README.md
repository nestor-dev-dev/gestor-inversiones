# PatrimonioPro

Demo en vivo: https://nestor-dev-dev.github.io/gestor-inversiones/

Aplicación web para llevar el seguimiento de una cartera de inversión personal, calcular rebalanceos sin vender y simular la evolución del patrimonio a largo plazo (hasta 80 años). Funciona por completo en el navegador usando `localStorage`, sin backend ni cuentas de usuario.

Para probarla rápido sin introducir datos a mano, abre el menú **Datos** en la barra superior y pulsa **Cargar plantilla demo**. Se carga una cartera de ejemplo con 12 checkpoints históricos y un plan a 50 años dividido en tres etapas.

## Qué incluye

### Cartera y catálogo
- Registro de posiciones en 10 categorías (fondos de renta variable y fija, ETFs, acciones, cripto, oro, cuentas remuneradas y cuentas corrientes).
- Catálogo propio con más de 200 productos y 270 variantes (fondos indexados enlazados con sus ETFs equivalentes, TER, ISIN, ticker y fiscalidad), además de soporte para activos personalizados.
- Edición directa de importes en tabla, rentabilidad anual media por posición y filtro para ocultar categorías vacías.

### Simulador y gráfico variable
- Motor contable mensual que conecta los checkpoints reales del pasado con la proyección futura hasta un máximo de 80 años.
- Base de datos histórica en EUR (1990-2026) con más de 230 series para comparar rentabilidades en Base 100 o proyectar el capital actual, con ajustes opcionales de comisiones (TER) e inflación.
- Planificador de sueldo, gastos y operaciones futuras (compras, ventas, transferencias y gastos puntuales o periódicos) con fechas fijas, soporte para operaciones abiertas sin fecha de fin y vista tipo Gantt.
- Inspector interactivo sobre cualquier fecha del gráfico con desglose por activo y dos gráficos donut sincronizados (distribución por categoría e inversión frente a efectivo).

### Motor fiscal
- Soporte para 12 países y configuración de tramos personalizados.
- Indexación automática de los tramos fiscales a la inflación en años futuros.
- Cálculo del importe bruto necesario al configurar una retirada neta en jubilación, retención automática en cuentas remuneradas y detección de traspasos exentos entre fondos en España frente a otros vehículos o países.

### Rebalanceo, plataformas y guardado local
- Rebalanceo mediante nuevas aportaciones con pesos objetivo y bandas de tolerancia para evitar ventas innecesarias.
- Control de exposición por bróker o banco con alertas configurables (límite FGD, concentración por entidad y umbral del Modelo 721) y cálculo del colchón de emergencia en meses de gastos.
- Gestión de checkpoints históricos con agrupación diaria automática, fusión de registros consecutivos y aviso cuando pasan más de 3 meses sin actualizar los datos.
- Perfiles guardados en local dentro del navegador con autoguardado opcional y duplicado para hacer pruebas sin modificar la cartera principal.
- Exportación e importación completa en JSON, exportación de la cartera a CSV, modo privacidad y tema claro/oscuro.

## Estructura del proyecto

La lógica financiera, fiscal y de simulación está separada de React para poder probarla de forma aislada:

```text
src/
  domain/          Modelos y servicios puros (simulación, impuestos, histórico, rebalanceo, alertas y checkpoints)
  application/     Estado global con Context y reducer inmutable
  infrastructure/  Persistencia en localStorage, perfiles locales, backup JSON/CSV y sincronización de datos históricos
  data/            Catálogo de activos y base de rentabilidades históricas en EUR
  presentation/    Componentes React, gráficos con ECharts y utilidades de formato
```

## Stack

- React + TypeScript
- Vite
- Tailwind CSS
- Apache ECharts
- Vitest y Oxlint

## Tests

El repositorio incluye 49 tests unitarios repartidos en 6 suites (`simulationEngine`, `taxEngine`, `historicalCalculator`, `checkpointService`, `domainServices` y `storage`) que cubren la simulación mensual, el cálculo fiscal, el rendimiento histórico, los checkpoints y la persistencia.

## Ejecución en local

```bash
git clone [https://github.com/nestor-dev-dev/gestor-inversiones.git](https://github.com/nestor-dev-dev/gestor-inversiones.git)
cd gestor-inversiones
npm install
npm run dev
```

Otros comandos:

```bash
npx vitest run   # ejecuta los tests
npm run lint     # pasa el linter
npm run build    # genera la build de producción
```

## Autor

Néstor Mato Compte - Ingeniería de Software (UPM)
https://github.com/nestor-dev-dev
