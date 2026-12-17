import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTieneRol } from '../../auth/Sesion';
import { supabase } from '../../lib/supabase';
import { useConsulta } from '../../lib/useConsulta';
import { dinero, fecha } from '../../lib/formato';
import { NOMBRE_CANAL, NOMBRE_METODO, type Configuracion, type Pago, type Venta, type VentaDetalle } from '../../lib/tipos';
import { Aviso, Boton, Cargando, Insignia, Tarjeta } from '../../ui/ui';

const COLUMNAS = 'id,folio,canal,cliente_id,condicion,fecha_vencimiento,subtotal,descuento,total,estado,notas,registrada_en,clientes(nombre)';
type VentaComp = Pick<Venta, 'id' | 'folio' | 'canal' | 'cliente_id' | 'condicion' | 'fecha_vencimiento' | 'subtotal' | 'descuento' | 'total' | 'estado' | 'notas' | 'registrada_en'>
  & { clientes: { nombre: string } | null };
type Renglon = Pick<VentaDetalle, 'renglon' | 'cantidad' | 'precio_unitario' | 'descuento' | 'importe' | 'lista_aplicada'> & { productos: { nombre: string } | null };

const cfgVisible = (v: string | undefined) => v && v !== 'POR CONFIGURAR' ? v : '';

/** Comprobante de una venta ya registrada, armado con los datos del servidor. */
export function ComprobanteVenta() {
  const { id } = useParams();
  const [qs] = useSearchParams();
  const esAdmin = useTieneRol('admin');
  const recibido = qs.get('recibido') ? Number(qs.get('recibido')) : null;
  const q = useConsulta(async () => {
    const [v, d, p, c] = await Promise.all([
      supabase.from('ventas').select(COLUMNAS).eq('id', id!).maybeSingle(),
      supabase.from('venta_detalle').select('renglon,cantidad,precio_unitario,descuento,importe,lista_aplicada,productos(nombre)').eq('venta_id', id!).order('renglon'),
      supabase.from('pagos').select('id,folio,metodo,monto,referencia,registrado_en,estado').eq('venta_id', id!).eq('estado', 'cerrada').order('registrado_en'),
      supabase.from('configuracion').select('*').single()
    ]);
    const error = v.error ?? d.error ?? p.error ?? c.error;
    if (error) return { data: null, error };
    return {
      data: {
        venta: v.data as unknown as VentaComp | null,
        renglones: (d.data ?? []) as unknown as Renglon[],
        pagos: (p.data ?? []) as Pago[],
        config: c.data as Configuracion
      }, error: null
    };
  }, [id]);

  if (q.cargando) return <Cargando />;
  if (q.error) return <Aviso tipo="error">{q.error}</Aviso>;
  const datos = q.datos;
  if (!datos?.venta) return <Aviso tipo="alerta">Venta no encontrada. <Link to="/ventas" className="font-semibold underline">Ir a Ventas</Link></Aviso>;
  const { venta: v, renglones, pagos, config: c } = datos;
  const nombre = c.nombre_comercial || 'GUVA';
  const leyenda = c.leyenda_comprobante || 'Comprobante interno de operación. No es un CFDI ni tiene validez fiscal.';
  const pagado = pagos.reduce((s, p) => s + Number(p.monto), 0);
  const cambio = recibido != null && !Number.isNaN(recibido) ? recibido - Number(v.total) : null;

  function compartir() {
    const texto = [
      nombre, `Folio: ${v.folio}`, fecha(v.registrada_en), `Cliente: ${v.clientes?.nombre ?? ''}`, '',
      ...renglones.map(r => `${r.cantidad} x ${r.productos?.nombre ?? ''} @ ${dinero(r.precio_unitario)}${Number(r.descuento) ? ` (desc. ${dinero(r.descuento)})` : ''} = ${dinero(r.importe)}`),
      '', `TOTAL: ${dinero(v.total)}`,
      v.condicion === 'credito' ? `Venta a crédito · vence ${v.fecha_vencimiento}` : `Pagado: ${dinero(pagado)}`,
      '', leyenda
    ].join('\n');
    if (typeof navigator.share === 'function') navigator.share({ text: texto }).catch(() => { /* cancelado */ });
    else window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      {v.estado === 'cancelada' && <Aviso tipo="alerta">Esta venta está cancelada.</Aviso>}
      <Tarjeta className="comprobante font-mono text-sm">
        <div className="text-center">
          <p className="text-base font-bold">{nombre}</p>
          {cfgVisible(c.razon_social) && <p>{c.razon_social}</p>}
          {cfgVisible(c.rfc) && <p>RFC {c.rfc}</p>}
          {cfgVisible(c.direccion) && <p>{c.direccion}</p>}
          {cfgVisible(c.telefono) && <p>Tel. {c.telefono}</p>}
        </div>
        <div className="my-3 border-y border-dashed border-cacao-400 py-2">
          <p className="flex justify-between"><span>Folio</span><b>{v.folio}</b></p>
          <p className="flex justify-between"><span>Fecha</span><span>{fecha(v.registrada_en)}</span></p>
          <p className="flex justify-between"><span>Cliente</span><span>{v.clientes?.nombre}</span></p>
          <p className="flex justify-between"><span>Canal</span><span>{NOMBRE_CANAL[v.canal]}</span></p>
        </div>
        <ul className="space-y-1">
          {renglones.map(r => (
            <li key={r.renglon}>
              <p>{r.productos?.nombre}{r.lista_aplicada === 'especial' && ' *'}</p>
              <p className="flex justify-between"><span>{r.cantidad} x {dinero(r.precio_unitario)}{Number(r.descuento) > 0 && ` − ${dinero(r.descuento)}`}</span><span>{dinero(r.importe)}</span></p>
            </li>
          ))}
        </ul>
        <div className="mt-3 border-t border-dashed border-cacao-400 pt-2">
          <p className="flex justify-between text-base font-bold"><span>TOTAL</span><span>{dinero(v.total)}</span></p>
          {v.condicion === 'credito'
            ? <p>Venta a crédito · vence {v.fecha_vencimiento}</p>
            : pagos.map(p => (
                <p key={p.id} className="flex justify-between"><span>{NOMBRE_METODO[p.metodo]}{p.referencia ? ` · ${p.referencia}` : ''}</span><span>{dinero(recibido ?? p.monto)}</span></p>
              ))}
          {cambio != null && cambio > 0 && <p className="flex justify-between"><span>Cambio</span><span>{dinero(cambio)}</span></p>}
          {renglones.some(r => r.lista_aplicada === 'especial') && <p className="text-xs">* Precio especial autorizado</p>}
          {v.notas && <p className="text-xs">Nota: {v.notas}</p>}
        </div>
        <p className="mt-3 text-center text-xs">{leyenda}</p>
        <p className="mt-2 text-center"><Insignia tono={v.estado === 'cancelada' ? 'alerta' : 'ok'}>{v.estado === 'cancelada' ? 'Cancelada' : 'Registrada'}</Insignia></p>
      </Tarjeta>

      <div className="no-imprimir grid grid-cols-2 gap-2">
        <Boton variante="secundario" onClick={() => window.print()}>Imprimir</Boton>
        <Boton variante="secundario" onClick={compartir}>Compartir</Boton>
        {esAdmin && <Link to="/mostrador" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-cacao-800 px-4 text-sm font-semibold text-white">Nueva venta</Link>}
        <Link to="/ventas" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-cacao-200">Ventas</Link>
      </div>
    </div>
  );
}
