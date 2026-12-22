
-- =====================================================
-- JustFit Platform
-- Migration 006: Catalogue Access Policies
-- =====================================================

begin;

-- =====================================================
-- 1. Reset catalogue permissions
-- =====================================================

revoke all on table
    public.categories,
    public.products,
    public.options,
    public.option_values,
    public.product_options,
    public.product_variants,
    public.variant_option_values,
    public.product_images
from public, anon, authenticated;

grant select on table
    public.categories,
    public.products,
    public.options,
    public.option_values,
    public.product_options,
    public.product_variants,
    public.variant_option_values,
    public.product_images
to anon, authenticated;

-- =====================================================
-- 2. Administrator management permissions
-- =====================================================

grant insert, update on table
    public.categories,
    public.products,
    public.options,
    public.option_values
to authenticated;

grant insert, update, delete on table
    public.product_options,
    public.variant_option_values,
    public.product_images
to authenticated;

-- Variants must begin with the default stock of zero.
-- Initial stock is added through adjust_stock().

grant insert (
    product_id,
    sku,
    barcode,
    price_override,
    is_active
)
on public.product_variants
to authenticated;

-- Stock, identity and product ownership cannot
-- be directly modified.

grant update (
    sku,
    barcode,
    price_override,
    is_active
)
on public.product_variants
to authenticated;

-- =====================================================
-- 3. Administrator RLS policies
-- =====================================================

do $$
declare
    v_table text;
begin

    foreach v_table in array array[
        'categories',
        'products',
        'options',
        'option_values',
        'product_options',
        'product_variants',
        'variant_option_values',
        'product_images'
    ]
    loop

        execute format(
            'create policy administrator_catalogue_access
             on public.%I
             for all
             to authenticated
             using (public.is_admin())
             with check (public.is_admin())',
            v_table
        );

    end loop;

end;
$$;

-- =====================================================
-- 4. Public category access
-- =====================================================

create policy public_active_categories
on public.categories
for select
to anon, authenticated
using (is_active = true);

-- =====================================================
-- 5. Public product access
-- =====================================================

create policy public_website_products
on public.products
for select
to anon, authenticated
using (
    status = 'active'
    and website_visible = true
    and (
        category_id is null
        or exists (
            select 1
            from public.categories c
            where c.id = products.category_id
              and c.is_active = true
        )
    )
);

-- =====================================================
-- 6. Retail staff catalogue access
-- =====================================================

create policy staff_categories
on public.categories
for select
to authenticated
using (public.is_staff());

create policy staff_epos_products
on public.products
for select
to authenticated
using (
    public.is_staff()
    and status = 'active'
    and epos_visible = true
);

-- =====================================================
-- 7. Product variant access
-- =====================================================

create policy visible_product_variants
on public.product_variants
for select
to anon, authenticated
using (
    is_active = true
    and exists (
        select 1
        from public.products p
        where p.id = product_variants.product_id
    )
);

-- =====================================================
-- 8. Product option access
-- =====================================================

create policy visible_product_options
on public.product_options
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.products p
        where p.id = product_options.product_id
    )
);

create policy visible_variant_option_values
on public.variant_option_values
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.product_variants pv
        where pv.id = variant_option_values.variant_id
    )
);

create policy visible_options
on public.options
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.product_options po
        where po.option_id = options.id
    )
);

create policy visible_option_values
on public.option_values
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.variant_option_values vov
        where vov.option_value_id = option_values.id
    )
);

-- =====================================================
-- 9. Product image access
-- =====================================================

create policy visible_product_images
on public.product_images
for select
to anon, authenticated
using (
    exists (
        select 1
        from public.products p
        where p.id = product_images.product_id
    )
    and (
        variant_id is null
        or exists (
            select 1
            from public.product_variants pv
            where pv.id = product_images.variant_id
        )
    )
);

-- =====================================================
-- 10. Confirm RLS remains enabled
-- =====================================================

alter table public.categories
enable row level security;

alter table public.products
enable row level security;

alter table public.options
enable row level security;

alter table public.option_values
enable row level security;

alter table public.product_options
enable row level security;

alter table public.product_variants
enable row level security;

alter table public.variant_option_values
enable row level security;

alter table public.product_images
enable row level security;

commit;
