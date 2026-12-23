
-- =====================================================
-- 008_variant_management.sql
-- JustFit Platform
--
-- Secure variant generation and catalogue integrity
-- =====================================================

begin;

-- -----------------------------------------------------
-- 1. Store a canonical variant combination key
-- -----------------------------------------------------

alter table public.product_variants

add column combination_key text;


update public.product_variants v

set combination_key = coalesce(

    (
        select string_agg(
            vv.option_value_id::text,
            ',' order by vv.option_value_id
        )

        from public.variant_option_values vv

        where vv.variant_id = v.id
    ),

    ''

);


alter table public.product_variants

alter column combination_key set not null;


alter table public.product_variants

add constraint unique_product_combination

unique (product_id, combination_key);


-- -----------------------------------------------------
-- 2. Validate complete variant combinations
-- -----------------------------------------------------

create or replace function
public.validate_variant_combination(
    p_variant_id uuid
)

returns void

language plpgsql

security definer

set search_path = ''

as $$

declare

    v_product_id uuid;
    v_stored_key text;
    v_actual_key text;
    v_expected_count integer;
    v_actual_count integer;

begin

    select
        product_id,
        combination_key

    into
        v_product_id,
        v_stored_key

    from public.product_variants

    where id = p_variant_id;

    if not found then
        return;
    end if;


    select count(*)

    into v_expected_count

    from public.product_options

    where product_id = v_product_id;


    select
        count(*),

        coalesce(
            string_agg(
                option_value_id::text,
                ',' order by option_value_id
            ),
            ''
        )

    into
        v_actual_count,
        v_actual_key

    from public.variant_option_values

    where variant_id = p_variant_id;


    if v_actual_count <> v_expected_count then

        raise exception
            'Variant does not contain all required options';

    end if;


    if v_stored_key <> v_actual_key then

        raise exception
            'Variant combination key is inconsistent';

    end if;

end;

$$;


revoke all on function
public.validate_variant_combination(uuid)

from public, anon, authenticated;


-- -----------------------------------------------------
-- 3. Deferred integrity triggers
--
-- Validation occurs at transaction completion,
-- allowing a variant and its values to be inserted
-- together within a single transaction.
-- -----------------------------------------------------

create or replace function
public.check_variant_integrity()

returns trigger

language plpgsql

security definer

set search_path = ''

as $$

begin

    if tg_table_name = 'product_variants' then

        if tg_op <> 'DELETE' then

            perform public.validate_variant_combination(
                new.id
            );

        end if;

    else

        if tg_op <> 'DELETE' then

            perform public.validate_variant_combination(
                new.variant_id
            );

        end if;

        if tg_op <> 'INSERT' then

            perform public.validate_variant_combination(
                old.variant_id
            );

        end if;

    end if;

    return null;

end;

$$;


create constraint trigger
validate_variant_record

after insert or update

on public.product_variants

deferrable initially deferred

for each row

execute function public.check_variant_integrity();


create constraint trigger
validate_variant_values

after insert or update or delete

on public.variant_option_values

deferrable initially deferred

for each row

execute function public.check_variant_integrity();


-- -----------------------------------------------------
-- 4. Protect existing product option structures
-- -----------------------------------------------------

create or replace function
public.protect_product_option_structure()

returns trigger

language plpgsql

security definer

set search_path = ''

as $$

declare

    v_product_id uuid;

begin

    if tg_op = 'DELETE' then

        v_product_id := old.product_id;

    else

        v_product_id := new.product_id;

    end if;


    perform 1

    from public.products

    where id = v_product_id

    for update;


    if tg_op = 'UPDATE' then

        if old.product_id = new.product_id

        and old.option_id = new.option_id then

            return new;

        end if;

        raise exception
            'Product option identities cannot be changed';

    end if;


    if exists (

        select 1

        from public.product_variants

        where product_id = v_product_id

    ) then

        raise exception
            'Option structure cannot change once variants exist';

    end if;


    if tg_op = 'DELETE' then

        return old;

    end if;

    return new;

end;

$$;


create trigger protect_product_options

before insert or update or delete

on public.product_options

for each row

execute function
public.protect_product_option_structure();


-- -----------------------------------------------------
-- 5. Require an active variant before product activation
-- -----------------------------------------------------

create or replace function
public.enforce_product_activation()

returns trigger

language plpgsql

security definer

set search_path = ''

as $$

begin

    if new.status = 'active'

    and not exists (

        select 1

        from public.product_variants

        where product_id = new.id

        and is_active = true

    ) then

        raise exception
            'An active product requires an active variant';

    end if;

    return new;

end;

$$;


create trigger enforce_active_product

before insert or update of status

on public.products

for each row

execute function
public.enforce_product_activation();


-- -----------------------------------------------------
-- 6. Prevent deactivation of the final active variant
-- -----------------------------------------------------

create or replace function
public.protect_last_active_variant()

returns trigger

language plpgsql

security definer

set search_path = ''

as $$

declare

    v_status text;

begin

    if old.is_active = true

    and new.is_active = false then

        select status

        into v_status

        from public.products

        where id = old.product_id

        for update;


        if v_status = 'active'

        and not exists (

            select 1

            from public.product_variants

            where product_id = old.product_id

            and id <> old.id

            and is_active = true

        ) then

            raise exception
                'Cannot deactivate the final active variant of an active product';

        end if;

    end if;

    return new;

end;

$$;


create trigger protect_active_variant

before update of is_active

on public.product_variants

for each row

execute function
public.protect_last_active_variant();


-- -----------------------------------------------------
-- 7. Secure automatic variant generation
--
-- Input format:
--
-- [
--   {
--     "option_id": "...",
--     "value_ids": ["...", "..."]
--   }
-- ]
--
-- An empty array generates a standard variant.
-- -----------------------------------------------------

create or replace function
public.generate_product_variants(

    p_product_id uuid,

    p_options jsonb

)

returns jsonb

language plpgsql

security definer

set search_path = ''

as $$

declare

    v_product record;

    v_option jsonb;

    v_option_id uuid;

    v_value_id uuid;

    v_option_ids uuid[] := array[]::uuid[];

    v_selected_ids uuid[];

    v_combinations jsonb := '[[]]'::jsonb;

    v_next_combinations jsonb;

    v_combination jsonb;

    v_combination_key text;

    v_variant_id uuid;

    v_sku text;

    v_created integer := 0;

    v_skipped integer := 0;

    v_order integer := 0;

begin

    -- Only administrators can generate variants.

    if not public.is_admin() then

        raise exception
            'Administrator access required';

    end if;


    -- Lock the parent product to serialise generation.

    select id, name, status

    into v_product

    from public.products

    where id = p_product_id

    for update;


    if not found then

        raise exception 'Product not found';

    end if;


    if v_product.status = 'archived' then

        raise exception
            'Restore archived products before generating variants';

    end if;


    if p_options is null

    or jsonb_typeof(p_options) <> 'array' then

        raise exception
            'Options must be supplied as an array';

    end if;


    if jsonb_array_length(p_options) > 5 then

        raise exception
            'A maximum of five options is supported';

    end if;


    -- Validate every selected option and value.

    for v_option in

        select value

        from jsonb_array_elements(p_options)

    loop

        if jsonb_typeof(v_option) <> 'object'

        or v_option->>'option_id' is null

        or jsonb_typeof(
            v_option->'value_ids'
        ) is distinct from 'array' then

            raise exception
                'Invalid option configuration';

        end if;


        v_option_id :=
            (v_option->>'option_id')::uuid;


        if v_option_id = any(v_option_ids) then

            raise exception
                'Duplicate option selection';

        end if;


        if not exists (

            select 1

            from public.options

            where id = v_option_id

        ) then

            raise exception
                'Selected option does not exist';

        end if;


        v_option_ids :=
            array_append(
                v_option_ids,
                v_option_id
            );


        select array_agg(
            distinct value::uuid
        )

        into v_selected_ids

        from jsonb_array_elements_text(
            v_option->'value_ids'
        );


        if coalesce(
            cardinality(v_selected_ids),
            0
        ) = 0 then

            raise exception
                'Select at least one value per option';

        end if;


        if exists (

            select 1

            from unnest(v_selected_ids) selected(id)

            where not exists (

                select 1

                from public.option_values ov

                where ov.id = selected.id

                and ov.option_id = v_option_id

            )

        ) then

            raise exception
                'Selected value does not belong to its option';

        end if;


        -- Limit generation to 200 combinations per request.

        if jsonb_array_length(v_combinations)

        * cardinality(v_selected_ids) > 200 then

            raise exception
                'Variant generation exceeds the 200 combination limit';

        end if;


        -- Build the Cartesian product.

        v_next_combinations := '[]'::jsonb;


        for v_combination in

            select value

            from jsonb_array_elements(v_combinations)

        loop

            foreach v_value_id

            in array v_selected_ids

            loop

                v_next_combinations :=

                    v_next_combinations ||

                    jsonb_build_array(

                        v_combination ||

                        jsonb_build_array(

                            jsonb_build_object(

                                'option_id',
                                v_option_id,

                                'value_id',
                                v_value_id

                            )

                        )

                    );

            end loop;

        end loop;


        v_combinations := v_next_combinations;

    end loop;


    -- Existing variants must retain their option structure.

    if exists (

        select 1

        from public.product_variants

        where product_id = p_product_id

    ) then

        if exists (

            select 1

            from public.product_options po

            where po.product_id = p_product_id

            and not (
                po.option_id = any(v_option_ids)
            )

        )

        or exists (

            select 1

            from unnest(v_option_ids) selected(id)

            where not exists (

                select 1

                from public.product_options po

                where po.product_id = p_product_id

                and po.option_id = selected.id

            )

        ) then

            raise exception
                'Existing variants require the original option structure';

        end if;

    else

        -- Configure the product before creating variants.

        delete from public.product_options

        where product_id = p_product_id;


        foreach v_option_id

        in array v_option_ids

        loop

            insert into public.product_options (

                product_id,

                option_id,

                sort_order

            )

            values (

                p_product_id,

                v_option_id,

                v_order

            );


            v_order := v_order + 1;

        end loop;

    end if;


    -- Generate only missing combinations.

    for v_combination in

        select value

        from jsonb_array_elements(v_combinations)

    loop

        select coalesce(

            string_agg(

                (value->>'value_id'),

                ',' order by (value->>'value_id')

            ),

            ''

        )

        into v_combination_key

        from jsonb_array_elements(v_combination);


        if exists (

            select 1

            from public.product_variants

            where product_id = p_product_id

            and combination_key = v_combination_key

        ) then

            v_skipped := v_skipped + 1;

            continue;

        end if;


        v_variant_id := gen_random_uuid();


        -- Generate a globally unique default SKU.
        -- Administrators can edit it later.

        v_sku :=

            'JF-' ||

            upper(
                replace(
                    v_variant_id::text,
                    '-',
                    ''
                )
            );


        insert into public.product_variants (

            id,

            product_id,

            sku,

            combination_key,

            is_active

        )

        values (

            v_variant_id,

            p_product_id,

            v_sku,

            v_combination_key,

            true

        );


        insert into public.variant_option_values (

            variant_id,

            product_id,

            option_id,

            option_value_id

        )

        select

            v_variant_id,

            p_product_id,

            (value->>'option_id')::uuid,

            (value->>'value_id')::uuid

        from jsonb_array_elements(v_combination);


        perform public.validate_variant_combination(
            v_variant_id
        );


        v_created := v_created + 1;

    end loop;


    return jsonb_build_object(

        'success', true,

        'created', v_created,

        'skipped', v_skipped,

        'total_combinations',
        jsonb_array_length(v_combinations)

    );

end;

$$;


-- -----------------------------------------------------
-- 8. Restrict direct variant structure changes
-- -----------------------------------------------------

revoke insert

on public.product_variants

from authenticated;


revoke insert (
    product_id,
    sku,
    barcode,
    price_override,
    is_active
)

on public.product_variants

from authenticated;


revoke insert, update, delete

on public.variant_option_values

from authenticated;


revoke insert, update, delete

on public.product_options

from authenticated;


revoke all on function
public.generate_product_variants(uuid, jsonb)

from public, anon, authenticated;


grant execute on function
public.generate_product_variants(uuid, jsonb)

to authenticated;


-- -----------------------------------------------------
-- 9. Verify all existing variants
-- -----------------------------------------------------

do $$

declare

    v_variant record;

begin

    for v_variant in

        select id

        from public.product_variants

    loop

        perform public.validate_variant_combination(
            v_variant.id
        );

    end loop;


    if exists (

        select 1

        from public.products p

        where p.status = 'active'

        and not exists (

            select 1

            from public.product_variants v

            where v.product_id = p.id

            and v.is_active = true

        )

    ) then

        raise exception
            'Existing active product has no active variants';

    end if;

end;

$$;


commit;
