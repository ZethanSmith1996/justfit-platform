
begin;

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

    v_variant_id uuid;

    v_result jsonb;

    v_rejected boolean;

begin

    -- Create an isolated temporary product.

    insert into public.products (

        name,

        slug,

        base_price,

        status

    )

    values (

        'DB Standard Variant Test',

        'db-standard-variant-test',

        10.00,

        'draft'

    )

    returning id into v_product_id;


    -- DB133: Reject activation without variants.

    v_rejected := false;

    begin

        update public.products

        set status = 'active'

        where id = v_product_id;

    exception

        when raise_exception then

            if sqlerrm <>
                'An active product requires an active variant'
            then

                raise;

            end if;

            v_rejected := true;

    end;


    if not v_rejected then

        raise exception
            'DB133 FAIL: Empty product activated';

    end if;

    raise notice
        'DB133 PASS: Activation correctly rejected';


    -- DB134: Generate a standard variant.

    v_result :=
        public.generate_product_variants(

            v_product_id,

            '[]'::jsonb

        );


    if (v_result->>'created')::integer <> 1 then

        raise exception
            'DB134 FAIL: Standard variant not created';

    end if;

    raise notice
        'DB134 PASS: Standard variant generated';


    select id

    into strict v_variant_id

    from public.product_variants

    where product_id = v_product_id;


    -- DB135: Standard variant cannot be duplicated.

    v_result :=
        public.generate_product_variants(

            v_product_id,

            '[]'::jsonb

        );


    if (v_result->>'created')::integer <> 0

    or (v_result->>'skipped')::integer <> 1 then

        raise exception
            'DB135 FAIL: Duplicate standard variant';

    end if;

    raise notice
        'DB135 PASS: Standard variant remains unique';


    -- Activate the product.

    update public.products

    set status = 'active'

    where id = v_product_id;


    -- DB136: Protect the final active variant.

    v_rejected := false;

    begin

        update public.product_variants

        set is_active = false

        where id = v_variant_id;

    exception

        when raise_exception then

            if sqlerrm <>
                'Cannot deactivate the final active variant of an active product'
            then

                raise;

            end if;

            v_rejected := true;

    end;


    if not v_rejected then

        raise exception
            'DB136 FAIL: Final active variant disabled';

    end if;

    raise notice
        'DB136 PASS: Final active variant protected';


    -- DB137: Draft products may deactivate variants.

    update public.products

    set status = 'draft'

    where id = v_product_id;


    update public.product_variants

    set is_active = false

    where id = v_variant_id;


    if exists (

        select 1

        from public.product_variants

        where id = v_variant_id

        and is_active = true

    ) then

        raise exception
            'DB137 FAIL: Draft variant not deactivated';

    end if;

    raise notice
        'DB137 PASS: Draft variant deactivation allowed';


    -- DB138: Restore variant and activate product.

    update public.product_variants

    set is_active = true

    where id = v_variant_id;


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
            'DB138 FAIL: Reactivation failed';

    end if;

    raise notice
        'DB138 PASS: Product reactivation successful';

end;

$$;

set constraints all immediate;

rollback;
