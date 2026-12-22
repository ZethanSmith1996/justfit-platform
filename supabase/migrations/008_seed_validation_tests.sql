
-- =====================================================
-- JustFit Platform
-- Demonstration Catalogue Validation
-- DB121 - DB125
-- =====================================================

begin;

do $$
declare
    v_normal_stock integer;
    v_low_stock integer;
    v_out_of_stock integer;
    v_featured jsonb;
    v_categories jsonb;

begin

    -- =================================================
    -- DB121: Initial inventory validation
    -- =================================================

    select
        count(*) filter (
            where stock_quantity > 5
        ),
        count(*) filter (
            where stock_quantity between 1 and 5
        ),
        count(*) filter (
            where stock_quantity = 0
        )
    into
        v_normal_stock,
        v_low_stock,
        v_out_of_stock
    from public.product_variants;

    if v_normal_stock <> 39
        or v_low_stock <> 9
        or v_out_of_stock <> 6 then

        raise exception
            'DB121 FAIL: Unexpected stock distribution';

    end if;

    raise notice 'DB121 PASS';

    -- =================================================
    -- DB122: Inventory audit integrity
    -- =================================================

    if (
        select count(*)
        from public.stock_movements
        where movement_type = 'initial_stock'
    ) <> 48 then

        raise exception
            'DB122 FAIL: Initial stock movement count';

    end if;

    if exists (
        select 1
        from public.product_variants v
        where v.stock_quantity <> coalesce(
            (
                select sum(m.quantity_change)
                from public.stock_movements m
                where m.variant_id = v.id
            ),
            0
        )
    ) then

        raise exception
            'DB122 FAIL: Stock audit mismatch';

    end if;

    raise notice 'DB122 PASS';

    -- =================================================
    -- DB123: Variant option integrity
    -- =================================================

    if (
        select count(*)
        from public.variant_option_values
    ) <> 105 then

        raise exception
            'DB123 FAIL: Option association count';

    end if;

    -- Check every variant has all required options

    if exists (
        select 1
        from public.product_variants v
        where (
            select count(*)
            from public.variant_option_values vv
            where vv.variant_id = v.id
        ) <> (
            select count(*)
            from public.product_options po
            where po.product_id = v.product_id
        )
    ) then

        raise exception
            'DB123 FAIL: Incomplete variant options';

    end if;

    -- Check duplicate option combinations

    if exists (
        select 1
        from (
            select
                v.product_id,
                v.id,
                jsonb_object_agg(
                    vv.option_id::text,
                    vv.option_value_id::text
                ) as combination
            from public.product_variants v
            join public.variant_option_values vv
                on vv.variant_id = v.id
            group by v.product_id, v.id
        ) combinations
        group by product_id, combination
        having count(*) > 1
    ) then

        raise exception
            'DB123 FAIL: Duplicate variant combination';

    end if;

    raise notice 'DB123 PASS';

    -- =================================================
    -- DB124: Homepage content integration
    -- =================================================

    select published_content -> 'product_ids'
    into v_featured
    from public.website_content
    where content_key = 'homepage_featured'
      and published_visible = true;

    if jsonb_array_length(v_featured)
        is distinct from 4 then

        raise exception
            'DB124 FAIL: Featured product selection';

    end if;

    if exists (
        select 1
        from jsonb_array_elements_text(v_featured) x(id)
        where not exists (
            select 1
            from public.products p
            where p.id = x.id::uuid
              and p.status = 'active'
              and p.website_visible = true
              and p.is_featured = true
        )
    ) then

        raise exception
            'DB124 FAIL: Invalid featured product';

    end if;

    select published_content -> 'category_ids'
    into v_categories
    from public.website_content
    where content_key = 'homepage_categories'
      and published_visible = true;

    if jsonb_array_length(v_categories)
        is distinct from 3 then

        raise exception
            'DB124 FAIL: Category shortcuts';

    end if;

    if exists (
        select 1
        from jsonb_array_elements_text(v_categories) x(id)
        where not exists (
            select 1
            from public.categories c
            where c.id = x.id::uuid
              and c.is_active = true
        )
    ) then

        raise exception
            'DB124 FAIL: Invalid category shortcut';

    end if;

    raise notice 'DB124 PASS';

    -- =================================================
    -- DB125: Public catalogue access
    -- =================================================

    perform set_config(
        'request.jwt.claim.sub',
        '',
        true
    );

    execute 'set local role anon';

    if (
        select count(*)
        from public.products
    ) <> 6 then

        raise exception
            'DB125 FAIL: Public product visibility';

    end if;

    if (
        select count(*)
        from public.product_variants
    ) <> 54 then

        raise exception
            'DB125 FAIL: Public variant visibility';

    end if;

    if (
        select count(*)
        from public.categories
    ) <> 3 then

        raise exception
            'DB125 FAIL: Public category visibility';

    end if;

    if (
        select count(*)
        from public.options
    ) <> 4 then

        raise exception
            'DB125 FAIL: Public option visibility';

    end if;

    if not exists (
        select 1
        from public.get_published_content('home')
        where content_key = 'homepage_featured'
    ) then

        raise exception
            'DB125 FAIL: Public homepage content';

    end if;

    execute 'reset role';

    raise notice 'DB125 PASS';

end;
$$;

select *
from (
    values
        ('DB121', 'Initial inventory validation', 'PASS'),
        ('DB122', 'Inventory audit integrity', 'PASS'),
        ('DB123', 'Variant option integrity', 'PASS'),
        ('DB124', 'Homepage content integration', 'PASS'),
        ('DB125', 'Public catalogue access', 'PASS')
) as results(test_id, description, result);

rollback;
