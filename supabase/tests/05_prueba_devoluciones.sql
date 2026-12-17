-- =====================================================================
-- GUVA · Prueba de devoluciones de cliente (base de PRUEBA, nunca producción)
-- Datos marcados es_demo = true / "PRUEBA". Requiere haber corrido 01..04.
-- =====================================================================
\set QUIET on
\pset footer off

create or replace function pg_temp.como(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', p_uid::text, false);
end $$;

create or replace function pg_temp.espera_error(p_sql text, p_fragmento text) returns text
language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FALLA: se esperaba error "%" y la instrucción pasó', p_fragmento;
exception when others then
  if sqlerrm like 'FALLA:%' then raise; end if;
  if position(lower(p_fragmento) in lower(sqlerrm)) = 0 then
    raise exception 'FALLA: error inesperado: % (se esperaba "%")', sqlerrm, p_fragmento;
  end if;
  return 'OK (rechazado): ' || sqlerrm;
end $$;

create or replace function pg_temp.verifica(p_cond boolean, p_msg text) returns text
language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALLA: %', p_msg; end if;
  return 'OK: ' || p_msg;
end $$;

create or replace function pg_temp.bodega_p6() returns int language sql as $$
  select coalesce((select cantidad from existencias
                    where ubicacion_id = (select id from ubicaciones where tipo = 'bodega' and activo order by nombre limit 1)
                      and producto_id = '11111111-0000-0000-0000-000000000006'), 0)
$$;

-- Preparación --------------------------------------------------------------
reset role;
insert into productos (id, codigo_interno, nombre, marca, linea_id, es_demo) values
  ('11111111-0000-0000-0000-000000000006', 'DEMO-P6', 'Producto prueba 6', 'DEMO', 1, true);
insert into precios_historial (producto_id, lista, precio, motivo) values
  ('11111111-0000-0000-0000-000000000006', 'costo', 7, 'PRUEBA'),
  ('11111111-0000-0000-0000-000000000006', 'detalle', 10, 'PRUEBA'),
  ('11111111-0000-0000-0000-000000000006', 'mayoreo', 9, 'PRUEBA');
insert into clientes (id, nombre, tipo, lista_precio, permite_credito, limite_credito, dias_credito, es_demo)
values ('22222222-0000-0000-0000-000000000006', 'Distribuidor 6 PRUEBA', 'distribuidor', 'mayoreo', true, 500, 15, true);

select pg_temp.como('00000000-0000-0000-0000-00000000000a');
select registrar_entrada('REMISION-PRUEBA-6', '[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":50}]');

\echo '--- 1. Venta de mostrador pagada: la devolución exige reembolso'
select registrar_venta('{"id":"aaaaaaaa-0000-0000-0000-000000000061","canal":"mostrador",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":5}],
  "pagos":[{"id":"bbbbbbbb-0000-0000-0000-000000000061","metodo":"efectivo","monto":50}]}')->>'folio' as v61;
select pg_temp.verifica(pg_temp.bodega_p6() = 45, 'bodega P6 = 50 - 5');
select pg_temp.espera_error($$select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000061",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000061","motivo":"Caducado",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":2}]}')$$, 'indique cómo');
select pg_temp.espera_error($$select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000061",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000061","motivo":"  ",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":2}]}')$$, 'motivo');
select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000061",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000061","motivo":"Caducado","metodo_reembolso":"efectivo",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":1},
               {"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":1}]}') as dev \gset
select pg_temp.verifica((:'dev'::jsonb->>'importe')::numeric = 20 and (:'dev'::jsonb->>'reembolso')::numeric = 20,
                        'devolución 2 x 10 = 20, reembolso 20 (renglones repetidos se suman)');
select pg_temp.verifica(pg_temp.bodega_p6() = 47, 'la mercancía regresa a bodega: 47');
select pg_temp.verifica((select saldo from v_saldos_ventas where venta_id = 'aaaaaaaa-0000-0000-0000-000000000061') = 0,
                        'saldo sigue en 0');

\echo '--- 2. Tope por producto, importe restante exacto e idempotencia'
select pg_temp.espera_error($$select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000062",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000061","motivo":"x","metodo_reembolso":"efectivo",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":4}]}')$$, 'Solo quedan 3');
select pg_temp.espera_error($$select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000062",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000061","motivo":"x","metodo_reembolso":"efectivo",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000001","cantidad":1}]}')$$, 'no forma parte');
select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000062",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000061","motivo":"Cliente cerró","metodo_reembolso":"transferencia",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":3}]}')->>'folio';
select pg_temp.verifica((registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000062",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000061","motivo":"Cliente cerró","metodo_reembolso":"transferencia",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":3}]}')->>'duplicada')::boolean,
  'reenvío de la misma devolución no duplica');
select pg_temp.verifica(pg_temp.bodega_p6() = 50, 'bodega P6 = 50 tras devolver todo');
select pg_temp.verifica((select devuelto from v_saldos_ventas where venta_id = 'aaaaaaaa-0000-0000-0000-000000000061') = 50
                    and (select reembolsado from v_saldos_ventas where venta_id = 'aaaaaaaa-0000-0000-0000-000000000061') = 50,
                        'venta devuelta y reembolsada por completo');

\echo '--- 3. Una venta con devoluciones no se cancela'
select pg_temp.espera_error($$select cancelar_venta('aaaaaaaa-0000-0000-0000-000000000061', 'x')$$, 'devoluciones registradas');

\echo '--- 4. Venta de mayoreo a crédito: la devolución baja el saldo sin reembolso'
select registrar_venta('{"id":"aaaaaaaa-0000-0000-0000-000000000063","canal":"mayoreo","condicion":"credito",
  "cliente_id":"22222222-0000-0000-0000-000000000006",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":3}]}')->>'folio' as v63;
select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000063",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000063","motivo":"Empaque roto",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":1}]}') as dev \gset
select pg_temp.verifica((:'dev'::jsonb->>'importe')::numeric = 9 and (:'dev'::jsonb->>'reembolso')::numeric = 0
                    and (:'dev'::jsonb->>'saldo')::numeric = 18, 'devuelve 1 x 9: saldo 27 -> 18, sin reembolso');
select pg_temp.espera_error($$select registrar_pago('{"id":"bbbbbbbb-0000-0000-0000-000000000062",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000063","metodo":"efectivo","monto":19}')$$, 'saldo pendiente es 18');
select registrar_pago('{"id":"bbbbbbbb-0000-0000-0000-000000000063",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000063","metodo":"efectivo","monto":18}')->>'folio';
select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000064",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000063","motivo":"Empaque roto","metodo_reembolso":"efectivo",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":1}]}') as dev \gset
select pg_temp.verifica((:'dev'::jsonb->>'reembolso')::numeric = 9 and (:'dev'::jsonb->>'saldo')::numeric = 0,
                        'ya pagada: reembolsa 9 y el saldo queda en 0');
select pg_temp.espera_error($$select cancelar_pago('bbbbbbbb-0000-0000-0000-000000000063', 'x')$$, 'reembolso');

\echo '--- 5. Centavos: devoluciones parciales suman exactamente el importe vendido'
select registrar_venta('{"id":"aaaaaaaa-0000-0000-0000-000000000065","canal":"mostrador",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":3,"precio_especial":10,"descuento":0.01}],
  "pagos":[{"id":"bbbbbbbb-0000-0000-0000-000000000065","metodo":"efectivo","monto":29.99}]}')->>'folio';
select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000065",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000065","motivo":"x","metodo_reembolso":"efectivo",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":1}]}')->>'importe' as i1 \gset
select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000066",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000065","motivo":"x","metodo_reembolso":"efectivo",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":2}]}')->>'importe' as i2 \gset
select pg_temp.verifica(:'i1'::numeric = 10 and :'i2'::numeric = 19.99, '10.00 + 19.99 = 29.99');
select pg_temp.verifica((select saldo from v_saldos_ventas where venta_id = 'aaaaaaaa-0000-0000-0000-000000000065') = 0,
                        'saldo exacto en 0');

\echo '--- 6. Resumen diario y permisos'
select pg_temp.verifica((select devoluciones from v_resumen_diario where dia = hoy()) >= 88.99
                    and (select reembolsos from v_resumen_diario where dia = hoy()) >= 79.99,
                        'el resumen diario registra devoluciones y reembolsos');
select pg_temp.como('00000000-0000-0000-0000-000000000001');
select pg_temp.espera_error($$select registrar_devolucion_cliente('{"id":"dddddddd-0000-0000-0000-000000000069",
  "venta_id":"aaaaaaaa-0000-0000-0000-000000000063","motivo":"x",
  "renglones":[{"producto_id":"11111111-0000-0000-0000-000000000006","cantidad":1}]}')$$, 'permiso');
select pg_temp.verifica((select count(*) from devoluciones_cliente) = 0, 'el vendedor no ve devoluciones de ventas ajenas');
select pg_temp.espera_error($$select costo from devoluciones_cliente$$, 'permission denied');
select pg_temp.espera_error($$select costo_unitario from devolucion_detalle$$, 'permission denied');
reset role;

\echo '=== PRUEBAS DE DEVOLUCIONES PASARON ==='
