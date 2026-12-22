
-- =====================================================
-- JustFit Platform
-- Migration 006: Catalogue Management Tests
-- DB92 - DB97
-- =====================================================

begin;

do $$
declare

    v_admin uuid;
    v_customer uuid;
    v_staff uuid;
    v_actor uuid;

    v_category uuid;
    v_product uuid;
    v_draft uuid;

    v_active_variant uuid;
    v_inactive_variant uuid;
    v_draft_variant uuid;

    v_option uuid;
    v_hidden_option uuid;

    v_option_value uuid;
    v_hidden_value uuid;

    v_public_image uuid;
    v_hidden_image uuid;
    v_inactive_image uuid;

    v_rows integer;
    v_denied boolean;

begin

    -- Retrieve existing test accounts

    select id into strict v_admin
    from auth.users
    where email = 'admin@justfit.example';

    select id into strict v_customer
    from auth.users
    where email = 'customer@justfit.example';

    select id into strict v_staff
    from auth.users
    where email = 'staff@justfit.example';

    -- Simulate administrator

    perform set_config(
        'request.jwt.claim.sub',
        v_admin::text,
        true
    );

    execute 'set local role authenticated';

    -- Create test category

    insert into public.categories (
        name, slug, is_active
    )
    values (
        'DB006 Management Category',
        'db006-management-category',
        true
    )
    returning id into v_category;

    -- DB92: Administrator product creation

    insert into public.products (
        category_id,
        name,
        slug,
        base_price,
        status,
        website_visible,
        epos_visible
    )
    values (
        v_category,
        'DB006 Management Product',
        'db006-management-product',
        19.99,
        'active',
        true,
        true
    )
    returning id into v_product;

    if v_product is null then
        raise exception
            'DB92 FAIL: Product creation failed';
    end if;

    raise notice 'DB92 PASS';

    -- DB93: Administrator product editing

    update public.products
    set name = 'DB006 Updated Product',
        base_price = 24.99
    where id = v_product;

    get diagnostics v_rows = row_count;

    if v_rows <> 1 or not exists (
        select 1
        from public.products
        where id = v_product
        and name = 'DB006 Updated Product'
        and base_price = 24.99
    ) then
        raise exception
            'DB93 FAIL: Product editing failed';
    end if;

    raise notice 'DB93 PASS';

    -- Create draft product

    insert into public.products (
        category_id, name, slug, base_price,
        status, website_visible, epos_visible
    )
    values (
        v_category,
        'DB006 Hidden Product',
        'db006-management-draft',
        29.99,
        'draft',
        true,
        true
    )
    returning id into v_draft;

    -- Create product variants

    insert into public.product_variants (
        product_id, sku, is_active
    )
    values (
        v_product, 'DB006-ACTIVE', true
    )
    returning id into v_active_variant;

    insert into public.product_variants (
        product_id, sku, is_active
    )
    values (
        v_product, 'DB006-INACTIVE', false
    )
    returning id into v_inactive_variant;

    insert into public.product_variants (
        product_id, sku, is_active
    )
    values (
        v_draft, 'DB006-DRAFT', true
    )
    returning id into v_draft_variant;

    -- Create public and hidden product options

    insert into public.options (
        name, display_type
    )
    values (
        'DB006 Size', 'button'
    )
    returning id into v_option;

    insert into public.options (
        name, display_type
    )
    values (
        'DB006 Hidden Option', 'button'
    )
    returning id into v_hidden_option;

    insert into public.option_values (
        option_id, value
    )
    values (
        v_option, 'Medium'
    )
    returning id into v_option_value;

    insert into public.option_values (
        option_id, value
    )
    values (
        v_hidden_option, 'Hidden Value'
    )
    returning id into v_hidden_value;

    insert into public.product_options (
        product_id, option_id
    )
    values
        (v_product, v_option),
        (v_draft, v_hidden_option);

    insert into public.variant_option_values (
        variant_id,
        product_id,
        option_id,
        option_value_id
    )
    values
        (
            v_active_variant,
            v_product,
            v_option,
            v_option_value
        ),
        (
            v_draft_variant,
            v_draft,
            v_hidden_option,
            v_hidden_value
        );

    -- Create temporary image metadata

    insert into public.product_images (
        product_id, image_url, alt_text
    )
    values (
        v_product,
        'https://example.com/public-test.jpg',
        'Public test image'
    )
    returning id into v_public_image;

    insert into public.product_images (
        product_id, image_url, alt_text
    )
    values (
        v_draft,
        'https://example.com/hidden-test.jpg',
        'Hidden test image'
    )
    returning id into v_hidden_image;

    insert into public.product_images (
        product_id, variant_id,
        image_url, alt_text
    )
    values (
        v_product,
        v_inactive_variant,
        'https://example.com/inactive-test.jpg',
        'Inactive variant test image'
    )
    returning id into v_inactive_image;

    -- Confirm administrator can view hidden records

    if not exists (
        select 1
        from public.product_variants
        where id = v_inactive_variant
    ) or not exists (
        select 1
        from public.options
        where id = v_hidden_option
    ) or not exists (
        select 1
        from public.product_images
        where id = v_hidden_image
    ) then
        raise exception
            'Administrator visibility check failed';
    end if;

    -- =================================================
    -- DB94: Customer and staff modification prevention
    -- =================================================

    foreach v_actor in array array[
        v_customer, v_staff
    ]
    loop

        perform set_config(
            'request.jwt.claim.sub',
            v_actor::text,
            true
        );

        -- Attempt unauthorised product creation

        v_denied := false;

        begin

            insert into public.products (
                name, slug, base_price
            )
            values (
                'Unauthorised Product',
                'db006-unauthorised',
                10.00
            );

        exception
            when insufficient_privilege then
                v_denied := true;
        end;

        if not v_denied then
            raise exception
                'DB94 FAIL: Unauthorised creation';
        end if;

        -- Attempt unauthorised product editing

        update public.products
        set base_price = 0.01
        where id = v_product;

        get diagnostics v_rows = row_count;

        if v_rows <> 0 then
            raise exception
                'DB94 FAIL: Unauthorised editing';
        end if;

        -- Attempt unauthorised variant editing

        update public.product_variants
        set sku = 'DB006-TAMPERED'
        where id = v_active_variant;

        get diagnostics v_rows = row_count;

        if v_rows <> 0 then
            raise exception
                'DB94 FAIL: Unauthorised variant edit';
        end if;

    end loop;

    -- =================================================
    -- Guest access
    -- =================================================

    execute 'reset role';

    perform set_config(
        'request.jwt.claim.sub', '', true
    );

    perform set_config(
        'request.jwt.claims', '{}', true
    );

    execute 'set local role anon';

    -- Attempt guest product creation

    v_denied := false;

    begin

        insert into public.products (
            name, slug, base_price
        )
        values (
            'Guest Product',
            'db006-guest-product',
            10.00
        );

    exception
        when insufficient_privilege then
            v_denied := true;
    end;

    if not v_denied then
        raise exception
            'DB94 FAIL: Guest product creation';
    end if;

    raise notice 'DB94 PASS';

    -- DB95: Variant visibility

    if not exists (
        select 1
        from public.product_variants
        where id = v_active_variant
    ) or exists (
        select 1
        from public.product_variants
        where id in (
            v_inactive_variant,
            v_draft_variant
        )
    ) then
        raise exception
            'DB95 FAIL: Variant visibility';
    end if;

    raise notice 'DB95 PASS';

    -- DB96: Product option visibility

    if not exists (
        select 1
        from public.options
        where id = v_option
    ) or not exists (
        select 1
        from public.option_values
        where id = v_option_value
    ) or exists (
        select 1
        from public.options
        where id = v_hidden_option
    ) or exists (
        select 1
        from public.option_values
        where id = v_hidden_value
    ) or exists (
        select 1
        from public.product_options
        where product_id = v_draft
    ) or exists (
        select 1
        from public.variant_option_values
        where variant_id = v_draft_variant
    ) then
        raise exception
            'DB96 FAIL: Option visibility';
    end if;

    raise notice 'DB96 PASS';

    -- DB97: Product image visibility

    if not exists (
        select 1
        from public.product_images
        where id = v_public_image
    ) or exists (
        select 1
        from public.product_images
        where id in (
            v_hidden_image,
            v_inactive_image
        )
    ) then
        raise exception
            'DB97 FAIL: Image visibility';
    end if;

    raise notice 'DB97 PASS';

    execute 'reset role';

    -- Verify unauthorised edits had no effect

    if not exists (
        select 1
        from public.products
        where id = v_product
        and base_price = 24.99
    ) or not exists (
        select 1
        from public.product_variants
        where id = v_active_variant
        and sku = 'DB006-ACTIVE'
    ) then
        raise exception
            'DB94 FAIL: Catalogue data altered';
    end if;

end;
$$;

select *
from (
    values
        ('DB92', 'Administrator product creation', 'PASS'),
        ('DB93', 'Administrator product editing', 'PASS'),
        ('DB94', 'Unauthorised modification prevention', 'PASS'),
        ('DB95', 'Hidden variant protection', 'PASS'),
        ('DB96', 'Product option visibility', 'PASS'),
        ('DB97', 'Product image visibility', 'PASS')
) as results(test_id, description, result);

rollback;
