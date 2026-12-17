import { describe, expect, it } from 'vitest';
import { diasDelRango, rangoPeriodo, serieDiaria, sumarResumen, topeEje, topProductos } from './tablero';
import type { ResumenDiario } from './tipos';

const fila = (dia: string, venta_ruta: number, venta_mayoreo = 0): ResumenDiario => ({
  dia, venta_neta: venta_ruta + venta_mayoreo, venta_ruta, venta_mayoreo, venta_mostrador: 0, venta_credito: 0,
  costo_vendido: 0, margen_bruto: 0, cobrado: 0, gastos: 0, resultado_operativo_estimado: 0,
  flujo_efectivo_operativo: 0, devoluciones: 0, reembolsos: 0
});

describe('dashboard', () => {
  it('calcula rangos de periodo', () => {
    expect(rangoPeriodo('hoy', '2026-12-17')).toEqual(['2026-12-17', '2026-12-17']);
    expect(rangoPeriodo('7d', '2026-12-17')).toEqual(['2026-12-11', '2026-12-17']);
    expect(rangoPeriodo('30d', '2026-03-01')).toEqual(['2026-01-31', '2026-03-01']);
    expect(rangoPeriodo('mes', '2026-12-17')).toEqual(['2026-12-01', '2026-12-17']);
    expect(diasDelRango('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('suma el resumen y rellena días sin ventas', () => {
    const filas = [fila('2026-12-15', 100.1, 50), fila('2026-12-17', 0.2)];
    expect(sumarResumen(filas).venta_neta).toBe(150.3);
    const s = serieDiaria(filas, '2026-12-15', '2026-12-17');
    expect(s.map(x => x.ruta)).toEqual([100.1, 0, 0.2]);
  });

  it('ordena productos por margen y calcula el porcentaje', () => {
    const t = topProductos([
      { producto_id: 'a', cantidad: 2, venta_neta: 100, margen_bruto: 20 },
      { producto_id: 'b', cantidad: 1, venta_neta: 50, margen_bruto: 25 },
      { producto_id: 'a', cantidad: 1, venta_neta: 50, margen_bruto: 10 }
    ]);
    expect(t.map(x => x.producto_id)).toEqual(['a', 'b']);
    expect(t[0]).toMatchObject({ piezas: 3, venta: 150, margen: 30, pct: 20 });
  });

  it('redondea el tope del eje', () => {
    expect(topeEje(0)).toBe(1);
    expect(topeEje(730)).toBe(1000);
    expect(topeEje(1500)).toBe(2000);
    expect(topeEje(4100)).toBe(5000);
  });
});
