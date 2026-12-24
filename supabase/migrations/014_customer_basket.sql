BEGIN;

-- Replace a customer's basket atomically, rejecting stale edits.
CREATE OR REPLACE FUNCTION public.save_customer_basket(
    p_expected jsonb,
    p_items jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_user uuid := auth.uid();
    v_basket uuid;
    v_current jsonb;
BEGIN
    IF v_user IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.profiles WHERE id = v_user AND role = 'customer'
    ) THEN
        RAISE EXCEPTION 'Customer account required';
    END IF;
    IF jsonb_typeof(p_items) IS DISTINCT FROM 'array'
        OR jsonb_array_length(p_items) > 100 THEN
        RAISE EXCEPTION 'Invalid basket';
    END IF;
    INSERT INTO public.baskets (user_id) VALUES (v_user)
    ON CONFLICT (user_id) DO NOTHING;
    SELECT id INTO v_basket FROM public.baskets
    WHERE user_id = v_user FOR UPDATE;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'variant_id', variant_id, 'quantity', quantity
    ) ORDER BY variant_id), '[]'::jsonb)
    INTO v_current FROM public.basket_items WHERE basket_id = v_basket;
    IF v_current IS DISTINCT FROM p_expected THEN
        RAISE EXCEPTION 'Basket changed on another device. Refresh and retry.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_to_recordset(p_items) AS x(variant_id uuid, quantity integer)
        WHERE x.quantity IS NULL OR x.quantity NOT BETWEEN 1 AND 1000
            OR x.variant_id IS NULL
    ) THEN
        RAISE EXCEPTION 'Invalid basket quantity';
    END IF;
    DELETE FROM public.basket_items WHERE basket_id = v_basket;
    INSERT INTO public.basket_items (basket_id, variant_id, quantity)
    SELECT v_basket, x.variant_id, x.quantity
    FROM jsonb_to_recordset(p_items) AS x(variant_id uuid, quantity integer);
END;
$$;
REVOKE ALL ON FUNCTION public.save_customer_basket(jsonb,jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_customer_basket(jsonb,jsonb) TO authenticated;

-- Set a single default address in one transaction.
CREATE OR REPLACE FUNCTION public.set_default_address(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM 1 FROM public.profiles WHERE id = auth.uid() FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM public.addresses WHERE id = p_id AND user_id = auth.uid()) THEN
        RAISE EXCEPTION 'Address not found';
    END IF;
    UPDATE public.addresses SET is_default = false WHERE user_id = auth.uid() AND is_default;
    UPDATE public.addresses SET is_default = true WHERE id = p_id AND user_id = auth.uid();
END;
$$;
REVOKE ALL ON FUNCTION public.set_default_address(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_default_address(uuid) TO authenticated;
COMMIT;
