
-- =====================================================
-- Variant generation database tests
-- =====================================================

begin;

-- Simulate an authenticated administrator.

select set_config(

    'request.jwt.claim.sub',

    (
        select id::text

        from public.profiles

        where role = 'administrator'

        order by id

        limit 1
    ),

    true

);

set local role authenticated;


do $$

declare

    v_product_id uuid;

    v_options jsonb;

    v_result jsonb;

    v_count integer;

    v_stock integer;

begin

    select id

    into strict v_product_id

    from public.products

    where slug = 'test-gym-bag';


    select jsonb_agg(

        jsonb_build_object(

            'option_id', o.id,

            'value_ids',

            (

                select jsonb_agg(ov.id)

                from public.option_values ov

                where ov.option_id = o.id

                and (

                    (
                        o.name = 'Size'

                        and ov.value in (
                            'S', 'M', 'L'
                        )
                    )

                    or

                    (
                        o.name = 'Colour'

                        and ov.value in (
                            'Black', 'Grey'
                        )
                    )

                )

            )

        )

        order by o.name

    )

    into v_options

    from public.options o

    where o.name in (
        'Size',
        'Colour'
    );


    -- DB126: Generate six variants.

    v_result :=
        public.generate_product_variants(

            v_product_id,

            v_options

        );


    if (v_result->>'created')::integer <> 6 then

        raise exception
            'DB126 FAIL: Expected six new variants';

    end if;

    raise notice
        'DB126 PASS: Six variants generated';


    -- DB127: Verify actual database count.

    select count(*)

    into v_count

    from public.product_variants

    where product_id = v_product_id;


    if v_count <> 6 then

        raise exception
            'DB127 FAIL: Incorrect variant count';

    end if;

    raise notice
        'DB127 PASS: Correct variant count';


    -- DB128: Verify zero initial stock.

    select coalesce(sum(stock_quantity), 0)

    into v_stock

    from public.product_variants

    where product_id = v_product_id;


    if v_stock <> 0 then

        raise exception
            'DB128 FAIL: Unexpected initial stock';

    end if;

    raise notice
        'DB128 PASS: All new variants have zero stock';


    -- DB129: Verify twelve option associations.

    select count(*)

    into v_count

    from public.variant_option_values

    where product_id = v_product_id;


    if v_count <> 12 then

        raise exception
            'DB129 FAIL: Incorrect option associations';

    end if;

    raise notice
        'DB129 PASS: Complete option associations';


    -- DB130: Repeat generation.

    v_result :=
        public.generate_product_variants(

            v_product_id,

            v_options

        );


    if (v_result->>'created')::integer <> 0

    or (v_result->>'skipped')::integer <> 6 then

        raise exception
            'DB130 FAIL: Duplicate generation';

    end if;

    raise notice
        'DB130 PASS: Existing combinations skipped';


    -- DB131: Verify unique SKUs.

    select count(distinct sku)

    into v_count

    from public.product_variants

    where product_id = v_product_id;


    if v_count <> 6 then

        raise exception
            'DB131 FAIL: Duplicate SKUs';

    end if;

    raise notice
        'DB131 PASS: Unique SKUs';


    -- DB132: Activate the configured product.

    update public.products

    set status = 'active'

    where id = v_product_id;


    if not exists (

        select 1

        from public.products

        where id = v_product_id

        and status = 'active'

    ) then

        raise exception
            'DB132 FAIL: Product activation failed';

    end if;

    raise notice
        'DB132 PASS: Configured product activated';

end;

$$;


-- Force deferred integrity checks before rollback.

set constraints all immediate;

rollback;
