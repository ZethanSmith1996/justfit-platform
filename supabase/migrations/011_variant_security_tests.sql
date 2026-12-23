
begin;

-- DB139: Customer cannot generate variants.

select set_config(

    'request.jwt.claim.sub',

    (
        select id::text

        from public.profiles

        where role = 'customer'

        order by id

        limit 1
    ),

    true

);

set local role authenticated;


do $$

declare

    v_rejected boolean := false;

begin

    begin

        perform public.generate_product_variants(

            gen_random_uuid(),

            '[]'::jsonb

        );

    exception

        when raise_exception then

            if sqlerrm <>
                'Administrator access required'
            then

                raise;

            end if;

            v_rejected := true;

    end;


    if not v_rejected then

        raise exception
            'DB139 FAIL: Customer generation allowed';

    end if;

    raise notice
        'DB139 PASS: Customer generation denied';

end;

$$;


reset role;


-- DB140: Retail staff cannot generate variants.

select set_config(

    'request.jwt.claim.sub',

    (
        select id::text

        from public.profiles

        where role = 'retail_staff'

        order by id

        limit 1
    ),

    true

);

set local role authenticated;


do $$

declare

    v_rejected boolean := false;

begin

    begin

        perform public.generate_product_variants(

            gen_random_uuid(),

            '[]'::jsonb

        );

    exception

        when raise_exception then

            if sqlerrm <>
                'Administrator access required'
            then

                raise;

            end if;

            v_rejected := true;

    end;


    if not v_rejected then

        raise exception
            'DB140 FAIL: Retail staff generation allowed';

    end if;

    raise notice
        'DB140 PASS: Retail staff generation denied';

end;

$$;


reset role;


-- DB141: Anonymous execution is prohibited.

do $$

begin

    if has_function_privilege(

        'anon',

        'public.generate_product_variants(uuid,jsonb)',

        'EXECUTE'

    ) then

        raise exception
            'DB141 FAIL: Anonymous execution allowed';

    end if;

    raise notice
        'DB141 PASS: Anonymous execution denied';

end;

$$;


-- DB142: Direct variant creation is prohibited.

do $$

begin

    if has_table_privilege(

        'authenticated',

        'public.product_variants',

        'INSERT'

    )

    or has_any_column_privilege(

        'authenticated',

        'public.product_variants',

        'INSERT'

    ) then

        raise exception
            'DB142 FAIL: Direct variant creation permitted';

    end if;

    raise notice
        'DB142 PASS: Direct variant creation prohibited';

end;

$$;


-- DB143: Direct stock changes remain prohibited.

do $$

begin

    if has_column_privilege(

        'authenticated',

        'public.product_variants',

        'stock_quantity',

        'UPDATE'

    ) then

        raise exception
            'DB143 FAIL: Direct stock updates permitted';

    end if;

    raise notice
        'DB143 PASS: Direct stock updates prohibited';

end;

$$;


-- DB144: Direct option association insertion denied.

do $$

begin

    if has_any_column_privilege(

        'authenticated',

        'public.variant_option_values',

        'INSERT'

    )

    or has_any_column_privilege(

        'authenticated',

        'public.product_options',

        'INSERT'

    ) then

        raise exception
            'DB144 FAIL: Direct association insertion permitted';

    end if;

    raise notice
        'DB144 PASS: Direct association insertion prohibited';

end;

$$;


rollback;
