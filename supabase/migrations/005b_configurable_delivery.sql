
-- =====================================================
-- JustFit Platform
-- Migration 005b: Configurable Delivery Calculation
-- =====================================================

begin;

create function public.calculate_delivery_charge(
    p_subtotal numeric,
    p_delivery_method text
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare

    v_settings public.business_settings%rowtype;

begin

    if p_subtotal is null or p_subtotal < 0 then
        raise exception 'Invalid order subtotal';
    end if;

    if p_delivery_method is null
       or p_delivery_method not in ('standard', 'express') then

        raise exception 'Invalid delivery method';

    end if;

    select *
    into v_settings
    from public.business_settings
    where id = 1;

    if not found then
        raise exception 'Business settings unavailable';
    end if;

    if p_delivery_method = 'express' then

        return v_settings.express_delivery_charge;

    elsif p_subtotal >= v_settings.free_delivery_threshold then

        return 0;

    else

        return v_settings.standard_delivery_charge;

    end if;

end;
$$;

revoke all on function public.calculate_delivery_charge(
    numeric, text
)
from public, anon, authenticated;

grant execute on function public.calculate_delivery_charge(
    numeric, text
)
to anon, authenticated;

commit;
