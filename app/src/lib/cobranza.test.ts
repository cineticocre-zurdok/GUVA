import { describe, expect, it } from 'vitest';
import { cuentasPorCliente, diasEntre, totalesCartera, tramo } from './cobranza';
import type { SaldoVenta } from './tipos';

const s = (cliente_id: string, saldo: number, fecha_vencimiento: string | null): SaldoVenta => ({
  venta_id: `${cliente_id}-${saldo}-${fecha_vencimiento}`, folio: 'VM-1', cliente_id, canal: 'mayoreo', condicion: 'credito',
  total: saldo, pagado: 0, saldo, fecha_vencimiento, vencida: false, devuelto: 0, reembolsado: 0,
  registrada_en: '2026-12-01T12:00:00Z', vendedor_id: 'v'
});

describe('cuentas por cobrar', () => {
  it('calcula días y tramos de antigüedad', () => {
    expect(diasEntre('2026-12-01', '2026-12-17')).toBe(16);
    expect(tramo(null, '2026-12-17')).toBe('corriente');
    expect(tramo('2026-12-17', '2026-12-17')).toBe('corriente');
    expect(tramo('2026-12-16', '2026-12-17')).toBe('d1_30');
    expect(tramo('2026-11-01', '2026-12-17')).toBe('d31_60');
    expect(tramo('2026-09-01', '2026-12-17')).toBe('d61');
  });

  it('agrupa por cliente, ignora saldos en cero y ordena por vencido', () => {
    const c = cuentasPorCliente([
      s('a', 100, '2026-12-30'), s('b', 50, '2026-12-01'), s('b', 25.5, '2026-12-20'), s('c', 0, '2026-01-01')
    ], '2026-12-17');
    expect(c.map(x => x.cliente_id)).toEqual(['b', 'a']);
    expect(c[0]).toMatchObject({ saldo: 75.5, vencido: 50, maxDiasVencido: 16 });
    const t = totalesCartera(c);
    expect(t).toMatchObject({ saldo: 175.5, vencido: 50 });
    expect(t.tramos.corriente).toBe(125.5);
  });
});
