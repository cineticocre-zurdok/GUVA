-- =====================================================================
-- GUVA · Migración 0008 · Cierre de permisos señalado por el revisor de
-- seguridad de Supabase (Entrega 3)
-- - Ninguna función se llama sin sesión (rol anon).
-- - Las funciones internas (triggers y ayudantes que solo usan otras
--   funciones del servidor) no se exponen por /rest/v1/rpc.
-- - prohibir_cambio con search_path fijo.
-- Las vistas financieras (v_resumen_diario, v_rentabilidad,
-- v_inventario_valorizado) siguen con permisos del dueño A PROPÓSITO: leen
-- costos y filtran por rol_actual() = 'admin'.
-- =====================================================================

revoke execute on function
  registrar_venta_offline(jsonb),
  registrar_devolucion_cliente(jsonb)
from anon, public;

revoke execute on function
  jornada_cerrada(uuid),
  exigir_producto_activo(),
  proteger_venta_devuelta(),
  proteger_cobro_reembolsado()
from anon, authenticated, public;

alter function prohibir_cambio() set search_path = public, pg_temp;
