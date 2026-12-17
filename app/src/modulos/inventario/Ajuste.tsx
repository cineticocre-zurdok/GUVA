import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTieneRol } from '../../auth/Sesion';
import { supabase } from '../../lib/supabase';
import { mensajeError } from '../../lib/errores';
import { useConsulta } from '../../lib/useConsulta';
import { traerTodo } from '../../lib/traerTodo';
import { piezas } from '../../lib/formato';
import type { ExistenciaVista, Producto, Ubicacion } from '../../lib/tipos';
import { Aviso, Boton, Campo, Encabezado, Entrada, Selector, Tarjeta, Vacio } from '../../ui/ui';
import { BuscadorProducto } from '../../ui/BuscadorProducto';

type TipoAjuste = 'merma' | 'devolucion_bodega' | 'ajuste_salida' | 'ajuste_entrada';

const TIPOS: { tipo: TipoAjuste; texto: string; ayuda: string; soloAdmin?: boolean }[] = [
  { tipo: 'merma', texto: 'Merma', ayuda: 'Producto dañado, caducado o perdido: sale del inventario.' },
  { tipo: 'devolucion_bodega', texto: 'Devolución a bodega', ayuda: 'El vendedor regresa mercancía de su inventario de ruta a la bodega principal.' },
  { tipo: 'ajuste_salida', texto: 'Ajuste (−)', ayuda: 'Corrige un conteo: hay menos piezas de las registradas.', soloAdmin: true },
  { tipo: 'ajuste_entrada', texto: 'Ajuste (+)', ayuda: 'Corrige un conteo: hay más piezas de las registradas.', soloAdmin: true }
];

interface Renglon { producto: Producto; cantidad: string }

export function Ajuste() {
  const esAdmin = useTieneRol('admin');
  const base = useConsulta(async () => {
    const [p, u] = await Promise.all([
      traerTodo<Producto>(() => supabase.from('productos').select('*').order('nombre').order('id')),
      supabase.from('ubicaciones').select('*').eq('activo', true).order('tipo').order('nombre')
    ]);
    if (p.error || u.error) return { data: null, error: p.error ?? u.error };
    return { data: { productos: p.data ?? [], ubicaciones: (u.data ?? []) as Ubicacion[] }, error: null };
  }, []);
  const [tipo, setTipo] = useState<TipoAjuste>('merma');
  const [ubicId, setUbicId] = useState('');
  const [renglones, setRenglones] = useState<Renglon[]>([]);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [folio, setFolio] = useState('');
  const [enviando, setEnviando] = useState(false);

  const ubicaciones = (base.datos?.ubicaciones ?? []).filter(u => tipo === 'devolucion_bodega' ? u.tipo === 'vendedor' : true);
  const ubic = ubicaciones.find(u => u.id === ubicId) ?? ubicaciones[0] ?? null;
  const ex = useConsulta(async () => ubic
    ? await traerTodo<ExistenciaVista>(() => supabase.from('v_existencias').select('*').eq('ubicacion_id', ubic.id).order('producto_id'))
    : { data: [] as ExistenciaVista[], error: null }, [ubic?.id, folio]);
  const existencia = useMemo(() => new Map(((ex.datos ?? []) as ExistenciaVista[]).map(e => [e.producto_id, e.cantidad])), [ex.datos]);
  const sale = tipo !== 'ajuste_entrada';
  const elegibles = (base.datos?.productos ?? []).filter(p => sale ? (existencia.get(p.id) ?? 0) > 0 : p.activo);
  const info = TIPOS.find(t => t.tipo === tipo)!;

  function cambiarTipo(t: TipoAjuste) { setTipo(t); setRenglones([]); setUbicId(''); setError(''); setFolio(''); }

  function agregar(p: Producto) {
    setFolio(''); setError('');
    setRenglones(rs => rs.some(r => r.producto.id === p.id) ? rs : [...rs, { producto: p, cantidad: '1' }]);
  }

  async function registrar(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!ubic) return setError('Elige la ubicación.');
    const lineas = renglones.map(r => ({ producto_id: r.producto.id, cantidad: parseInt(r.cantidad || '0', 10) || 0 }));
    if (lineas.length === 0) return setError('Agrega al menos un producto.');
    const mal = renglones.find((r, i) => lineas[i].cantidad <= 0 || (sale && lineas[i].cantidad > (existencia.get(r.producto.id) ?? 0)));
    if (mal) return setError(`Cantidad inválida en "${mal.producto.nombre}" (hay ${piezas(existencia.get(mal.producto.id) ?? 0)}).`);
    if (!motivo.trim()) return setError('El motivo es obligatorio.');
    setEnviando(true);
    const { data, error } = await supabase.rpc('registrar_ajuste', {
      p_tipo: tipo, p_ubicacion: ubic.id, p_motivo: motivo.trim(), p_renglones: lineas
    });
    setEnviando(false);
    if (error) return setError(mensajeError(error));
    setFolio(data as string);
    setRenglones([]); setMotivo('');
  }

  return (
    <>
      <Encabezado titulo="Mermas y ajustes" detalle="Todo queda registrado con folio, motivo y usuario"
        acciones={<Link to="/inventario/movimientos" className="text-sm font-semibold text-cacao-600 underline">Ver movimientos</Link>} />
      {folio && <div className="mb-4"><Aviso tipo="exito">Registrado con folio <b>{folio}</b>. El inventario ya está actualizado.</Aviso></div>}
      {base.error && <Aviso tipo="error">{base.error}</Aviso>}

      <form onSubmit={registrar} className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Tarjeta className="space-y-3">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4" role="radiogroup" aria-label="Tipo de movimiento">
            {TIPOS.filter(t => esAdmin || !t.soloAdmin).map(t => (
              <Boton key={t.tipo} type="button" variante={tipo === t.tipo ? 'primario' : 'secundario'} aria-pressed={tipo === t.tipo}
                     onClick={() => cambiarTipo(t.tipo)}>{t.texto}</Boton>
            ))}
          </div>
          <p className="text-sm text-cacao-600">{info.ayuda}</p>
          <Campo etiqueta={tipo === 'devolucion_bodega' ? 'Inventario del vendedor' : 'Ubicación'}>
            <Selector value={ubic?.id ?? ''} onChange={e => { setUbicId(e.target.value); setRenglones([]); }}>
              {ubicaciones.map(u => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </Selector>
          </Campo>
          <BuscadorProducto productos={elegibles} alElegir={agregar}
            detalle={p => sale ? <>{piezas(existencia.get(p.id) ?? 0)} pzas</> : p.codigo_interno} />
          {renglones.length === 0 ? <Vacio>Busca y agrega los productos.</Vacio> : (
            <ul className="divide-y divide-cacao-100">
              {renglones.map(r => (
                <li key={r.producto.id} className="flex items-center justify-between gap-3 py-2">
                  <div>
                    <p className="font-semibold">{r.producto.nombre}</p>
                    <p className="text-xs text-cacao-600">Existencia en {ubic?.nombre}: {piezas(existencia.get(r.producto.id) ?? 0)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Entrada className="w-24 text-center" inputMode="numeric" aria-label={`Piezas de ${r.producto.nombre}`} value={r.cantidad}
                             onChange={e => setRenglones(rs => rs.map(x => x === r ? { ...x, cantidad: e.target.value.replace(/\D/g, '') } : x))} />
                    <button type="button" onClick={() => setRenglones(rs => rs.filter(x => x !== r))}
                            className="rounded-lg px-2 py-1 text-sm text-red-700 hover:bg-red-50" aria-label={`Quitar ${r.producto.nombre}`}>Quitar</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
        <Tarjeta className="space-y-3 self-start">
          <Campo etiqueta="Motivo"><Entrada value={motivo} placeholder="Ej. empaque roto en bodega" onChange={e => { setMotivo(e.target.value); setError(''); }} /></Campo>
          {error && <Aviso tipo="error">{error}</Aviso>}
          <Boton type="submit" grande className="w-full" cargando={enviando}>Registrar {info.texto.toLowerCase()}</Boton>
          <p className="text-xs text-cacao-600">No se borra nada: un error se corrige con otro ajuste. El costo se toma de la lista de costos vigente.</p>
        </Tarjeta>
      </form>
    </>
  );
}
