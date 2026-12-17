-- =====================================================================
-- GUVA · Migración 0007 · Devoluciones de cliente (Entrega 3)
-- Corrige ventas que ya no pueden cancelarse (jornada cerrada o cobros en
-- un cierre): la mercancía regresa a la bodega principal y el importe baja
-- el saldo de la venta. Si la venta ya estaba pagada, el servidor calcula
-- el reembolso para que el saldo nunca quede negativo.
-- =====================================================================

create table devoluciones_cliente (
  id               uuid primary key,              -- generado en el dispositivo (idempotente)
  folio            text unique not null,
  venta_id         uuid not null references ventas(id),
  cliente_id       uuid not null references clientes(id),
  motivo           text not null check (trim(motivo) <> ''),
  importe          numeric(12,2) not null check (importe > 0),
  costo            numeric(12,2) not null check (costo >= 0),
  reembolso        numeric(12,2) not null default 0 check (reembolso >= 0 and reembolso <= importe),
  metodo_reembolso metodo_pago,
  registrado_por   uuid not null references perfiles(id),
  creado_en        timestamptz not null default now(),
  check ((reembolso > 0) = (metodo_reembolso is not null))
);
create index on devoluciones_cliente (venta_id);
create index on devoluciones_cliente (creado_en);

create table devolucion_detalle (
  devolucion_id  uuid not null references devoluciones_cliente(id),
  producto_id    uuid not null references productos(id),
  cantidad       integer not null check (cantidad > 0),
  importe        numeric(12,2) not null check (importe >= 0),
  costo_unitario numeric(12,2) not null check (costo_unitario >= 0),
  primary key (devolucion_id, producto_id)
);

create trigger trg_inmutable before update or delete on devoluciones_cliente
  for each row execute function prohibir_cambio();
create trigger trg_inmutable before update or delete on devolucion_detalle
  for each row execute function prohibir_cambio();
create trigger trg_auditoria after insert on devoluciones_cliente
  for each row execute function auditar();

alter table devoluciones_cliente enable row level security;
alter table devolucion_detalle  enable row level security;
-- El costo es dato reservado: el vendedor no lo ve (privilegio por columna, como en ventas)
grant select (id, folio, venta_id, cliente_id, motivo, importe, reembolso, metodo_reembolso,
              registrado_por, creado_en) on devoluciones_cliente to authenticated;
grant select (devolucion_id, producto_id, cantidad, importe) on devolucion_detalle to authenticated;
-- Admin todo; el vendedor ve las de sus ventas (la RLS de ventas filtra)
create policy lectura on devoluciones_cliente for select to authenticated
  using (rol_actual() = 'admin' or venta_id in (select id from ventas));
create policy lectura on devolucion_detalle for select to authenticated
  using (devolucion_id in (select id from devoluciones_cliente));

-- ---------------------------------------------------------------------
-- Saldos: total − devuelto − cobrado + reembolsado
-- (columnas nuevas al final para conservar las existentes)
-- ---------------------------------------------------------------------
create or replace view v_saldos_ventas with (security_invoker = true) as
with p as (
  select venta_id, sum(monto) as pagado from pagos where estado = 'cerrada' group by venta_id),
d as (
  select venta_id, sum(importe) as devuelto, sum(reembolso) as reembolsado
    from devoluciones_cliente group by venta_id)
select v.id as venta_id, v.folio, v.cliente_id, v.canal, v.condicion, v.total,
       coalesce(p.pagado, 0) as pagado,
       v.total - coalesce(d.devuelto, 0) - coalesce(p.pagado, 0) + coalesce(d.reembolsado, 0) as saldo,
       v.fecha_vencimiento,
       (v.fecha_vencimiento < hoy()
        and v.total - coalesce(d.devuelto, 0) - coalesce(p.pagado, 0) + coalesce(d.reembolsado, 0) > 0) as vencida,
       coalesce(d.devuelto, 0)    as devuelto,
       coalesce(d.reembolsado, 0) as reembolsado,
       v.registrada_en,
       v.vendedor_id
  from ventas v
  left join p on p.venta_id = v.id
  left join d on d.venta_id = v.id
 where v.estado = 'cerrada';

-- ---------------------------------------------------------------------
-- Resumen diario: la venta neta y el costo descuentan devoluciones del día;
-- el flujo de efectivo descuenta reembolsos. Columnas nuevas al final.
-- ---------------------------------------------------------------------
create or replace view v_resumen_diario as
with v as (
  select (registrada_en at time zone 'America/Mexico_City')::date as dia,
         sum(total) as venta_bruta, sum(costo_total) as costo_bruto,
         sum(total) filter (where canal = 'ruta') as venta_ruta,
         sum(total) filter (where canal = 'mayoreo') as venta_mayoreo,
         sum(total) filter (where canal = 'mostrador') as venta_mostrador,
         sum(total) filter (where condicion = 'credito') as venta_credito
    from ventas where estado = 'cerrada' and rol_actual() = 'admin' group by 1),
c as (
  select (registrado_en at time zone 'America/Mexico_City')::date as dia, sum(monto) as cobrado
    from pagos where estado = 'cerrada' and rol_actual() = 'admin' group by 1),
g as (
  select fecha as dia, sum(monto) as gastos from gastos
   where estado = 'cerrada' and rol_actual() = 'admin' group by 1),
dv as (
  select (creado_en at time zone 'America/Mexico_City')::date as dia,
         sum(importe) as devoluciones, sum(costo) as costo_devuelto, sum(reembolso) as reembolsos
    from devoluciones_cliente where rol_actual() = 'admin' group by 1)
select d.dia,
       coalesce(v.venta_bruta, 0) - coalesce(dv.devoluciones, 0) as venta_neta,
       coalesce(v.venta_ruta, 0)      as venta_ruta,
       coalesce(v.venta_mayoreo, 0)   as venta_mayoreo,
       coalesce(v.venta_mostrador, 0) as venta_mostrador,
       coalesce(v.venta_credito, 0)   as venta_credito,
       coalesce(v.costo_bruto, 0) - coalesce(dv.costo_devuelto, 0) as costo_vendido,
       (coalesce(v.venta_bruta, 0) - coalesce(dv.devoluciones, 0))
         - (coalesce(v.costo_bruto, 0) - coalesce(dv.costo_devuelto, 0)) as margen_bruto,
       coalesce(c.cobrado, 0)         as cobrado,
       coalesce(g.gastos, 0)          as gastos,
       (coalesce(v.venta_bruta, 0) - coalesce(dv.devoluciones, 0))
         - (coalesce(v.costo_bruto, 0) - coalesce(dv.costo_devuelto, 0)) - coalesce(g.gastos, 0)
                                      as resultado_operativo_estimado,
       coalesce(c.cobrado, 0) - coalesce(dv.reembolsos, 0) - coalesce(g.gastos, 0)
                                      as flujo_efectivo_operativo,
       coalesce(dv.devoluciones, 0)   as devoluciones,
       coalesce(dv.reembolsos, 0)     as reembolsos
  from (select dia from v union select dia from c union select dia from g union select dia from dv) d
  left join v using (dia) left join c using (dia) left join g using (dia) left join dv using (dia);

-- ---------------------------------------------------------------------
-- Registrar devolución. Idempotente por p->>'id'.
-- p = {id, venta_id, motivo, metodo_reembolso?, renglones:[{producto_id, cantidad}]}
-- Devuelve {id, folio, importe, reembolso, saldo, duplicada}
-- ---------------------------------------------------------------------
create or replace function registrar_devolucion_cliente(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := exigir_rol('admin');
  v_id    uuid := (p->>'id')::uuid;
  v_venta ventas%rowtype;
  v_existe record; r record; v_det record; v_previo record;
  v_importe_r numeric; v_costo_u numeric;
  v_renglones jsonb := '[]';
  v_importe numeric := 0; v_costo numeric := 0; v_saldo numeric; v_reembolso numeric;
  v_metodo metodo_pago := nullif(p->>'metodo_reembolso', '')::metodo_pago;
  v_motivo text := trim(coalesce(p->>'motivo', ''));
  v_folio text; v_bodega uuid := bodega_principal();
begin
  if v_id is null then raise exception 'La devolución requiere un id'; end if;
  select id, folio, importe, reembolso into v_existe from devoluciones_cliente where id = v_id;
  if found then
    return jsonb_build_object('id', v_existe.id, 'folio', v_existe.folio, 'importe', v_existe.importe,
                              'reembolso', v_existe.reembolso, 'duplicada', true);
  end if;

  if v_motivo = '' then raise exception 'El motivo es obligatorio'; end if;
  if jsonb_typeof(p->'renglones') is distinct from 'array' or jsonb_array_length(p->'renglones') = 0 then
    raise exception 'La devolución no tiene productos';
  end if;

  select * into v_venta from ventas where id = (p->>'venta_id')::uuid for update;  -- serializa saldos
  if v_venta.id is null or v_venta.estado <> 'cerrada' then
    raise exception 'Venta inexistente o cancelada';
  end if;
  select saldo into v_saldo from v_saldos_ventas where venta_id = v_venta.id;

  -- 1. Calcula cada producto (renglones repetidos del mismo producto se suman)
  for r in select x.producto_id, sum(x.cantidad)::int as cantidad, bool_or(x.cantidad is null or x.cantidad <= 0) as mala
             from jsonb_to_recordset(p->'renglones') as x(producto_id uuid, cantidad int)
            group by x.producto_id loop
    if r.mala or r.producto_id is null then raise exception 'Cantidad o producto inválido en la devolución'; end if;

    -- Lo vendido de ese producto en la venta, menos lo ya devuelto
    select sum(d.cantidad) as cantidad, sum(d.importe) as importe,
           sum(d.cantidad * d.costo_unitario) as costo
      into v_det from venta_detalle d where d.venta_id = v_venta.id and d.producto_id = r.producto_id;
    if v_det.cantidad is null then raise exception 'El producto no forma parte de la venta %', v_venta.folio; end if;

    select coalesce(sum(dd.cantidad), 0) as cantidad, coalesce(sum(dd.importe), 0) as importe
      into v_previo
      from devolucion_detalle dd join devoluciones_cliente dc on dc.id = dd.devolucion_id
     where dc.venta_id = v_venta.id and dd.producto_id = r.producto_id;
    if r.cantidad > v_det.cantidad - v_previo.cantidad then
      raise exception 'Solo quedan % pieza(s) por devolver de ese producto en la venta %',
        v_det.cantidad - v_previo.cantidad, v_venta.folio;
    end if;

    -- Si se devuelve todo lo que queda, se toma el importe restante exacto (sin centavos sueltos)
    v_importe_r := case when r.cantidad = v_det.cantidad - v_previo.cantidad
                        then v_det.importe - v_previo.importe
                        else round(v_det.importe / v_det.cantidad * r.cantidad, 2) end;
    v_costo_u := round(v_det.costo / v_det.cantidad, 2);

    v_renglones := v_renglones || jsonb_build_array(jsonb_build_object(
      'producto_id', r.producto_id, 'cantidad', r.cantidad,
      'importe', v_importe_r, 'costo_unitario', v_costo_u));
    v_importe := v_importe + v_importe_r;
    v_costo   := v_costo + v_costo_u * r.cantidad;
  end loop;

  if v_importe <= 0 then raise exception 'La devolución no tiene importe'; end if;
  -- Lo que exceda el saldo pendiente se reembolsa al cliente
  v_reembolso := greatest(0, v_importe - v_saldo);
  if v_reembolso > 0 and v_metodo is null then
    raise exception 'La venta ya está pagada: indique cómo se reembolsan % al cliente', v_reembolso;
  end if;

  -- 2. Registra documento, detalle y regreso a bodega
  v_folio := siguiente_folio('DE');
  insert into devoluciones_cliente (id, folio, venta_id, cliente_id, motivo, importe, costo,
                                    reembolso, metodo_reembolso, registrado_por)
  values (v_id, v_folio, v_venta.id, v_venta.cliente_id, v_motivo, v_importe, v_costo,
          v_reembolso, case when v_reembolso > 0 then v_metodo end, v_uid);

  for r in select * from jsonb_to_recordset(v_renglones)
             as x(producto_id uuid, cantidad int, importe numeric, costo_unitario numeric) loop
    insert into devolucion_detalle (devolucion_id, producto_id, cantidad, importe, costo_unitario)
    values (v_id, r.producto_id, r.cantidad, r.importe, r.costo_unitario);
    insert into movimientos_inventario
      (producto_id, cantidad, tipo, destino_id, usuario_id, motivo,
       referencia_tipo, referencia_id, costo_unitario)
    values (r.producto_id, r.cantidad, 'devolucion_cliente', v_bodega, v_uid, v_motivo,
            'devolucion', v_id, r.costo_unitario);
  end loop;

  return jsonb_build_object('id', v_id, 'folio', v_folio, 'importe', v_importe,
                            'reembolso', v_reembolso, 'saldo', v_saldo - v_importe + v_reembolso,
                            'duplicada', false);
end $$;

grant execute on function registrar_devolucion_cliente(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Una venta con devoluciones ya no se cancela, y un cobro que originó un
-- reembolso tampoco: su efecto ya está en el inventario y en el efectivo.
-- ---------------------------------------------------------------------
create or replace function proteger_venta_devuelta() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.estado = 'cancelada' and old.estado = 'cerrada'
     and exists (select 1 from devoluciones_cliente where venta_id = new.id) then
    raise exception 'La venta tiene devoluciones registradas y no puede cancelarse';
  end if;
  return new;
end $$;

-- cancelar_venta cancela primero los cobros: el mensaje sirve para ambos casos
create or replace function proteger_cobro_reembolsado() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.estado = 'cancelada' and old.estado = 'cerrada'
     and exists (select 1 from devoluciones_cliente where venta_id = new.venta_id and reembolso > 0) then
    raise exception 'La venta tiene devoluciones registradas con reembolso; ni la venta ni sus cobros pueden cancelarse';
  end if;
  return new;
end $$;

create trigger trg_proteger_devoluciones before update on ventas
  for each row execute function proteger_venta_devuelta();
create trigger trg_proteger_devoluciones before update on pagos
  for each row execute function proteger_cobro_reembolsado();
