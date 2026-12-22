
-- =====================================================
-- JustFit Platform
-- Migration 006b: Checkout Visibility Enforcement
-- =====================================================

begin;

do $migration$
declare
    v_definition text;

    v_original text := $original$
        -- Prices originate from the database
$original$;

    v_replacement text := $replacement$
        -- Enforce active category for online purchases

        if p_channel = 'online' and exists (
            select 1
            from public.products p
            join public.categories c
                on c.id = p.category_id
            where p.id = v_product.product_id
              and c.is_active = false
        ) then
            raise exception 'Product category unavailable online';
        end if;

        -- Prices originate from the database
$replacement$;

begin

    select pg_get_functiondef(
        'public.process_sale(uuid,text,jsonb,text,text,text,jsonb,text)'
        ::regprocedure
    )
    into v_definition;

    -- Ensure exactly one matching insertion point exists

    if (
        length(v_definition)
        - length(replace(
            v_definition, v_original, ''
        ))
    ) <> length(v_original) then

        raise exception
            'Unexpected checkout function definition. Migration cancelled.';

    end if;

    execute replace(
        v_definition,
        v_original,
        v_replacement
    );

end;
$migration$;

commit;
