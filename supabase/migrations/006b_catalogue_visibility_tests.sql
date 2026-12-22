
-- =====================================================
-- JustFit Platform
-- Migration 006: Catalogue Visibility Tests
-- DB85 - DB91
-- =====================================================

begin;

do $$
declare

    v_admin uuid;
    v_customer uuid;
    v_staff uuid;

    v_active_category uuid;
    v_inactive_category uuid;

    v_website uuid;
    v_shared uuid;
    v_epos uuid;
    v_draft uuid;
    v_archived uuid;
    v_hidden_category uuid;

    v_test_ids uuid[];
    v_visible_ids uuid[];

begin

    -- Retrieve existing test accounts

    select id into strict v_admin
    from auth.users
    where email = 'admin@justfit.example';

    select id into strict v_customer
    from auth.users
    where email = 'customer@justfit.example';

    select id into strict v_staff
    from auth.users
    where email = 'staff@justfit.example';

    -- Create temporary categories

    insert into public.categories (
        name, slug, is_active
    )
    values (
        'DB006 Active Category',
        'db006-active-category',
        true
    )
    returning id into v_active_category;

    insert into public.categories (
        name, slug, is_active
    )
    values (
        'DB006 Inactive Category',
        'db006-inactive-category',
        false
    )
    returning id into v_inactive_category;

    -- Create website-only product

    insert into public.products (
        category_id, name, slug, base_price,
        status, website_visible, epos_visible
    )
    values (
        v_active_category,
        'DB006 Website Product',
        'db006-website',
        19.99, 'active', true, false
    )
    returning id into v_website;

    -- Create shared product

    insert into public.products (
        category_id, name, slug, base_price,
        status, website_visible, epos_visible
    )
    values (
        v_active_category,
        'DB006 Shared Product',
        'db006-shared',
        24.99, 'active', true, true
    )
    returning id into v_shared;

    -- Create EPOS-only product

    insert into public.products (
        category_id, name, slug, base_price,
        status, website_visible, epos_visible
    )
    values (
        v_active_category,
        'DB006 EPOS Product',
        'db006-epos',
        29.99, 'active', false, true
    )
    returning id into v_epos;

    -- Create draft product

    insert into public.products (
        category_id, name, slug, base_price,
        status, website_visible, epos_visible
    )
    values (
        v_active_category,
        'DB006 Draft Product',
        'db006-draft',
        19.99, 'draft', true, true
    )
    returning id into v_draft;

    -- Create archived product

    insert into public.products (
        category_id, name, slug, base_price,
        status, website_visible, epos_visible
    )
    values (
        v_active_category,
        'DB006 Archived Product',
        'db006-archived',
        19.99, 'archived', true, true
    )
    returning id into v_archived;

    -- Create product in inactive category

    insert into public.products (
        category_id, name, slug, base_price,
        status, website_visible, epos_visible
    )
    values (
        v_inactive_category,
        'DB006 Hidden Category Product',
        'db006-hidden-category',
        19.99, 'active', true, false
    )
    returning id into v_hidden_category;

    v_test_ids := array[
        v_website,
        v_shared,
        v_epos,
        v_draft,
        v_archived,
        v_hidden_category
    ];

    -- =================================================
    -- Guest access
    -- =================================================

    perform set_config(
        'request.jwt.claim.sub', '', true
    );

    perform set_config(
        'request.jwt.claims', '{}', true
    );

    execute 'set local role anon';

    select coalesce(
        array_agg(id), array[]::uuid[]
    )
    into v_visible_ids
    from public.products
    where id = any(v_test_ids);

    -- DB85: Public product access

    if not (
        v_website = any(v_visible_ids)
        and v_shared = any(v_visible_ids)
    ) then
        raise exception
            'DB85 FAIL: Public products unavailable';
    end if;

    raise notice 'DB85 PASS: Public product access';

    -- DB86: Draft protection

    if v_draft = any(v_visible_ids) then
        raise exception
            'DB86 FAIL: Draft product exposed';
    end if;

    raise notice 'DB86 PASS: Draft protection';

    -- DB87: Archived protection

    if v_archived = any(v_visible_ids) then
        raise exception
            'DB87 FAIL: Archived product exposed';
    end if;

    raise notice 'DB87 PASS: Archived protection';

    -- DB88: EPOS-only protection

    if v_epos = any(v_visible_ids) then
        raise exception
            'DB88 FAIL: EPOS-only product exposed';
    end if;

    raise notice 'DB88 PASS: EPOS-only protection';

    -- DB89: Inactive category protection

    if v_hidden_category = any(v_visible_ids)
       or exists (
           select 1
           from public.categories
           where id = v_inactive_category
       )
       or not exists (
           select 1
           from public.categories
           where id = v_active_category
       )
    then
        raise exception
            'DB89 FAIL: Incorrect category visibility';
    end if;

    raise notice 'DB89 PASS: Category protection';

    execute 'reset role';

    -- =================================================
    -- Registered customer access
    -- =================================================

    perform set_config(
        'request.jwt.claim.sub',
        v_customer::text,
        true
    );

    execute 'set local role authenticated';

    select coalesce(
        array_agg(id), array[]::uuid[]
    )
    into v_visible_ids
    from public.products
    where id = any(v_test_ids);

    if not (
        v_visible_ids @> array[v_website, v_shared]
        and cardinality(v_visible_ids) = 2
    ) then
        raise exception
            'DB85-89 FAIL: Customer visibility incorrect';
    end if;

    raise notice 'Customer visibility PASS';

    -- =================================================
    -- Retail staff access
    -- =================================================

    perform set_config(
        'request.jwt.claim.sub',
        v_staff::text,
        true
    );

    select coalesce(
        array_agg(id), array[]::uuid[]
    )
    into v_visible_ids
    from public.products
    where id = any(v_test_ids);

    if not (
        v_visible_ids @> array[
            v_website, v_shared, v_epos
        ]
        and cardinality(v_visible_ids) = 3
    ) then
        raise exception
            'DB90 FAIL: Incorrect staff visibility';
    end if;

    raise notice 'DB90 PASS: Retail staff access';

    -- =================================================
    -- Administrator access
    -- =================================================

    perform set_config(
        'request.jwt.claim.sub',
        v_admin::text,
        true
    );

    select coalesce(
        array_agg(id), array[]::uuid[]
    )
    into v_visible_ids
    from public.products
    where id = any(v_test_ids);

    if not (
        v_visible_ids @> v_test_ids
        and cardinality(v_visible_ids) = 6
    ) then
        raise exception
            'DB91 FAIL: Incorrect administrator access';
    end if;

    raise notice 'DB91 PASS: Administrator access';

    execute 'reset role';

end;
$$;

-- Display successful test results

select *
from (
    values
        ('DB85', 'Public active product access', 'PASS'),
        ('DB86', 'Draft product protection', 'PASS'),
        ('DB87', 'Archived product protection', 'PASS'),
        ('DB88', 'EPOS-only product protection', 'PASS'),
        ('DB89', 'Inactive category protection', 'PASS'),
        ('DB90', 'Retail staff catalogue access', 'PASS'),
        ('DB91', 'Administrator full catalogue access', 'PASS')
) as results(test_id, description, result);

-- Remove all temporary test records

rollback;
