import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSesion } from '../../auth/Sesion';
import { supabase } from '../../lib/supabase';
import { useConsulta } from '../../lib/useConsulta';
import { dinero, hoyMexico, piezas } from '../../lib/formato';
import { traerTodo } from '../../lib/traerTodo';
import { cuentasPorCliente, totalesCartera } from '../../lib/cobranza';
import { NOMBRE_PERIODO, rangoPeriodo, serieDiaria, sumarResumen, topProductos, type FilaRentabilidad, type Periodo } from '../../lib/tablero';
import type { Configuracion, ExistenciaVista, ResumenDiario, SaldoVenta } from '../../lib/tipos';
import { Aviso, Cargando, Encabezado, Tarjeta } from '../../ui/ui';
import { GraficaVentas } from './GraficaVentas';

function Indicador({ titulo, valor, nota, alerta }: { titulo: string; valor: string; nota?: string; alerta?: boolean }) {
  return (
    <Tarjeta className="h-full">
      <p className="text-xs font-semibold uppercase tracking-wide text-cacao-600">{titulo}</p>
      <p className={`num mt-1 text-2xl font-bold ${alerta ? 'text-red-700' : ''}`}>{valor}</p>
      {nota && <p className="mt-1 text-xs text-cacao-600">{nota}</p>}
    </Tarjeta>
  );
}

function BajoMinimo() {
  const { datos } = useConsulta(() => supabase.from('v_existencias').select('*').eq('bajo_minimo', true).order('producto'), []);
  const lista = (datos ?? []) as ExistenciaVista[];
  return (
    <Tarjeta>
      <h2 className="mb-2 font-bold">Bajo stock mínimo en bodega</h2>
      {lista.length === 0 ? <p className="text-sm text-cacao-600">Ningún producto por debajo de su mínimo.</p> : (
        <ul className="divide-y divide-cacao-100 text-sm">
          {lista.slice(0, 8).map(e => (
            <li key={e.producto_id} className="flex justify-between py-2">
              <span>{e.producto}</span>
              <span className="num font-semibold text-red-700">{piezas(e.cantidad)} / mín. {piezas(e.stock_minimo)}</span>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}

function InicioAdmin() {
  const hoy = hoyMexico();
  const [periodo, setPeriodo] = useState<Periodo>('hoy');
  const [desde, hasta] = rangoPeriodo(periodo, hoy);
  const resumen = useConsulta(() => traerTodo<ResumenDiario>(() => supabase.from('v_resumen_diario').select('*')
    .gte('dia', desde).lte('dia', hasta).order('dia')), [desde, hasta]);
  const rentab = useConsulta(() => traerTodo<FilaRentabilidad & { venta_id: string; dia: string }>(() => supabase.from('v_rentabilidad')
    .select('venta_id,dia,producto_id,cantidad,venta_neta,margen_bruto').gte('dia', desde).lte('dia', hasta).order('venta_id').order('producto_id')), [desde, hasta]);
  const extra = useConsulta(async () => {
    const [cfg, prod, sal, inv] = await Promise.all([
      supabase.from('configuracion').select('*').single(),
      traerTodo<{ id: string; nombre: string }>(() => supabase.from('productos').select('id,nombre').order('id')),
      traerTodo<SaldoVenta>(() => supabase.from('v_saldos_ventas').select('*').gt('saldo', 0).order('venta_id')),
      traerTodo<{ ubicacion: string; valor: number }>(() => supabase.from('v_inventario_valorizado').select('ubicacion,valor').order('ubicacion_id').order('producto_id'))
    ]);
    const error = cfg.error ?? prod.error ?? sal.error ?? inv.error;
    if (error) return { data: null, error };
    return { data: { config: cfg.data as Configuracion, productos: new Map((prod.data ?? []).map(p => [p.id, p.nombre])),
                     saldos: sal.data ?? [], inventario: inv.data ?? [] }, error: null };
  }, []);

  const t = sumarResumen((resumen.datos ?? []) as ResumenDiario[]);
  const serie = serieDiaria((resumen.datos ?? []) as ResumenDiario[], desde, hasta);
  const top = topProductos((rentab.datos ?? []) as FilaRentabilidad[]);
  const maxMargen = Math.max(1, ...top.map(x => x.margen));
  const c = extra.datos?.config;
  const porConfigurar = c && [c.razon_social, c.rfc, c.direccion, c.telefono].some(v => v === 'POR CONFIGURAR');
  const cartera = totalesCartera(cuentasPorCliente(extra.datos?.saldos ?? [], hoy));
  const inventario = extra.datos?.inventario ?? [];
  const valorInv = inventario.reduce((s, i) => s + Number(i.valor), 0);
  const valorBodega = inventario.filter(i => i.ubicacion === 'Bodega principal').reduce((s, i) => s + Number(i.valor), 0);
  const pctMargen = t.venta_neta > 0 ? Math.round(t.margen_bruto / t.venta_neta * 1000) / 10 : 0;
  const error = resumen.error || rentab.error || extra.error;

  return (
    <>
      <Encabezado titulo="Dashboard" detalle={desde === hasta ? desde : `${desde} a ${hasta}`} acciones={
        <div className="flex flex-wrap gap-1 rounded-xl bg-white p-1 ring-1 ring-cacao-200" role="radiogroup" aria-label="Periodo">
          {(Object.keys(NOMBRE_PERIODO) as Periodo[]).map(p => (
            <button key={p} type="button" aria-pressed={periodo === p} onClick={() => setPeriodo(p)}
                    className={`rounded-lg px-3 py-2 text-sm font-semibold ${periodo === p ? 'bg-cacao-800 text-white' : 'text-cacao-600 hover:bg-cacao-100'}`}>
              {NOMBRE_PERIODO[p]}
            </button>
          ))}
        </div>} />
      {porConfigurar && (
        <div className="mb-4">
          <Aviso tipo="alerta">Faltan datos de GUVA para los comprobantes (razón social, RFC, dirección o teléfono). <Link className="font-semibold underline" to="/configuracion">Completar</Link></Aviso>
        </div>
      )}
      {error && <div className="mb-4"><Aviso tipo="error">{error}</Aviso></div>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador titulo="Venta neta" valor={dinero(t.venta_neta)} nota={`Crédito ${dinero(t.venta_credito)}${t.devoluciones > 0 ? ` · devoluciones −${dinero(t.devoluciones)}` : ''}`} />
        <Indicador titulo="Margen bruto" valor={dinero(t.margen_bruto)} nota={`${pctMargen}% de la venta neta`} />
        <Indicador titulo="Cobrado" valor={dinero(t.cobrado)} nota={t.reembolsos > 0 ? `Reembolsos ${dinero(t.reembolsos)}` : 'Contado y abonos'} />
        <Indicador titulo="Gastos" valor={dinero(t.gastos)} nota={`Resultado est. ${dinero(t.resultado_operativo_estimado)}`} />
        <Indicador titulo="Flujo de efectivo" valor={dinero(t.flujo_efectivo_operativo)} nota="Cobrado − reembolsos − gastos" />
        <Link to="/cobranza" className="block"><Indicador titulo="Por cobrar" valor={dinero(cartera.saldo)} nota={`Vencido ${dinero(cartera.vencido)}`} alerta={cartera.vencido > 0} /></Link>
        <Indicador titulo="Inventario a costo" valor={dinero(valorInv)} nota={`Bodega ${dinero(valorBodega)} · rutas ${dinero(valorInv - valorBodega)}`} />
        <Indicador titulo="Devoluciones" valor={dinero(t.devoluciones)} nota={`Reembolsado ${dinero(t.reembolsos)}`} />
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-[3fr_2fr]">
        <Tarjeta>
          <h2 className="mb-2 font-bold">Venta diaria por canal</h2>
          {resumen.cargando ? <Cargando /> : <GraficaVentas puntos={serie} />}
        </Tarjeta>
        <Tarjeta>
          <h2 className="mb-2 font-bold">Productos con más margen</h2>
          {rentab.cargando ? <Cargando /> : top.length === 0 ? <p className="text-sm text-cacao-600">Sin ventas en el periodo.</p> : (
            <ul className="space-y-2 text-sm">
              {top.map(x => (
                <li key={x.producto_id}>
                  <div className="flex justify-between gap-2">
                    <span className="truncate">{extra.datos?.productos.get(x.producto_id) ?? 'Producto'}</span>
                    <span className="num shrink-0 font-semibold">{dinero(x.margen)} <span className="font-normal text-cacao-600">· {x.pct}%</span></span>
                  </div>
                  <div className="mt-1 h-2 w-full rounded-sm bg-cacao-50" title={`${x.piezas} piezas · venta ${dinero(x.venta)}`}>
                    <div className="h-2 rounded-r" style={{ width: `${Math.max(1, x.margen / maxMargen * 100)}%`, background: '#257de0' }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>
      <BajoMinimo />
      <p className="mt-4 text-xs text-cacao-600">
        Venta y costo descuentan devoluciones del día en que se registran. El margen por producto no descuenta devoluciones.
        Jornadas y cierres en <Link to="/rutas" className="underline">Rutas</Link>.
      </p>
    </>
  );
}

function InicioVendedor() {
  const { perfil } = useSesion();
  const { datos } = useConsulta(() => supabase.from('v_existencias').select('*').eq('tipo_ubicacion', 'vendedor').gt('cantidad', 0), []);
  const lista = (datos ?? []) as ExistenciaVista[];
  const total = lista.reduce((s, e) => s + e.cantidad, 0);
  return (
    <>
      <Encabezado titulo={`Hola, ${perfil?.nombre}`} />
      <div className="grid gap-3 md:grid-cols-2">
        <Indicador titulo="Piezas en tu inventario de ruta" valor={piezas(total)} nota={`${lista.length} productos`} />
        <Tarjeta>
          <p className="font-semibold">Ventas en ruta</p>
          <p className="mt-1 text-sm text-cacao-600">Confirma tu carga, vende, cobra, registra gastos y cierra tu ruta. Funciona sin señal.</p>
          <Link to="/ruta" className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-cacao-800 px-4 text-sm font-semibold text-white">Ir a Mi ruta</Link>
        </Tarjeta>
      </div>
    </>
  );
}

export function Inicio() {
  const { perfil } = useSesion();
  if (perfil?.rol === 'admin') return <InicioAdmin />;
  if (perfil?.rol === 'vendedor') return <InicioVendedor />;
  return (
    <>
      <Encabezado titulo={`Hola, ${perfil?.nombre}`} acciones={<>
        <Link to="/rutas" className="rounded-xl bg-white px-4 py-2.5 font-semibold ring-1 ring-cacao-200">Preparar cargas</Link>
        <Link to="/inventario/entrada" className="rounded-xl bg-cacao-800 px-4 py-2.5 font-semibold text-white">Registrar entrada</Link>
      </>} />
      <BajoMinimo />
    </>
  );
}
