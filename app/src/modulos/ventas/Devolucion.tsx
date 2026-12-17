import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { mensajeError } from '../../lib/errores';
import { nuevoId } from '../../lib/id';
import { dinero, piezas } from '../../lib/formato';
import { redondear2 } from '../../lib/ruta';
import { importeDevolucion, porDevolver, reembolsoDevolucion, type DevueltoProducto, type VendidoProducto } from '../../lib/devolucion';
import { NOMBRE_METODO, type MetodoPago } from '../../lib/tipos';
import { Aviso, Boton, Campo, Entrada } from '../../ui/ui';

/**
 * Devolución de cliente (solo administrador): la mercancía regresa a la bodega
 * principal y el importe baja el saldo; si ya estaba pagada, se reembolsa.
 */
export function FormDevolucion({ ventaId, folio, vendido, devuelto, nombres, saldo, alTerminar }: {
  ventaId: string;
  folio: string | null;
  vendido: VendidoProducto[];
  devuelto: DevueltoProducto[];
  nombres: Map<string, string>;
  saldo: number;
  alTerminar: (folio: string) => void;
}) {
  const disponibles = porDevolver(vendido, devuelto).filter(d => d.quedan > 0);
  const [cant, setCant] = useState<Record<string, string>>({});
  const [motivo, setMotivo] = useState('');
  const [metodo, setMetodo] = useState<MetodoPago>('efectivo');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  // Un id por intento: si la red falla y se reintenta, el servidor no duplica
  const [id, setId] = useState(nuevoId);

  if (disponibles.length === 0) return <p className="text-cacao-600">Todo lo vendido ya fue devuelto.</p>;

  const filas = disponibles.map(d => {
    const n = parseInt(cant[d.producto_id] || '0', 10) || 0;
    return { d, n, importe: n > 0 && n <= d.quedan ? importeDevolucion(d, n) : 0 };
  });
  const importe = redondear2(filas.reduce((s, f) => s + f.importe, 0));
  const reembolso = reembolsoDevolucion(importe, saldo);

  async function registrar() {
    setError('');
    const renglones = filas.filter(f => f.n > 0).map(f => ({ producto_id: f.d.producto_id, cantidad: f.n }));
    if (renglones.length === 0) return setError('Captura cuántas piezas devuelve el cliente.');
    const excedido = filas.find(f => f.n > f.d.quedan);
    if (excedido) return setError(`Solo quedan ${excedido.d.quedan} de "${nombres.get(excedido.d.producto_id)}".`);
    if (!motivo.trim()) return setError('El motivo es obligatorio.');
    const texto = reembolso > 0
      ? `¿Registrar la devolución por ${dinero(importe)}? Debes reembolsar ${dinero(reembolso)} al cliente (${NOMBRE_METODO[metodo]}).`
      : `¿Registrar la devolución por ${dinero(importe)}? Se descuenta del saldo de la venta.`;
    if (!confirm(texto)) return;
    setEnviando(true);
    const { data, error } = await supabase.rpc('registrar_devolucion_cliente', {
      p: { id, venta_id: ventaId, motivo: motivo.trim(), metodo_reembolso: metodo, renglones }
    });
    setEnviando(false);
    if (error) {
      // Rechazo del servidor: el siguiente intento es una devolución distinta
      if (!/conexión|internet/i.test(mensajeError(error))) setId(nuevoId());
      return setError(mensajeError(error));
    }
    alTerminar((data as { folio: string }).folio);
  }

  return (
    <div className="space-y-3">
      <p className="text-cacao-600">Venta {folio}. La mercancía regresa a la bodega principal. Si está dañada, regístrala después como merma.</p>
      <ul className="divide-y divide-cacao-100">
        {filas.map(f => (
          <li key={f.d.producto_id} className="flex items-center justify-between gap-3 py-2">
            <div>
              <p className="font-semibold">{nombres.get(f.d.producto_id) ?? 'Producto'}</p>
              <p className="text-xs text-cacao-600">Vendidas {piezas(f.d.cantidad)} · quedan {piezas(f.d.quedan)} por devolver</p>
            </div>
            <div className="flex items-center gap-2">
              <Entrada className="w-20 text-center" inputMode="numeric" aria-label={`Piezas devueltas de ${nombres.get(f.d.producto_id)}`}
                       value={cant[f.d.producto_id] ?? ''}
                       onChange={e => { setCant(c => ({ ...c, [f.d.producto_id]: e.target.value.replace(/\D/g, '') })); setError(''); }} />
              <span className="num w-24 text-right">{dinero(f.importe)}</span>
            </div>
          </li>
        ))}
      </ul>
      <Campo etiqueta="Motivo"><Entrada value={motivo} placeholder="Ej. producto caducado" onChange={e => { setMotivo(e.target.value); setError(''); }} /></Campo>
      <div className="rounded-xl bg-cacao-50 p-3">
        <p className="flex justify-between"><span>Importe devuelto</span><b className="num">{dinero(importe)}</b></p>
        <p className="flex justify-between"><span>Saldo pendiente de la venta</span><span className="num">{dinero(saldo)}</span></p>
        <p className="flex justify-between"><span>Reembolso al cliente</span><b className="num">{dinero(reembolso)}</b></p>
      </div>
      {reembolso > 0 && (
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de reembolso">
          {(['efectivo', 'transferencia', 'otro'] as const).map(m => (
            <Boton key={m} type="button" variante={metodo === m ? 'primario' : 'secundario'} aria-pressed={metodo === m}
                   onClick={() => setMetodo(m)}>{NOMBRE_METODO[m]}</Boton>
          ))}
        </div>
      )}
      {error && <Aviso tipo="error">{error}</Aviso>}
      <Boton cargando={enviando} onClick={registrar} disabled={importe <= 0}>Registrar devolución</Boton>
    </div>
  );
}
