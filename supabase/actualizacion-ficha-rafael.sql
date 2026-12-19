-- ============================================================
--  SQL 24 · LO QUE RAFAEL NECESITA SABER DE CADA INMUEBLE
--  Pegar completo en Supabase → SQL Editor → New query → Run.
--  Seguro de correr más de una vez. No borra ni cambia datos.
--
--  1. Crea una tabla nueva, solo para tu equipo, con los datos
--     que llenas al captar. Ni el público ni los agentes la leen.
--  2. Saca el margen de negociación de la página pública.
--  Al final sale una tabla corta: toma captura.
-- ============================================================

-- ── 1. La ficha de cada captación ──
create table if not exists public.inmueble_ficha (
  propiedad_id uuid primary key references public.propiedades (id) on delete cascade,
  datos jsonb not null default '{}'::jsonb,      -- lo que Rafael puede contestar
  privado jsonb not null default '{}'::jsonb,    -- solo para ti: Rafael no lo recibe
  actualizado_en timestamptz not null default now()
);

alter table public.inmueble_ficha enable row level security;
revoke all on public.inmueble_ficha from anon;
revoke all on public.inmueble_ficha from authenticated;
grant select, insert, update on public.inmueble_ficha to authenticated;
grant all on public.inmueble_ficha to service_role;

drop policy if exists "equipo interno ficha" on public.inmueble_ficha;
create policy "equipo interno ficha" on public.inmueble_ficha
  for all to authenticated
  using (
    public.es_equipo_interno()
    and exists (
      select 1 from public.propiedades p
      where p.id = inmueble_ficha.propiedad_id and p.organization_id = public.current_org()
    )
  )
  with check (
    public.es_equipo_interno()
    and exists (
      select 1 from public.propiedades p
      where p.id = inmueble_ficha.propiedad_id and p.organization_id = public.current_org()
    )
  );

-- ── 2. La página pública de oportunidades, sin el margen ──
create or replace function public.inmuebles_kyrelo_publico()
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(t), '[]'::jsonb) from (
    select
      p.id, p.consecutivo, p.titulo, p.tipo, p.ciudad as municipio, p.sector,
      p.area, p.area_lote, p.habitaciones, p.banos, p.parqueaderos, p.estrato,
      p.precio, p.administracion, p.pct_comparte, p.tiene_exclusividad,
      coalesce(p.comision_pct, 3) as comision_pct,
      p.precio_negociable, p.acepta_permuta, p.acepta_credito,
      p.acepta_subsidio, p.libre_gravamenes, p.ocupacion, p.entrega,
      p.anio_construccion, p.amenidades,
      coalesce(p.descripcion_brokers, p.descripcion_publica) as descripcion_brokers,
      coalesce(
        (select jsonb_agg(f) from (
           select unnest(coalesce(p.fotos_brokers_rutas, array[]::text[])) as f limit 3
         ) x),
        '[]'::jsonb
      ) as fotos_preview
    from propiedades p
    where p.es_captacion
      and p.publicada_brokers
      and p.tiene_mandato
      and p.estado_captacion not in ('vendido', 'retirado')
    order by p.updated_at desc
    limit 24
  ) t;
$$;
grant execute on function public.inmuebles_kyrelo_publico() to anon;
grant execute on function public.inmuebles_kyrelo_publico() to authenticated;

-- Que la plataforma vea la tabla nueva de una vez
notify pgrst, 'reload schema';

-- ── 3. Revisión ──
select 'Ficha de Rafael' as revision,
       case when (select relrowsecurity from pg_class where oid = 'public.inmueble_ficha'::regclass)
            then 'Lista y cerrada' else 'REVISAR' end as resultado
union all
select 'Margen en la página pública',
       case when pg_get_functiondef('public.inmuebles_kyrelo_publico()'::regprocedure) ilike '%margen_negociacion%'
            then 'REVISAR: todavía sale' else 'Ya no sale' end;
