import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { mensajeError } from '../../lib/errores';
import { useConsulta } from '../../lib/useConsulta';
import { traerTodo } from '../../lib/traerTodo';
import { nuevoId } from '../../lib/id';
import { dinero, fecha, hoyMexico } from '../../lib/formato';
import { leerMonto } from '../../lib/ruta';
import { cuentasPorCliente, diasEntre, NOMBRE_TRAMO, totalesCartera, tramo, type CuentaCliente, type Tramo } from '../../lib/cobranza';
import { NOMBRE_CANAL, NOMBRE_METODO, type Cliente, type MetodoPago, type SaldoVenta } from '../../lib/tipos';
import { Aviso, Boton, Campo, Cargando, Encabezado, Entrada, Insignia, Panel, Tabla, Tarjeta, Vacio } from '../../ui/ui';

function Abono({ venta, alTerminar }: { venta: SaldoVenta; alTerminar: (msg: string) => void }) {
  const [monto, setMonto] = useState(String(venta.saldo));
  const [metodo, setMetodo] = useState<MetodoPago>('efectivo');
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [id, setId] = useState(nuevoId);   // mismo id al reintentar por red: no se duplica

  async function registrar() {
    setError('');
    const m = leerMonto(monto);
    if (Number.isNaN(m) || m <= 0) return setError('Monto inválido.');
    if (m > Number(venta.saldo)) return setError(`El saldo de la venta es ${dinero(venta.saldo)}.`);
    setEnviando(true);
    const { data, error } = await supabase.rpc('registrar_pago', {
      p: { id, venta_id: venta.venta_id, metodo, monto: m, referencia: referencia.trim() || null }
    });
    setEnviando(false);
    if (error) {
      if (!/conexión|internet/i.test(mensajeError(error))) setId(nuevoId());
      return setError(mensajeError(error));
    }
    alTerminar(`Abono ${(data as { folio: string }).folio} por ${dinero(m)} registrado en ${venta.folio}.`);
  }

  return (
    <div className="space-y-3 rounded-xl bg-cacao-50 p-3">
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Monto"><Entrada inputMode="decimal" value={monto} onChange={e => { setMonto(e.target.value); setError(''); }} /></Campo>
        <Campo etiqueta="Referencia (opcional)"><Entrada value={referencia} onChange={e => setReferencia(e.target.value)} /></Campo>
      </div>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pago">
        {(['efectivo', 'transferencia', 'otro'] as const).map(x => (
          <Boton key={x} type="button" variante={metodo === x ? 'primario' : 'secundario'} aria-pressed={metodo === x}
                 onClick={() => setMetodo(x)}>{NOMBRE_METODO[x]}</Boton>
        ))}
      </div>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <Boton cargando={enviando} onClick={registrar}>Registrar abono</Boton>
    </div>
  );
}

function DetalleCuenta({ cuenta, cliente, hoy, alCambiar }: { cuenta: CuentaCliente; cliente?: Cliente; hoy: string; alCambiar: () => void }) {
  const [abriendo, setAbriendo] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');
  return (
    <div className="space-y-3 text-sm">
      {cliente && (
        <dl className="grid grid-cols-2 gap-y-1">
          <dt className="text-cacao-600">Teléfono</dt><dd>{cliente.telefono || '—'}</dd>
          <dt className="text-cacao-600">Límite de crédito</dt><dd className="num">{dinero(cliente.limite_credito)} · {cliente.dias_credito} días</dd>
          <dt className="text-cacao-600">Saldo</dt><dd className="num font-bold">{dinero(cuenta.saldo)}</dd>
          <dt className="text-cacao-600">Vencido</dt><dd className="num font-bold text-red-700">{dinero(cuenta.vencido)}</dd>
        </dl>
      )}
      {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
      <ul className="divide-y divide-cacao-100">
        {cuenta.ventas.map(v => {
          const t = tramo(v.fecha_vencimiento, hoy);
          return (
            <li key={v.venta_id} className="space-y-2 py-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{v.folio} <span className="font-normal text-cacao-600">· {NOMBRE_CANAL[v.canal as keyof typeof NOMBRE_CANAL] ?? v.canal}</span></p>
                  <p className="text-xs text-cacao-600">
                    {fecha(v.registrada_en)} · total {dinero(v.total)}{Number(v.devuelto) > 0 && ` · devuelto ${dinero(v.devuelto)}`} · pagado {dinero(v.pagado)}
                  </p>
                  <p className="text-xs">
                    {v.fecha_vencimiento ? <>Vence {v.fecha_vencimiento} </> : null}
                    {t !== 'corriente'
                      ? <Insignia tono="alerta">{diasEntre(v.fecha_vencimiento!, hoy)} días vencida</Insignia>
                      : <Insignia tono="ok">Al corriente</Insignia>}
                  </p>
                </div>
                <div className="text-right">
                  <p className="num text-base font-bold">{dinero(v.saldo)}</p>
                  <Link to={`/ventas/${v.venta_id}/comprobante`} className="text-xs underline">Comprobante</Link>
                </div>
              </div>
              {abriendo === v.venta_id
                ? <Abono venta={v} alTerminar={msg => { setAbriendo(null); setAviso(msg); alCambiar(); }} />
                : <Boton variante="secundario" onClick={() => { setAbriendo(v.venta_id); setAviso(''); }}>Abonar</Boton>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Cobranza() {
  const hoy = hoyMexico();
  const datos = useConsulta(async () => {
    const [s, c] = await Promise.all([
      traerTodo<SaldoVenta>(() => supabase.from('v_saldos_ventas').select('*').gt('saldo', 0).order('venta_id')),
      traerTodo<Cliente>(() => supabase.from('clientes').select('*').order('nombre').order('id'))
    ]);
    if (s.error || c.error) return { data: null, error: s.error ?? c.error };
    return { data: { saldos: s.data ?? [], clientes: c.data ?? [] }, error: null };
  }, []);
  const [texto, setTexto] = useState('');
  const [soloVencidos, setSoloVencidos] = useState(false);
  const [sel, setSel] = useState<string | null>(null);

  const clientes = useMemo(() => new Map((datos.datos?.clientes ?? []).map(c => [c.id, c])), [datos.datos]);
  const cuentas = useMemo(() => cuentasPorCliente(datos.datos?.saldos ?? [], hoy), [datos.datos, hoy]);
  const totales = totalesCartera(cuentas);
  const filtradas = cuentas.filter(c => (!soloVencidos || c.vencido > 0)
    && (!texto || (clientes.get(c.cliente_id)?.nombre ?? '').toLowerCase().includes(texto.toLowerCase())));
  const cuentaSel = cuentas.find(c => c.cliente_id === sel) ?? null;

  return (
    <>
      <Encabezado titulo="Cuentas por cobrar" detalle={`${cuentas.length} clientes con saldo · al ${hoy}`} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tarjeta>
          <p className="text-xs font-semibold uppercase tracking-wide text-cacao-600">Saldo total</p>
          <p className="num mt-1 text-2xl font-bold">{dinero(totales.saldo)}</p>
        </Tarjeta>
        {(Object.keys(NOMBRE_TRAMO) as Tramo[]).map(t => (
          <Tarjeta key={t}>
            <p className="text-xs font-semibold uppercase tracking-wide text-cacao-600">{NOMBRE_TRAMO[t]}</p>
            <p className={`num mt-1 text-2xl font-bold ${t !== 'corriente' && totales.tramos[t] > 0 ? 'text-red-700' : ''}`}>{dinero(totales.tramos[t])}</p>
          </Tarjeta>
        ))}
      </div>
      <Tarjeta>
        <div className="mb-3 grid gap-2 md:grid-cols-[1fr_auto]">
          <Entrada placeholder="Buscar cliente" value={texto} onChange={e => setTexto(e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={soloVencidos} onChange={e => setSoloVencidos(e.target.checked)} /> Solo con vencido
          </label>
        </div>
        {datos.error && <Aviso tipo="error">{datos.error}</Aviso>}
        {datos.cargando ? <Cargando /> : filtradas.length === 0 ? <Vacio>Sin saldos pendientes.</Vacio> : (
          <Tabla filas={filtradas} llave={c => c.cliente_id} alTocar={c => setSel(c.cliente_id)} columnas={[
            { titulo: 'Cliente', celda: c => clientes.get(c.cliente_id)?.nombre ?? '—' },
            { titulo: 'Ventas', derecha: true, celda: c => c.ventas.length, ocultarMovil: true },
            { titulo: 'Más antiguo', celda: c => c.maxDiasVencido > 0 ? <Insignia tono="alerta">{c.maxDiasVencido} días vencido</Insignia> : <Insignia tono="ok">Al corriente</Insignia> },
            { titulo: 'Vencido', derecha: true, celda: c => <span className={c.vencido > 0 ? 'text-red-700' : ''}>{dinero(c.vencido)}</span> },
            { titulo: 'Saldo', derecha: true, celda: c => <b>{dinero(c.saldo)}</b> }
          ]} />
        )}
      </Tarjeta>
      <Panel titulo={cuentaSel ? clientes.get(cuentaSel.cliente_id)?.nombre ?? 'Cliente' : ''} abierto={!!cuentaSel} alCerrar={() => setSel(null)}>
        {cuentaSel && <DetalleCuenta cuenta={cuentaSel} cliente={clientes.get(cuentaSel.cliente_id)} hoy={hoy} alCambiar={datos.recargar} />}
      </Panel>
    </>
  );
}
