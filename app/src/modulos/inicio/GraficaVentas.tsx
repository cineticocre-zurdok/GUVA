import { useEffect, useRef, useState } from 'react';
import { dinero } from '../../lib/formato';
import { topeEje } from '../../lib/tablero';

export interface PuntoVentas { dia: string; ruta: number; mayoreo: number; mostrador: number }

// Paleta de referencia (slots 1–3, validados para cualquier par): fondo blanco de la tarjeta.
// Naranja y aqua quedan bajo 3:1 contra el fondo: por eso hay leyenda, globo y vista de tabla.
const SERIES = [
  { clave: 'ruta', nombre: 'Ruta', color: '#257de0' },
  { clave: 'mayoreo', nombre: 'Mayoreo', color: '#f47230' },
  { clave: 'mostrador', nombre: 'Mostrador', color: '#00b894' }
] as const;

const compacto = new Intl.NumberFormat('es-MX', { notation: 'compact', maximumFractionDigits: 1 });
const diaCorto = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function useAncho<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [ancho, setAncho] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setAncho(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, ancho };
}

/** Barras apiladas de venta diaria por canal, con globo al pasar el cursor o enfocar. */
export function GraficaVentas({ puntos }: { puntos: PuntoVentas[] }) {
  const { ref, ancho } = useAncho<HTMLDivElement>();
  const [activo, setActivo] = useState<number | null>(null);
  const [tabla, setTabla] = useState(false);

  const alto = 220, izq = 52, der = 8, arriba = 8, abajo = 24;
  const anchoPlot = ancho - izq - der, altoPlot = alto - arriba - abajo;
  const totales = puntos.map(p => p.ruta + p.mayoreo + p.mostrador);
  const tope = topeEje(Math.max(0, ...totales));
  const banda = anchoPlot / Math.max(1, puntos.length);
  const barra = Math.max(4, Math.min(28, banda * 0.6));
  const y = (v: number) => arriba + altoPlot - (v / tope) * altoPlot;
  const cadaCuanto = Math.ceil(puntos.length / Math.max(1, Math.floor(anchoPlot / 48)));
  const p = activo != null ? puntos[activo] : null;

  return (
    <div ref={ref}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap gap-4 text-sm text-cacao-800" aria-label="Leyenda">
          {SERIES.map(s => (
            <li key={s.clave} className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: s.color }} />{s.nombre}
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setTabla(t => !t)} className="text-sm font-semibold text-cacao-600 underline">
          {tabla ? 'Ver gráfica' : 'Ver tabla'}
        </button>
      </div>

      {tabla ? (
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-cacao-100 text-left text-xs uppercase text-cacao-600">
              <th className="py-1">Día</th>{SERIES.map(s => <th key={s.clave} className="py-1 text-right">{s.nombre}</th>)}<th className="py-1 text-right">Total</th>
            </tr></thead>
            <tbody>
              {puntos.map((x, i) => (
                <tr key={x.dia} className="border-b border-cacao-50">
                  <td className="py-1">{x.dia}</td>
                  {SERIES.map(s => <td key={s.clave} className="num py-1 text-right">{dinero(x[s.clave])}</td>)}
                  <td className="num py-1 text-right font-semibold">{dinero(totales[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative" onMouseLeave={() => setActivo(null)}>
          <svg width={ancho} height={alto} role="img" aria-label="Venta diaria por canal">
            {[0, 0.25, 0.5, 0.75, 1].map(f => (
              <g key={f}>
                <line x1={izq} x2={ancho - der} y1={y(tope * f)} y2={y(tope * f)} stroke="#e2d3c0" strokeWidth={f === 0 ? 1 : 0.5} />
                <text x={izq - 6} y={y(tope * f) + 4} textAnchor="end" fontSize="11" fill="#6b4430">${compacto.format(tope * f)}</text>
              </g>
            ))}
            {puntos.map((x, i) => {
              const cx = izq + banda * i + banda / 2;
              let acumulado = 0;
              const visibles = SERIES.filter(s => x[s.clave] > 0);
              return (
                <g key={x.dia} tabIndex={0} onFocus={() => setActivo(i)} onBlur={() => setActivo(null)}
                   aria-label={`${x.dia}: ${SERIES.map(s => `${s.nombre} ${dinero(x[s.clave])}`).join(', ')}`}
                   className="outline-none">
                  {visibles.map((s, k) => {
                    const v = x[s.clave];
                    const y0 = y(acumulado), y1 = y(acumulado + v);
                    acumulado += v;
                    // 2px de fondo entre segmentos; el de arriba lleva esquinas redondeadas de 4px
                    const h = Math.max(1, y0 - y1 - (k > 0 ? 2 : 0));
                    const top = y0 - (k > 0 ? 2 : 0) - h;
                    const r = k === visibles.length - 1 ? Math.min(4, h, barra / 2) : 0;
                    const x0 = cx - barra / 2;
                    const d = `M${x0},${top + h} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + barra - r} Q${x0 + barra},${top} ${x0 + barra},${top + r} V${top + h} Z`;
                    return <path key={s.clave} d={d} fill={s.color} opacity={activo == null || activo === i ? 1 : 0.45} />;
                  })}
                  {/* Zona de cursor: toda la columna, más grande que la barra */}
                  <rect x={izq + banda * i} y={arriba} width={banda} height={altoPlot} fill="transparent" onMouseEnter={() => setActivo(i)} />
                  {i % cadaCuanto === 0 && (
                    <text x={cx} y={alto - 6} textAnchor="middle" fontSize="11" fill="#6b4430">{diaCorto(x.dia)}</text>
                  )}
                </g>
              );
            })}
          </svg>
          {p && (
            <div className="pointer-events-none absolute top-0 z-10 rounded-lg bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-cacao-200"
                 style={{ left: Math.min(ancho - 170, Math.max(0, izq + banda * activo! + banda / 2 - 80)), width: 160 }}>
              <p className="mb-1 font-semibold">{p.dia}</p>
              {SERIES.map(s => (
                <p key={s.clave} className="flex justify-between gap-2">
                  <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.nombre}</span>
                  <span className="num">{dinero(p[s.clave])}</span>
                </p>
              ))}
              <p className="mt-1 flex justify-between border-t border-cacao-100 pt-1 font-semibold"><span>Total</span><span className="num">{dinero(p.ruta + p.mayoreo + p.mostrador)}</span></p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
