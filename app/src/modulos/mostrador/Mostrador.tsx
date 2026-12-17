import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { mensajeError } from '../../lib/errores';
import { useConsulta } from '../../lib/useConsulta';
import { traerTodo } from '../../lib/traerTodo';
import { idDispositivo, nuevoId } from '../../lib/id';
import { dinero, piezas } from '../../lib/formato';
import { leerMonto, precioDe, redondear2, totalesCarrito } from '../../lib/ruta';
import { NOMBRE_LISTA, NOMBRE_METODO, type Cliente, type ExistenciaVista, type MetodoPago, type PrecioVigente, type Producto, type SaldoVenta } from '../../lib/tipos';
import { Aviso, Boton, Campo, Cargando, Encabezado, Entrada, Selector, Tarjeta, Vacio } from '../../ui/ui';
import { BuscadorProducto } from '../../ui/BuscadorProducto';

type Canal = 'mostrador' | 'mayoreo';
interface Linea { producto: Producto; cantidad: string; precio: string; descuento: string }

/** Catálogo, precios, clientes y existencia de la bodega principal (de donde sale la venta). */
function useDatosMostrador() {
  return useConsulta(async () => {
    const [prod, prec, cli, ubic] = await Promise.all([
      traerTodo<Producto>(() => supabase.from('productos').select('*').eq('activo', true).order('nombre').order('id')),
      traerTodo<PrecioVigente>(() => supabase.from('v_precios_vigentes').select('*').neq('lista', 'costo').order('producto_id').order('lista')),
      traerTodo<Cliente>(() => supabase.from('clientes').select('*').eq('activo', true).order('nombre').order('id')),
      supabase.from('ubicaciones').select('id,nombre').eq('tipo', 'bodega').eq('activo', true).order('nombre').limit(1).maybeSingle()
    ]);
    const error = prod.error ?? prec.error ?? cli.error ?? ubic.error;
    if (error) return { data: null, error };
    const bodega = ubic.data as { id: string; nombre: string } | null;
    const ex = bodega
      ? await traerTodo<ExistenciaVista>(() => supabase.from('v_existencias').select('*').eq('ubicacion_id', bodega.id).order('producto_id'))
      : { data: [] as ExistenciaVista[], error: null };
    if (ex.error) return { data: null, error: ex.error };
    return {
      data: {
        productos: prod.data ?? [], precios: prec.data ?? [], clientes: cli.data ?? [],
        bodega, existencias: new Map((ex.data ?? []).map(e => [e.producto_id, e.cantidad]))
      },
      error: null
    };
  }, []);
}

function PuntoDeVenta({ d }: { d: NonNullable<ReturnType<typeof useDatosMostrador>['datos']> }) {
  const navegar = useNavigate();
  const mostrador = d.clientes.find(c => c.tipo === 'mostrador');
  const [clienteId, setClienteId] = useState(mostrador?.id ?? d.clientes[0]?.id ?? '');
  const [canal, setCanal] = useState<Canal>('mostrador');
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [condicion, setCondicion] = useState<'contado' | 'credito'>('contado');
  const [metodo, setMetodo] = useState<MetodoPago>('efectivo');
  const [recibido, setRecibido] = useState('');
  const [referencia, setReferencia] = useState('');
  const [notas, setNotas] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cliente = d.clientes.find(c => c.id === clienteId) ?? null;
  const lista = cliente?.lista_precio ?? 'detalle';
  const saldos = useConsulta(async () => cliente
    ? await supabase.from('v_saldos_ventas').select('*').eq('cliente_id', cliente.id).gt('saldo', 0)
    : { data: [] as SaldoVenta[], error: null }, [cliente?.id]);
  const saldoCliente = redondear2(((saldos.datos ?? []) as SaldoVenta[]).reduce((s, x) => s + Number(x.saldo), 0));

  const conExistencia = useMemo(() => d.productos.filter(p => (d.existencias.get(p.id) ?? 0) > 0), [d]);

  const renglones = lineas.map(l => {
    const deLista = precioDe(d.precios, l.producto.id, lista);
    const especial = l.precio.trim() ? leerMonto(l.precio) : null;
    const precio = especial ?? deLista;
    const cantidad = parseInt(l.cantidad || '0', 10) || 0;
    const descuento = l.descuento.trim() ? leerMonto(l.descuento) : 0;
    return { l, deLista, especial, precio, cantidad, descuento, hay: d.existencias.get(l.producto.id) ?? 0 };
  });
  const totales = totalesCarrito(renglones.map(r => ({
    producto_id: r.l.producto.id, cantidad: r.cantidad,
    precio: r.precio != null && !Number.isNaN(r.precio) ? r.precio : 0,
    descuento: Number.isNaN(r.descuento) ? 0 : r.descuento
  })));
  const recibidoNum = leerMonto(recibido);
  const cambio = metodo === 'efectivo' && !Number.isNaN(recibidoNum) ? redondear2(recibidoNum - totales.total) : null;
  const puedeCredito = !!cliente && cliente.permite_credito && cliente.dias_credito > 0;

  function elegirCliente(id: string) {
    setClienteId(id); setCondicion('contado'); setError('');
    const c = d.clientes.find(x => x.id === id);
    if (c) setCanal(c.lista_precio === 'mayoreo' || c.tipo === 'distribuidor' ? 'mayoreo' : 'mostrador');
  }

  function agregar(p: Producto) {
    setError('');
    setLineas(ls => ls.some(l => l.producto.id === p.id)
      ? ls.map(l => l.producto.id === p.id ? { ...l, cantidad: String((parseInt(l.cantidad || '0', 10) || 0) + 1) } : l)
      : [...ls, { producto: p, cantidad: '1', precio: '', descuento: '' }]);
  }
  const cambiar = (id: string, k: 'cantidad' | 'precio' | 'descuento', v: string) =>
    setLineas(ls => ls.map(l => l.producto.id === id ? { ...l, [k]: k === 'cantidad' ? v.replace(/\D/g, '') : v.replace(/[^\d.]/g, '') } : l));

  async function registrar(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!cliente) return setError('Elige un cliente.');
    if (renglones.length === 0) return setError('Agrega al menos un producto.');
    for (const r of renglones) {
      const n = r.l.producto.nombre;
      if (r.precio == null) return setError(`"${n}" no tiene precio ${NOMBRE_LISTA[lista].toLowerCase()}. Captura un precio especial o regístralo en Catálogo.`);
      if (Number.isNaN(r.precio)) return setError(`Precio inválido en "${n}".`);
      if (r.cantidad <= 0) return setError(`Captura la cantidad de "${n}".`);
      if (r.cantidad > r.hay) return setError(`En bodega solo hay ${piezas(r.hay)} de "${n}".`);
      if (Number.isNaN(r.descuento) || r.descuento > r.cantidad * r.precio) return setError(`Descuento inválido en "${n}".`);
    }
    if (condicion === 'credito') {
      if (!puedeCredito) return setError(`"${cliente.nombre}" no tiene crédito autorizado.`);
      if (saldoCliente + totales.total > Number(cliente.limite_credito)) {
        return setError(`Se excede el límite de crédito: saldo ${dinero(saldoCliente)} + venta ${dinero(totales.total)} > límite ${dinero(cliente.limite_credito)}.`);
      }
    } else if (metodo === 'efectivo' && recibido && (Number.isNaN(recibidoNum) || recibidoNum < totales.total)) {
      return setError('El efectivo recibido es menor al total.');
    }

    const id = nuevoId();
    const p = {
      id, canal, cliente_id: cliente.id, condicion, registrada_en: new Date().toISOString(),
      dispositivo_id: idDispositivo(), notas: notas.trim() || null,
      renglones: renglones.map(r => ({
        producto_id: r.l.producto.id, cantidad: r.cantidad,
        ...(r.especial != null && r.especial !== r.deLista ? { precio_especial: r.especial } : {}),
        ...(r.descuento > 0 ? { descuento: r.descuento } : {})
      })),
      // De contado: el servidor liquida por el total que él calcula (precios vigentes)
      ...(condicion === 'contado' ? { liquidar: { id: nuevoId(), metodo, referencia: referencia.trim() || null } } : {})
    };
    setEnviando(true);
    const { error } = await supabase.rpc('registrar_venta_offline', { p });
    setEnviando(false);
    if (error) return setError(mensajeError(error));
    const params = new URLSearchParams();
    if (condicion === 'contado' && metodo === 'efectivo' && !Number.isNaN(recibidoNum)) params.set('recibido', String(recibidoNum));
    navegar(`/ventas/${id}/comprobante${params.size ? `?${params}` : ''}`);
  }

  return (
    <form onSubmit={registrar} className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <Tarjeta className="space-y-3">
        <div className="grid gap-3 md:grid-cols-[1fr_auto]">
          <Campo etiqueta="Cliente" ayuda={cliente ? `Lista ${NOMBRE_LISTA[lista]}${saldoCliente > 0 ? ` · saldo pendiente ${dinero(saldoCliente)}` : ''}` : undefined}>
            <Selector value={clienteId} onChange={e => elegirCliente(e.target.value)}>
              {d.clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </Selector>
          </Campo>
          <div>
            <span className="mb-1 block text-sm font-medium text-cacao-800">Canal</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Canal">
              {(['mostrador', 'mayoreo'] as const).map(c => (
                <Boton key={c} type="button" variante={canal === c ? 'primario' : 'secundario'} aria-pressed={canal === c}
                       onClick={() => setCanal(c)}>{c === 'mostrador' ? 'Mostrador' : 'Mayoreo'}</Boton>
              ))}
            </div>
          </div>
        </div>
        <BuscadorProducto productos={conExistencia} alElegir={agregar} autoFocus
          detalle={p => <>{dinero(precioDe(d.precios, p.id, lista))} · {piezas(d.existencias.get(p.id) ?? 0)} pzas</>} />
        {renglones.length === 0 ? <Vacio>Busca o escanea los productos. Sale de {d.bodega?.nombre ?? 'la bodega principal'}.</Vacio> : (
          <ul className="divide-y divide-cacao-100">
            {renglones.map(r => (
              <li key={r.l.producto.id} className="grid grid-cols-2 items-end gap-2 py-3 md:grid-cols-[1fr_90px_110px_100px_110px_auto]">
                <div className="col-span-2 md:col-span-1">
                  <p className="font-semibold">{r.l.producto.nombre}</p>
                  <p className="text-xs text-cacao-600">Lista {dinero(r.deLista)} · bodega {piezas(r.hay)} · {r.l.producto.piezas_por_empaque} pzas/empaque</p>
                </div>
                <Campo etiqueta="Piezas"><Entrada inputMode="numeric" value={r.l.cantidad} onChange={e => cambiar(r.l.producto.id, 'cantidad', e.target.value)} /></Campo>
                <Campo etiqueta="Precio especial"><Entrada inputMode="decimal" placeholder={r.deLista == null ? 'Sin precio' : String(r.deLista)} value={r.l.precio} onChange={e => cambiar(r.l.producto.id, 'precio', e.target.value)} /></Campo>
                <Campo etiqueta="Descuento $"><Entrada inputMode="decimal" value={r.l.descuento} onChange={e => cambiar(r.l.producto.id, 'descuento', e.target.value)} /></Campo>
                <p className="num pb-2 text-right font-bold">{dinero(r.precio == null || Number.isNaN(r.precio) ? null : r.cantidad * r.precio - (Number.isNaN(r.descuento) ? 0 : r.descuento))}</p>
                <button type="button" onClick={() => setLineas(ls => ls.filter(x => x !== r.l))}
                        className="mb-1 justify-self-end rounded-lg px-2 py-2 text-sm text-red-700 hover:bg-red-50" aria-label={`Quitar ${r.l.producto.nombre}`}>Quitar</button>
                {r.cantidad > r.hay && <p className="col-span-full text-xs text-red-700">En bodega solo hay {piezas(r.hay)}.</p>}
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>

      <Tarjeta className="space-y-3 self-start">
        <div className="flex items-end justify-between">
          <span className="text-sm text-cacao-600">Total{totales.descuento > 0 && ` (desc. ${dinero(totales.descuento)})`}</span>
          <span className="num text-3xl font-bold">{dinero(totales.total)}</span>
        </div>
        {puedeCredito && (
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Condición de pago">
            {(['contado', 'credito'] as const).map(c => (
              <Boton key={c} type="button" variante={condicion === c ? 'primario' : 'secundario'} aria-pressed={condicion === c}
                     onClick={() => setCondicion(c)}>{c === 'contado' ? 'Contado' : 'Crédito'}</Boton>
            ))}
          </div>
        )}
        {condicion === 'credito' && cliente ? (
          <Aviso>Crédito a {cliente.dias_credito} días. Límite {dinero(cliente.limite_credito)} · saldo {dinero(saldoCliente)} · disponible {dinero(Math.max(0, Number(cliente.limite_credito) - saldoCliente))}.</Aviso>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pago">
              {(['efectivo', 'transferencia', 'otro'] as const).map(m => (
                <Boton key={m} type="button" variante={metodo === m ? 'primario' : 'secundario'} aria-pressed={metodo === m}
                       onClick={() => setMetodo(m)}>{NOMBRE_METODO[m]}</Boton>
              ))}
            </div>
            {metodo === 'efectivo' ? (
              <Campo etiqueta="Recibí (opcional, para calcular el cambio)">
                <Entrada inputMode="decimal" value={recibido} onChange={e => setRecibido(e.target.value)} />
              </Campo>
            ) : (
              <Campo etiqueta="Referencia (opcional)">
                <Entrada value={referencia} onChange={e => setReferencia(e.target.value)} />
              </Campo>
            )}
            {cambio != null && cambio >= 0 && <p className="text-right text-lg">Cambio: <b className="num">{dinero(cambio)}</b></p>}
          </>
        )}
        <Campo etiqueta="Notas (opcional)"><Entrada value={notas} onChange={e => setNotas(e.target.value)} /></Campo>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Boton type="submit" grande className="w-full" cargando={enviando} disabled={renglones.length === 0}>
          {condicion === 'credito' ? 'Registrar venta a crédito' : 'Cobrar y registrar'}
        </Boton>
        <p className="text-xs text-cacao-600">Requiere internet. El servidor confirma precios y existencia; el precio especial queda registrado como tal.</p>
      </Tarjeta>
    </form>
  );
}

export function Mostrador() {
  const datos = useDatosMostrador();
  return (
    <>
      <Encabezado titulo="Venta de mostrador y mayoreo" detalle="Desde la PC matriz · sale de la bodega principal" />
      {datos.error && <Aviso tipo="error">{datos.error}</Aviso>}
      {datos.cargando ? <Cargando /> : datos.datos && (
        datos.datos.bodega
          ? <PuntoDeVenta d={datos.datos} />
          : <Aviso tipo="alerta">No hay una bodega activa registrada.</Aviso>
      )}
    </>
  );
}
