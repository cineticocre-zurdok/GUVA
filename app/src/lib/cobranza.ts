// Cuentas por cobrar: agrupación por cliente y antigüedad de saldos (cálculos puros).
import { redondear2 } from './ruta';
import type { SaldoVenta } from './tipos';

export type Tramo = 'corriente' | 'd1_30' | 'd31_60' | 'd61';

export const NOMBRE_TRAMO: Record<Tramo, string> = {
  corriente: 'Al corriente',
  d1_30: 'Vencido 1–30 días',
  d31_60: 'Vencido 31–60 días',
  d61: 'Vencido más de 60 días'
};

/** Días entre dos fechas AAAA-MM-DD (b − a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Tramo de antigüedad según los días vencidos a la fecha `hoy`. Sin vencimiento = al corriente. */
export function tramo(vencimiento: string | null, hoy: string): Tramo {
  if (!vencimiento) return 'corriente';
  const d = diasEntre(vencimiento, hoy);
  if (d <= 0) return 'corriente';
  if (d <= 30) return 'd1_30';
  if (d <= 60) return 'd31_60';
  return 'd61';
}

export interface CuentaCliente {
  cliente_id: string;
  saldo: number;
  vencido: number;
  ventas: SaldoVenta[];
  tramos: Record<Tramo, number>;
  /** Días del saldo vencido más antiguo (0 si nada vence) */
  maxDiasVencido: number;
}

/** Agrupa las ventas con saldo por cliente; ordena por vencido y luego por saldo. */
export function cuentasPorCliente(saldos: SaldoVenta[], hoy: string): CuentaCliente[] {
  const m = new Map<string, CuentaCliente>();
  for (const s of saldos) {
    const saldo = Number(s.saldo);
    if (saldo <= 0) continue;
    let c = m.get(s.cliente_id);
    if (!c) {
      c = { cliente_id: s.cliente_id, saldo: 0, vencido: 0, ventas: [], maxDiasVencido: 0,
            tramos: { corriente: 0, d1_30: 0, d31_60: 0, d61: 0 } };
      m.set(s.cliente_id, c);
    }
    const t = tramo(s.fecha_vencimiento, hoy);
    c.saldo = redondear2(c.saldo + saldo);
    c.tramos[t] = redondear2(c.tramos[t] + saldo);
    if (t !== 'corriente') {
      c.vencido = redondear2(c.vencido + saldo);
      c.maxDiasVencido = Math.max(c.maxDiasVencido, diasEntre(s.fecha_vencimiento!, hoy));
    }
    c.ventas.push(s);
  }
  for (const c of m.values()) c.ventas.sort((a, b) => (a.fecha_vencimiento ?? '').localeCompare(b.fecha_vencimiento ?? ''));
  return [...m.values()].sort((a, b) => b.vencido - a.vencido || b.saldo - a.saldo);
}

/** Totales de la cartera por tramo. */
export function totalesCartera(cuentas: CuentaCliente[]) {
  const t: Record<Tramo, number> = { corriente: 0, d1_30: 0, d31_60: 0, d61: 0 };
  for (const c of cuentas) for (const k of Object.keys(t) as Tramo[]) t[k] = redondear2(t[k] + c.tramos[k]);
  const saldo = redondear2(cuentas.reduce((s, c) => s + c.saldo, 0));
  return { saldo, vencido: redondear2(saldo - t.corriente), tramos: t };
}
