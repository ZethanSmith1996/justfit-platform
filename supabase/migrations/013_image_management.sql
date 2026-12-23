begin;
create or replace function public.set_primary_product_image(p_product_id uuid,p_image_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 perform 1 from public.products where id=p_product_id and status<>'archived' for update;
 if not found then raise exception 'Product unavailable'; end if;
 perform 1 from public.product_images where id=p_image_id and product_id=p_product_id for update;
 if not found then raise exception 'Image not found'; end if;
 update public.product_images set is_primary=false where product_id=p_product_id and is_primary;
 update public.product_images set is_primary=true where id=p_image_id and product_id=p_product_id;
end; $$;
create or replace function public.swap_product_image_order(p_product_id uuid,p_first uuid,p_second uuid) returns void language plpgsql security definer set search_path='' as $$
declare a integer; b integer;
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 perform 1 from public.products where id=p_product_id and status<>'archived' for update;
 if not found then raise exception 'Product unavailable'; end if;
 select sort_order into strict a from public.product_images where id=p_first and product_id=p_product_id for update;
 select sort_order into strict b from public.product_images where id=p_second and product_id=p_product_id for update;
 update public.product_images set sort_order=case when id=p_first then b else a end where product_id=p_product_id and id in (p_first,p_second);
end; $$;
revoke all on function public.set_primary_product_image(uuid,uuid),public.swap_product_image_order(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.set_primary_product_image(uuid,uuid),public.swap_product_image_order(uuid,uuid,uuid) to authenticated;
commit;
