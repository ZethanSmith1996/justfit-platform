
-- =====================================================
-- 009_inventory_management.sql
-- JustFit Platform
--
-- Secure CMS inventory adjustments
-- =====================================================

begin;

create or replace function
public.manage_variant_stock(

    p_variant_id uuid,

    p_mode text,

    p_quantity integer,

    p_expected_stock integer,

    p_reason text

)

returns jsonb

language plpgsql

security definer

set search_path = ''

as $$

declare

    v_product_id uuid;

    v_product_status text;

    v_stock_before integer;

    v_stock_after integer;

    v_calculated_stock bigint;

    v_quantity_change integer;

    v_movement_type text;

    v_movement_id uuid;

    v_reason text;

begin

    -- 1. Administrator permission check.

    if not public.is_admin() then

        raise exception
            'Administrator access required';

    end if;


    -- 2. Validate the adjustment request.

    if p_mode is null

    or p_mode not in (
        'receive',
        'remove',
        'set'
    ) then

        raise exception
            'Invalid stock adjustment mode';

    end if;


    if p_quantity is null

    or p_quantity < 0 then

        raise exception
            'Invalid adjustment quantity';

    end if;


    if p_mode in ('receive', 'remove')

    and p_quantity = 0 then

        raise exception
            'Adjustment quantity must be greater than zero';

    end if;


    if p_expected_stock is null

    or p_expected_stock < 0 then

        raise exception
            'Invalid expected stock quantity';

    end if;


    v_reason := btrim(
        coalesce(p_reason, '')
    );


    if char_length(v_reason) = 0

    or char_length(v_reason) > 500 then

        raise exception
            'A reason of 1 to 500 characters is required';

    end if;


    -- 3. Identify the parent product.

    select product_id

    into v_product_id

    from public.product_variants

    where id = p_variant_id;


    if not found then

        raise exception
            'Variant not found';

    end if;


    -- 4. Lock the product before locking its variant.
    -- This follows the existing sale-processing lock order.

    select status

    into v_product_status

    from public.products

    where id = v_product_id

    for update;


    if not found then

        raise exception
            'Product not found';

    end if;


    if v_product_status = 'archived' then

        raise exception
            'Restore archived products before adjusting stock';

    end if;


    -- 5. Lock and retrieve the current stock quantity.

    select stock_quantity

    into v_stock_before

    from public.product_variants

    where id = p_variant_id

    and product_id = v_product_id

    for update;


    if not found then

        raise exception
            'Variant not found';

    end if;


    -- 6. Prevent adjustments using stale stock information.

    if v_stock_before <> p_expected_stock then

        raise exception
            'Stock has changed. Refresh before adjusting inventory';

    end if;


    -- 7. Calculate the new stock balance.

    case p_mode

        when 'receive' then

            v_calculated_stock :=

                v_stock_before::bigint +

                p_quantity::bigint;

            v_movement_type := 'stock_received';


        when 'remove' then

            v_calculated_stock :=

                v_stock_before::bigint -

                p_quantity::bigint;

            v_movement_type := 'manual_adjustment';


        when 'set' then

            v_calculated_stock := p_quantity;

            v_movement_type := 'manual_adjustment';

    end case;


    -- 8. Prevent invalid stock balances.

    if v_calculated_stock < 0 then

        raise exception
            'Stock cannot fall below zero';

    end if;


    if v_calculated_stock > 2147483647 then

        raise exception
            'Stock exceeds the supported quantity limit';

    end if;


    v_stock_after := v_calculated_stock::integer;


    v_quantity_change :=

        v_stock_after - v_stock_before;


    if v_quantity_change = 0 then

        raise exception
            'Adjustment does not change stock';

    end if;


    -- 9. Update the central inventory.

    update public.product_variants

    set stock_quantity = v_stock_after

    where id = p_variant_id;


    -- 10. Record the movement in the audit history.

    insert into public.stock_movements (

        variant_id,

        performed_by,

        movement_type,

        quantity_change,

        stock_before,

        stock_after,

        reason

    )

    values (

        p_variant_id,

        auth.uid(),

        v_movement_type,

        v_quantity_change,

        v_stock_before,

        v_stock_after,

        v_reason

    )

    returning id into v_movement_id;


    -- 11. Return the confirmed database result.

    return jsonb_build_object(

        'success', true,

        'variant_id', p_variant_id,

        'movement_id', v_movement_id,

        'movement_type', v_movement_type,

        'stock_before', v_stock_before,

        'stock_after', v_stock_after,

        'quantity_change', v_quantity_change

    );

end;

$$;


-- =====================================================
-- Restrict function execution
-- =====================================================

revoke all on function
public.manage_variant_stock(
    uuid,
    text,
    integer,
    integer,
    text
)

from public, anon, authenticated;


grant execute on function
public.manage_variant_stock(
    uuid,
    text,
    integer,
    integer,
    text
)

to authenticated;


commit;
