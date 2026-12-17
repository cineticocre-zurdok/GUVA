// Cálculos puros del dashboard del administrador.
import { redondear2 } from './ruta';
import type { ResumenDiario } from './tipos';

export type Periodo = 'hoy' | '7d' | '30d' | 'mes';

export const NOMBRE_PERIODO: Record<Periodo, string> = {
  hoy: 'Hoy', '7d': 'Últimos 7 días', '30d': 'Últimos 30 días', mes: 'Este mes'
};

const sumarDias = (dia: string, n: number) =>
  new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Rango [desde, hasta] (AAAA-MM-DD, inclusivo) del periodo, terminando en `hoy`. */
export function rangoPeriodo(p: Periodo, hoy: string): [string, string] {
  if (p === 'hoy') return [hoy, hoy];
  if (p === '7d') return [sumarDias(hoy, -6), hoy];
  if (p === '30d') return [sumarDias(hoy, -29), hoy];
  return [`${hoy.slice(0, 8)}01`, hoy];
}

/** Todos los días del rango, para que los días sin movimiento aparezcan en cero. */
export function diasDelRango(desde: string, hasta: string): string[] {
  const dias: string[] = [];
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) dias.push(d);
  return dias;
}

const CAMPOS = ['venta_neta', 'venta_ruta', 'venta_mayoreo', 'venta_mostrador', 'venta_credito', 'costo_vendido',
  'margen_bruto', 'cobrado', 'gastos', 'resultado_operativo_estimado', 'flujo_efectivo_operativo',
  'devoluciones', 'reembolsos'] as const;
export type Totales = Record<(typeof CAMPOS)[number], number>;

export function sumarResumen(filas: ResumenDiario[]): Totales {
  const t = Object.fromEntries(CAMPOS.map(c => [c, 0])) as Totales;
  for (const f of filas) for (const c of CAMPOS) t[c] = redondear2(t[c] + Number(f[c] ?? 0));
  return t;
}

/** Serie diaria completa (días faltantes en cero). */
export function serieDiaria(filas: ResumenDiario[], desde: string, hasta: string) {
  const m = new Map(filas.map(f => [f.dia, f]));
  return diasDelRango(desde, hasta).map(dia => {
    const f = m.get(dia);
    return { dia, ruta: Number(f?.venta_ruta ?? 0), mayoreo: Number(f?.venta_mayoreo ?? 0), mostrador: Number(f?.venta_mostrador ?? 0) };
  });
}

export interface FilaRentabilidad { producto_id: string; cantidad: number; venta_neta: number; margen_bruto: number }

/** Productos ordenados por margen bruto (venta − costo) en el periodo. */
export function topProductos(filas: FilaRentabilidad[], n = 8) {
  const m = new Map<string, { producto_id: string; piezas: number; venta: number; margen: number }>();
  for (const f of filas) {
    const a = m.get(f.producto_id) ?? { producto_id: f.producto_id, piezas: 0, venta: 0, margen: 0 };
    a.piezas += Number(f.cantidad);
    a.venta = redondear2(a.venta + Number(f.venta_neta));
    a.margen = redondear2(a.margen + Number(f.margen_bruto));
    m.set(f.producto_id, a);
  }
  return [...m.values()].sort((a, b) => b.margen - a.margen).slice(0, n)
    .map(x => ({ ...x, pct: x.venta > 0 ? redondear2(x.margen / x.venta * 100) : 0 }));
}

/** Tope "redondo" para el eje: 1, 2 o 5 × 10^k por encima del máximo. */
export function topeEje(max: number): number {
  if (max <= 0) return 1;
  const k = Math.pow(10, Math.floor(Math.log10(max)));
  for (const m of [1, 2, 5, 10]) if (m * k >= max) return m * k;
  return 10 * k;
}
