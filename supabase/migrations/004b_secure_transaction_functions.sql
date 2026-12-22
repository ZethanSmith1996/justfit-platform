
-- =====================================================
-- JustFit Platform
-- Migration 004b: Secure Transaction Functions
-- =====================================================

begin;

-- =====================================================
-- 1. Secure shared sale processing function
-- =====================================================

create function public.process_sale(
    p_request_id uuid,
    p_channel text,
    p_items jsonb,
    p_payment_method text,
    p_customer_name text default null,
    p_customer_email text default null,
    p_delivery_address jsonb default null,
    p_delivery_method text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_order_id uuid;
    v_order_reference text;
    v_existing_order record;

    v_item record;
    v_product record;
    v_options jsonb;

    v_subtotal numeric(12,2) := 0;
    v_delivery_charge numeric(12,2) := 0;
    v_total numeric(12,2);
    v_unit_price numeric(10,2);

    v_customer_id uuid;
    v_staff_id uuid;
    v_status text;
    v_stock_after integer;

begin

    -- Validate request and sales channel

    if p_request_id is null then
        raise exception 'Request ID is required';
    end if;

    if p_channel is null
       or p_channel not in ('online', 'epos') then
        raise exception 'Invalid sales channel';
    end if;

    if p_channel = 'epos' then

        if not public.is_staff() then
            raise exception 'Staff access required';
        end if;

        if p_payment_method is null
           or p_payment_method not in ('cash', 'card') then
            raise exception 'Invalid EPOS payment method';
        end if;

        v_staff_id := v_user_id;
        v_customer_id := null;
        v_status := 'completed';

    else

        if p_payment_method is null
           or p_payment_method not in (
            'card', 'paypal', 'apple_pay'
        ) then
            raise exception 'Invalid online payment method';
        end if;

        v_customer_id := v_user_id;
        v_staff_id := null;
        v_status := 'received';

    end if;

    -- Prevent simultaneous duplicate requests

    perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            p_request_id::text, 0
        )
    );

    -- Check whether this request already succeeded

    select *
    into v_existing_order
    from public.orders
    where request_id = p_request_id;

    if found then

        if v_existing_order.channel
                is distinct from p_channel
           or v_existing_order.customer_id
                is distinct from v_customer_id
           or v_existing_order.staff_id
                is distinct from v_staff_id then

            raise exception 'Invalid transaction request';

        end if;

        -- Guest request IDs cannot retrieve prior orders

        if v_user_id is null then
            raise exception 'Request already processed';
        end if;

        return jsonb_build_object(
            'success', true,
            'duplicate_request', true,
            'order_id', v_existing_order.id,
            'order_reference',
                v_existing_order.order_reference,
            'total', v_existing_order.total
        );

    end if;

    -- Validate shopping basket

    if p_items is null
       or jsonb_typeof(p_items) <> 'array' then

        raise exception 'Invalid basket format';

    end if;

    if jsonb_array_length(p_items) = 0 then
        raise exception 'Basket is empty';
    end if;

    if jsonb_array_length(p_items) > 100 then
        raise exception 'Too many basket items';
    end if;

    -- Validate each submitted item

    for v_item in
        select *
        from jsonb_to_recordset(p_items)
        as x(variant_id uuid, quantity integer)
    loop

        if v_item.variant_id is null
           or v_item.quantity is null
           or v_item.quantity < 1
           or v_item.quantity > 1000 then

            raise exception 'Invalid basket item';

        end if;

    end loop;

    -- Validate online delivery information

    if p_channel = 'online' then

        if nullif(trim(p_customer_name), '') is null
           or nullif(trim(p_customer_email), '') is null then

            raise exception 'Customer details are required';

        end if;

        if p_delivery_address is null
           or jsonb_typeof(p_delivery_address) <> 'object' then

            raise exception 'Delivery address is required';

        end if;

        if nullif(trim(
            p_delivery_address ->> 'address_line_1'
        ), '') is null

        or nullif(trim(
            p_delivery_address ->> 'town'
        ), '') is null

        or nullif(trim(
            p_delivery_address ->> 'postcode'
        ), '') is null then

            raise exception 'Incomplete delivery address';

        end if;

        if p_delivery_method is null
           or p_delivery_method not in (
            'standard', 'express'
        ) then

            raise exception 'Invalid delivery method';

        end if;

    end if;

    -- Lock products in a consistent order

    perform p.id
    from public.products p
    where p.id in (
        select pv.product_id
        from public.product_variants pv
        where pv.id in (
            select x.variant_id
            from jsonb_to_recordset(p_items)
            as x(variant_id uuid, quantity integer)
        )
    )
    order by p.id
    for update;

    -- Validate and lock variants
    -- Duplicate variant entries are combined

    for v_item in

        select
            x.variant_id,
            sum(x.quantity)::integer as quantity

        from jsonb_to_recordset(p_items)
        as x(variant_id uuid, quantity integer)

        group by x.variant_id
        order by x.variant_id

    loop

        if v_item.quantity > 1000 then
            raise exception 'Invalid combined quantity';
        end if;

        select
            pv.id as variant_id,
            pv.product_id,
            pv.sku,
            pv.stock_quantity,
            pv.is_active,
            pv.price_override,
            p.name as product_name,
            p.base_price,
            p.status,
            p.website_visible,
            p.epos_visible

        into v_product

        from public.product_variants pv
        join public.products p
            on p.id = pv.product_id

        where pv.id = v_item.variant_id

        for update of pv;

        if not found then
            raise exception 'Product variant not found';
        end if;

        if v_product.status <> 'active'
           or not v_product.is_active then

            raise exception 'Product unavailable';

        end if;

        if p_channel = 'online'
           and not v_product.website_visible then

            raise exception 'Product unavailable online';

        end if;

        if p_channel = 'epos'
           and not v_product.epos_visible then

            raise exception 'Product unavailable in store';

        end if;

        if v_product.stock_quantity < v_item.quantity then

            raise exception 'Insufficient stock for SKU %',
                v_product.sku;

        end if;

        -- Prices originate from the database

        v_unit_price := coalesce(
            v_product.price_override,
            v_product.base_price
        );

        v_subtotal := v_subtotal
            + (v_unit_price * v_item.quantity);

    end loop;

    -- Calculate delivery charges
    -- Temporary defaults until Migration 005

    if p_channel = 'online' then

        if p_delivery_method = 'express' then
            v_delivery_charge := 5.99;

        elsif v_subtotal >= 50 then
            v_delivery_charge := 0;

        else
            v_delivery_charge := 3.99;

        end if;

    else

        v_delivery_charge := 0;

    end if;

    -- Create order

    insert into public.orders (
        request_id,
        customer_id,
        staff_id,
        channel,
        status,
        customer_name,
        customer_email,
        delivery_address,
        delivery_method,
        subtotal,
        delivery_charge,
        payment_method
    )
    values (
        p_request_id,
        v_customer_id,
        v_staff_id,
        p_channel,
        v_status,

        case when p_channel = 'online'
            then p_customer_name else null end,

        case when p_channel = 'online'
            then p_customer_email else null end,

        case when p_channel = 'online'
            then p_delivery_address else null end,

        case when p_channel = 'online'
            then p_delivery_method else null end,

        v_subtotal,
        v_delivery_charge,
        p_payment_method
    )
    returning id, order_reference, total
    into v_order_id, v_order_reference, v_total;

    -- Record items and deduct stock

    for v_item in

        select
            x.variant_id,
            sum(x.quantity)::integer as quantity

        from jsonb_to_recordset(p_items)
        as x(variant_id uuid, quantity integer)

        group by x.variant_id
        order by x.variant_id

    loop

        select
            pv.id as variant_id,
            pv.product_id,
            pv.sku,
            pv.stock_quantity,
            pv.price_override,
            p.name as product_name,
            p.base_price

        into strict v_product

        from public.product_variants pv
        join public.products p
            on p.id = pv.product_id

        where pv.id = v_item.variant_id;

        v_unit_price := coalesce(
            v_product.price_override,
            v_product.base_price
        );

        -- Preserve selected options in order history

        select coalesce(
            jsonb_object_agg(o.name, ov.value),
            '{}'::jsonb
        )
        into v_options

        from public.variant_option_values vov

        join public.options o
            on o.id = vov.option_id

        join public.option_values ov
            on ov.id = vov.option_value_id

        where vov.variant_id = v_item.variant_id;

        insert into public.order_items (
            order_id,
            product_id,
            variant_id,
            product_name,
            sku,
            selected_options,
            unit_price,
            quantity
        )
        values (
            v_order_id,
            v_product.product_id,
            v_item.variant_id,
            v_product.product_name,
            v_product.sku,
            v_options,
            v_unit_price,
            v_item.quantity
        );

        -- Deduct shared stock

        update public.product_variants

        set stock_quantity =
            stock_quantity - v_item.quantity

        where id = v_item.variant_id

        returning stock_quantity
        into v_stock_after;

        -- Record inventory movement

        insert into public.stock_movements (
            variant_id,
            order_id,
            performed_by,
            movement_type,
            quantity_change,
            stock_before,
            stock_after,
            reason
        )
        values (
            v_item.variant_id,
            v_order_id,
            v_user_id,

            case
                when p_channel = 'online'
                    then 'online_sale'
                else 'epos_sale'
            end,

            -v_item.quantity,
            v_product.stock_quantity,
            v_stock_after,
            v_order_reference
        );

    end loop;

    -- Return transaction confirmation

    return jsonb_build_object(
        'success', true,
        'duplicate_request', false,
        'order_id', v_order_id,
        'order_reference', v_order_reference,
        'subtotal', v_subtotal,
        'delivery_charge', v_delivery_charge,
        'total', v_total
    );

end;
$$;

-- =====================================================
-- 2. Authorised manual stock adjustment
-- =====================================================

create function public.adjust_stock(
    p_variant_id uuid,
    p_quantity_change integer,
    p_reason text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_stock_before integer;
    v_stock_after integer;
begin

    if not public.is_admin() then
        raise exception 'Administrator access required';
    end if;

    if p_quantity_change is null
       or p_quantity_change = 0 then

        raise exception 'Invalid stock adjustment';

    end if;

    if nullif(trim(p_reason), '') is null then
        raise exception 'Adjustment reason is required';
    end if;

    select stock_quantity
    into v_stock_before
    from public.product_variants
    where id = p_variant_id
    for update;

    if not found then
        raise exception 'Product variant not found';
    end if;

    v_stock_after :=
        v_stock_before + p_quantity_change;

    if v_stock_after < 0 then
        raise exception 'Stock cannot become negative';
    end if;

    update public.product_variants
    set stock_quantity = v_stock_after
    where id = p_variant_id;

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
        'manual_adjustment',
        p_quantity_change,
        v_stock_before,
        v_stock_after,
        p_reason
    );

    return v_stock_after;

end;
$$;

-- =====================================================
-- 3. Order fulfilment management
-- =====================================================

create function public.update_order_status(
    p_order_id uuid,
    p_new_status text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_order record;
begin

    if not public.is_staff() then
        raise exception 'Staff access required';
    end if;

    if p_new_status is null
       or p_new_status not in (
        'received',
        'processing',
        'dispatched',
        'completed'
    ) then

        raise exception 'Invalid order status';

    end if;

    select channel, status
    into v_order
    from public.orders
    where id = p_order_id
    for update;

    if not found then
        raise exception 'Order not found';
    end if;

    if v_order.channel = 'epos' then
        raise exception 'EPOS orders are already completed';
    end if;

    -- Allow repeated requests without further changes

    if v_order.status = p_new_status then
        return p_new_status;
    end if;

    -- Enforce sequential fulfilment stages

    if not (
        (v_order.status = 'received'
            and p_new_status = 'processing')

        or

        (v_order.status = 'processing'
            and p_new_status = 'dispatched')

        or

        (v_order.status = 'dispatched'
            and p_new_status = 'completed')
    ) then

        raise exception 'Invalid order status transition';

    end if;

    update public.orders
    set status = p_new_status
    where id = p_order_id;

    return p_new_status;

end;
$$;

-- =====================================================
-- 4. Restrict direct catalogue modifications
-- =====================================================

revoke insert, update, delete, truncate
on public.product_variants
from public, anon, authenticated;

-- =====================================================
-- 5. Function execution permissions
-- =====================================================

revoke all on function public.process_sale(
    uuid, text, jsonb, text,
    text, text, jsonb, text
)
from public, anon, authenticated;

revoke all on function public.adjust_stock(
    uuid, integer, text
)
from public, anon, authenticated;

revoke all on function public.update_order_status(
    uuid, text
)
from public, anon, authenticated;

-- Guests and registered users can initiate sales.
-- EPOS access is separately checked inside the function.

grant execute on function public.process_sale(
    uuid, text, jsonb, text,
    text, text, jsonb, text
)
to anon, authenticated;

-- Internal role checks restrict these functions
-- to the appropriate authorised staff.

grant execute on function public.adjust_stock(
    uuid, integer, text
)
to authenticated;

grant execute on function public.update_order_status(
    uuid, text
)
to authenticated;

commit;
