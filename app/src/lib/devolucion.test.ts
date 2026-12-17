import { describe, expect, it } from 'vitest';
import { importeDevolucion, porDevolver, reembolsoDevolucion } from './devolucion';

describe('devolución de cliente', () => {
  it('suma renglones repetidos y descuenta devoluciones previas', () => {
    const [d] = porDevolver(
      [{ producto_id: 'a', cantidad: 2, importe: 20 }, { producto_id: 'a', cantidad: 3, importe: 30 }],
      [{ producto_id: 'a', cantidad: 2, importe: 20 }]
    );
    expect(d).toMatchObject({ cantidad: 5, importe: 50, quedan: 3, importeRestante: 30 });
  });

  it('las parciales suman exactamente el importe vendido (centavos)', () => {
    const vendido = [{ producto_id: 'a', cantidad: 3, importe: 29.99 }];
    const primero = importeDevolucion(porDevolver(vendido, [])[0], 1);
    expect(primero).toBe(10);
    const resto = importeDevolucion(porDevolver(vendido, [{ producto_id: 'a', cantidad: 1, importe: primero }])[0], 2);
    expect(resto).toBe(19.99);
  });

  it('reembolsa solo lo que excede el saldo pendiente', () => {
    expect(reembolsoDevolucion(9, 27)).toBe(0);
    expect(reembolsoDevolucion(9, 0)).toBe(9);
    expect(reembolsoDevolucion(20, 5.5)).toBe(14.5);
  });
});
