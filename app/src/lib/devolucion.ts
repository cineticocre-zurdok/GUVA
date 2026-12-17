// Cálculos puros de la devolución de cliente. Replican registrar_devolucion_cliente
// (migración 0007) para mostrar el importe y el reembolso antes de enviar; el servidor decide.
import { redondear2 } from './ruta';

export interface VendidoProducto {
  producto_id: string;
  cantidad: number;   // piezas vendidas en la venta (suma de renglones)
  importe: number;    // importe neto vendido (con descuentos)
}

export interface DevueltoProducto { producto_id: string; cantidad: number; importe: number }

export interface Disponible extends VendidoProducto { quedan: number; importeRestante: number }

/** Suma renglones de venta y de devoluciones previas por producto. */
export function porDevolver(vendido: VendidoProducto[], devuelto: DevueltoProducto[]): Disponible[] {
  const m = new Map<string, Disponible>();
  for (const v of vendido) {
    const a = m.get(v.producto_id);
    if (a) { a.cantidad += v.cantidad; a.importe = redondear2(a.importe + Number(v.importe)); }
    else m.set(v.producto_id, { producto_id: v.producto_id, cantidad: v.cantidad, importe: Number(v.importe), quedan: 0, importeRestante: 0 });
  }
  for (const x of m.values()) { x.quedan = x.cantidad; x.importeRestante = x.importe; }
  for (const d of devuelto) {
    const x = m.get(d.producto_id);
    if (!x) continue;
    x.quedan -= d.cantidad;
    x.importeRestante = redondear2(x.importeRestante - Number(d.importe));
  }
  return [...m.values()];
}

/** Importe de devolver `n` piezas: si es todo lo que queda, el restante exacto. */
export function importeDevolucion(d: Disponible, n: number): number {
  if (n <= 0) return 0;
  if (n === d.quedan) return d.importeRestante;
  return redondear2(d.importe / d.cantidad * n);
}

/** Lo que exceda el saldo pendiente de la venta se reembolsa al cliente. */
export const reembolsoDevolucion = (importe: number, saldo: number) => redondear2(Math.max(0, importe - saldo));
