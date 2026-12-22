
-- =====================================================
-- JustFit Platform
-- Migration 006: Inventory Security Tests
-- DB98 - DB100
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
    v_variant uuid;

    v_stock integer;
    v_denied boolean;
    v_result jsonb;

    v_address jsonb := '{
        "address_line_1": "1 Test Street",
        "town": "Blackpool",
        "postcode": "FY1 1AA"
    }'::jsonb;

begin

    -- Retrieve test accounts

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

    insert into public.categories (
        name, slug, is_active
    )
    values (
        'DB006 Inventory Category',
        'db006-inventory-category',
        true
    )
    returning id into v_category;

    insert into public.products (
        category_id, name, slug, base_price,
        status, website_visible, epos_visible
    )
    values (
        v_category,
        'DB006 Inventory Product',
        'db006-inventory-product',
        19.99,
        'active',
        true,
        true
    )
    returning id into v_product;

    -- =================================================
    -- DB98: Secure variant creation
    -- =================================================

    insert into public.product_variants (
        product_id, sku, is_active
    )
    values (
        v_product,
        'DB006-INVENTORY',
        true
    )
    returning id, stock_quantity
    into v_variant, v_stock;

    if v_stock is distinct from 0 then
        raise exception
            'DB98 FAIL: Initial stock is not zero';
    end if;

    -- Attempt to bypass initial stock controls

    v_denied := false;

    begin

        insert into public.product_variants (
            product_id,
            sku,
            stock_quantity
        )
        values (
            v_product,
            'DB006-UNAUTHORISED-STOCK',
            100
        );

    exception
        when insufficient_privilege then
            v_denied := true;
    end;

    if not v_denied then
        raise exception
            'DB98 FAIL: Direct initial stock allowed';
    end if;

    -- Confirm customer and staff cannot create variants

    foreach v_actor in array array[
        v_customer, v_staff
    ]
    loop

        perform set_config(
            'request.jwt.claim.sub',
            v_actor::text,
            true
        );

        v_denied := false;

        begin

            insert into public.product_variants (
                product_id, sku
            )
            values (
                v_product,
                'DB006-UNAUTHORISED-VARIANT'
            );

        exception
            when insufficient_privilege then
                v_denied := true;
        end;

        if not v_denied then
            raise exception
                'DB98 FAIL: Unauthorised variant creation';
        end if;

    end loop;

    raise notice 'DB98 PASS';

    -- =================================================
    -- DB99: Stock adjustment enforcement
    -- =================================================

    foreach v_actor in array array[
        v_admin, v_customer, v_staff
    ]
    loop

        perform set_config(
            'request.jwt.claim.sub',
            v_actor::text,
            true
        );

        v_denied := false;

        begin

            update public.product_variants
            set stock_quantity = 999
            where id = v_variant;

        exception
            when insufficient_privilege then
                v_denied := true;
        end;

        if not v_denied then
            raise exception
                'DB99 FAIL: Direct stock update allowed';
        end if;

    end loop;

    -- Customer and staff cannot use adjust_stock()

    foreach v_actor in array array[
        v_customer, v_staff
    ]
    loop

        perform set_config(
            'request.jwt.claim.sub',
            v_actor::text,
            true
        );

        v_denied := false;

        begin

            perform public.adjust_stock(
                v_variant,
                100,
                'Unauthorised adjustment'
            );

        exception
            when raise_exception then
                if sqlerrm = 'Administrator access required'
                then
                    v_denied := true;
                else
                    raise;
                end if;
        end;

        if not v_denied then
            raise exception
                'DB99 FAIL: Unauthorised stock adjustment';
        end if;

    end loop;

    -- Administrator adds initial stock securely

    perform set_config(
        'request.jwt.claim.sub',
        v_admin::text,
        true
    );

    v_stock := public.adjust_stock(
        v_variant,
        10,
        'Initial test inventory'
    );

    if v_stock is distinct from 10 then
        raise exception
            'DB99 FAIL: Secure stock adjustment';
    end if;

    if not exists (
        select 1
        from public.stock_movements
        where variant_id = v_variant
          and quantity_change = 10
          and stock_before = 0
          and stock_after = 10
          and performed_by = v_admin
    ) then
        raise exception
            'DB99 FAIL: Inventory audit record missing';
    end if;

    raise notice 'DB99 PASS';

    -- =================================================
    -- DB100: Checkout visibility enforcement
    -- =================================================

    -- Deactivate the category

    update public.categories
    set is_active = false
    where id = v_category;

    -- Simulate customer

    perform set_config(
        'request.jwt.claim.sub',
        v_customer::text,
        true
    );

    v_denied := false;

    begin

        perform public.process_sale(
            gen_random_uuid(),
            'online',
            jsonb_build_array(
                jsonb_build_object(
                    'variant_id', v_variant,
                    'quantity', 1
                )
            ),
            'card',
            'Alex Morgan',
            'customer@justfit.example',
            v_address,
            'standard'
        );

    exception
        when raise_exception then
            if sqlerrm =
                'Product category unavailable online'
            then
                v_denied := true;
            else
                raise;
            end if;
    end;

    if not v_denied then
        raise exception
            'DB100 FAIL: Hidden category purchase allowed';
    end if;

    -- Verify rejected sale did not change stock

    execute 'reset role';

    select stock_quantity
    into v_stock
    from public.product_variants
    where id = v_variant;

    if v_stock is distinct from 10 then
        raise exception
            'DB100 FAIL: Rejected sale deducted stock';
    end if;

    if exists (
        select 1
        from public.order_items
        where variant_id = v_variant
    ) then
        raise exception
            'DB100 FAIL: Rejected sale recorded';
    end if;

    -- Reactivate category as administrator

    perform set_config(
        'request.jwt.claim.sub',
        v_admin::text,
        true
    );

    execute 'set local role authenticated';

    update public.categories
    set is_active = true
    where id = v_category;

    -- Process legitimate online purchase

    perform set_config(
        'request.jwt.claim.sub',
        v_customer::text,
        true
    );

    v_result := public.process_sale(
        gen_random_uuid(),
        'online',
        jsonb_build_array(
            jsonb_build_object(
                'variant_id', v_variant,
                'quantity', 2
            )
        ),
        'card',
        'Alex Morgan',
        'customer@justfit.example',
        v_address,
        'standard'
    );

    if (v_result ->> 'success')::boolean
        is distinct from true

    or (v_result ->> 'subtotal')::numeric
        is distinct from 39.98 then

        raise exception
            'DB100 FAIL: Valid online transaction';
    end if;

    -- Process legitimate EPOS purchase

    perform set_config(
        'request.jwt.claim.sub',
        v_staff::text,
        true
    );

    v_result := public.process_sale(
        gen_random_uuid(),
        'epos',
        jsonb_build_array(
            jsonb_build_object(
                'variant_id', v_variant,
                'quantity', 3
            )
        ),
        'cash'
    );

    if (v_result ->> 'success')::boolean
        is distinct from true

    or (v_result ->> 'total')::numeric
        is distinct from 59.97 then

        raise exception
            'DB100 FAIL: Valid EPOS transaction';
    end if;

    execute 'reset role';

    -- Verify shared stock

    select stock_quantity
    into v_stock
    from public.product_variants
    where id = v_variant;

    if v_stock is distinct from 5 then
        raise exception
            'DB100 FAIL: Shared stock regression';
    end if;

    if (
        select count(*)
        from public.order_items
        where variant_id = v_variant
    ) <> 2 then
        raise exception
            'DB100 FAIL: Order recording regression';
    end if;

    if (
        select count(*)
        from public.stock_movements
        where variant_id = v_variant
    ) <> 3 then
        raise exception
            'DB100 FAIL: Inventory audit regression';
    end if;

    raise notice 'DB100 PASS';

end;
$$;

select *
from (
    values
        ('DB98', 'Secure variant creation', 'PASS'),
        ('DB99', 'Stock adjustment enforcement', 'PASS'),
        ('DB100', 'Catalogue and transaction regression', 'PASS')
) as results(test_id, description, result);

rollback;
