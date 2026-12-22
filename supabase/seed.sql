
-- =====================================================
-- JustFit Platform
-- Demonstration Catalogue Seed
-- =====================================================

begin;

-- =====================================================
-- 1. Prevent accidental duplicate seeding
-- =====================================================

do $$
begin
    if exists (
        select 1
        from public.products
        where slug in (
            'performance-t-shirt',
            'training-shorts',
            'training-leggings',
            'training-hoodie',
            'justfit-water-bottle',
            'resistance-bands'
        )
    ) then
        raise exception
            'Demonstration catalogue already exists';
    end if;
end;
$$;

-- =====================================================
-- 2. Product categories
-- =====================================================

insert into public.categories (
    name, slug, description, sort_order
)
values
    (
        'Men',
        'men',
        'Performance clothing for men.',
        1
    ),
    (
        'Women',
        'women',
        'Performance clothing for women.',
        2
    ),
    (
        'Accessories',
        'accessories',
        'Essential accessories for every workout.',
        3
    );

-- =====================================================
-- 3. Configurable product options
-- =====================================================

insert into public.options (
    name, display_type
)
values
    ('Size', 'button'),
    ('Colour', 'swatch'),
    ('Capacity', 'button'),
    ('Resistance', 'button');

-- =====================================================
-- 4. Option values
-- =====================================================

insert into public.option_values (
    option_id, value, colour_hex, sort_order
)
select
    o.id,
    v.value,
    v.colour_hex,
    v.sort_order
from (
    values
        ('Size', 'XS', null, 1),
        ('Size', 'S', null, 2),
        ('Size', 'M', null, 3),
        ('Size', 'L', null, 4),
        ('Size', 'XL', null, 5),

        ('Colour', 'Black', '#171717', 1),
        ('Colour', 'White', '#FFFFFF', 2),
        ('Colour', 'Grey', '#999999', 3),
        ('Colour', 'Navy', '#24334D', 4),
        ('Colour', 'Lime', '#C4F238', 5),

        ('Capacity', '500ml', null, 1),
        ('Capacity', '750ml', null, 2),
        ('Capacity', '1L', null, 3),

        ('Resistance', 'Light', null, 1),
        ('Resistance', 'Medium', null, 2),
        ('Resistance', 'Heavy', null, 3)

) as v (
    option_name,
    value,
    colour_hex,
    sort_order
)
join public.options o
    on o.name = v.option_name;

-- =====================================================
-- 5. Demonstration products
-- =====================================================

insert into public.products (
    category_id,
    name,
    slug,
    description,
    base_price,
    status,
    website_visible,
    epos_visible,
    is_featured
)
select
    c.id,
    p.name,
    p.slug,
    p.description,
    p.price,
    'active',
    true,
    true,
    p.featured
from (
    values
        (
            'men',
            'Performance T-Shirt',
            'performance-t-shirt',
            'A lightweight training T-shirt designed for everyday workouts and active lifestyles.',
            19.99,
            true
        ),
        (
            'men',
            'Training Shorts',
            'training-shorts',
            'Versatile training shorts designed for comfort and freedom of movement.',
            24.99,
            true
        ),
        (
            'women',
            'Training Leggings',
            'training-leggings',
            'Comfortable training leggings for gym sessions and everyday activewear.',
            29.99,
            true
        ),
        (
            'men',
            'Training Hoodie',
            'training-hoodie',
            'A comfortable training hoodie for warm-ups, recovery and everyday wear.',
            39.99,
            true
        ),
        (
            'accessories',
            'JustFit Water Bottle',
            'justfit-water-bottle',
            'A reusable water bottle available in multiple capacities and colours.',
            12.99,
            false
        ),
        (
            'accessories',
            'Resistance Bands',
            'resistance-bands',
            'Versatile resistance bands available in three resistance levels.',
            9.99,
            false
        )
) as p (
    category_slug,
    name,
    slug,
    description,
    price,
    featured
)
join public.categories c
    on c.slug = p.category_slug;

-- =====================================================
-- 6. Associate options with products
-- =====================================================

insert into public.product_options (
    product_id,
    option_id,
    sort_order
)
select
    p.id,
    o.id,
    v.sort_order
from (
    values
        ('performance-t-shirt', 'Size', 1),
        ('performance-t-shirt', 'Colour', 2),

        ('training-shorts', 'Size', 1),
        ('training-shorts', 'Colour', 2),

        ('training-leggings', 'Size', 1),
        ('training-leggings', 'Colour', 2),

        ('training-hoodie', 'Size', 1),
        ('training-hoodie', 'Colour', 2),

        ('justfit-water-bottle', 'Capacity', 1),
        ('justfit-water-bottle', 'Colour', 2),

        ('resistance-bands', 'Resistance', 1)

) as v (
    product_slug,
    option_name,
    sort_order
)
join public.products p
    on p.slug = v.product_slug
join public.options o
    on o.name = v.option_name;

-- =====================================================
-- 7. Generate product variants
-- =====================================================

do $$
declare
    v_config record;
    v_product_id uuid;
    v_variant_id uuid;

    v_first text;
    v_second text;
    v_sku text;
    v_stock integer;
    v_index integer := 0;

begin

    for v_config in

        select *
        from (
            values
                (
                    'performance-t-shirt',
                    'JF-TS',
                    'Size',
                    array['XS','S','M','L','XL'],
                    'Colour',
                    array['Black','White','Grey']
                ),
                (
                    'training-shorts',
                    'JF-SH',
                    'Size',
                    array['S','M','L','XL'],
                    'Colour',
                    array['Black','Navy']
                ),
                (
                    'training-leggings',
                    'JF-LG',
                    'Size',
                    array['XS','S','M','L','XL'],
                    'Colour',
                    array['Black','Grey']
                ),
                (
                    'training-hoodie',
                    'JF-HD',
                    'Size',
                    array['S','M','L','XL'],
                    'Colour',
                    array['Black','Grey','Navy']
                ),
                (
                    'justfit-water-bottle',
                    'JF-WB',
                    'Capacity',
                    array['500ml','750ml','1L'],
                    'Colour',
                    array['Black','Lime']
                ),
                (
                    'resistance-bands',
                    'JF-RB',
                    'Resistance',
                    array['Light','Medium','Heavy'],
                    null,
                    array['']
                )
        ) as config (
            product_slug,
            sku_prefix,
            first_option,
            first_values,
            second_option,
            second_values
        )

    loop

        select id
        into strict v_product_id
        from public.products
        where slug = v_config.product_slug;

        foreach v_first in array
            v_config.first_values

        loop

            foreach v_second in array
                v_config.second_values

            loop

                v_index := v_index + 1;

                v_sku :=
                    v_config.sku_prefix
                    || '-'
                    || upper(v_first);

                if v_second <> '' then

                    v_sku :=
                        v_sku
                        || '-'
                        || upper(v_second);

                end if;

                -- Predictable demonstration inventory:
                -- normal, low and out-of-stock variants.

                v_stock := case
                    when v_index % 9 = 0 then 0
                    when v_index % 5 = 0 then 3
                    else 10 + (v_index % 16)
                end;

                insert into public.product_variants (
                    product_id,
                    sku,
                    stock_quantity,
                    is_active
                )
                values (
                    v_product_id,
                    v_sku,
                    v_stock,
                    true
                )
                returning id into v_variant_id;

                -- First option association

                insert into public.variant_option_values (
                    variant_id,
                    product_id,
                    option_id,
                    option_value_id
                )
                select
                    v_variant_id,
                    v_product_id,
                    o.id,
                    ov.id
                from public.options o
                join public.option_values ov
                    on ov.option_id = o.id
                where o.name = v_config.first_option
                  and ov.value = v_first;

                -- Second option association

                if v_config.second_option
                    is not null then

                    insert into public.variant_option_values (
                        variant_id,
                        product_id,
                        option_id,
                        option_value_id
                    )
                    select
                        v_variant_id,
                        v_product_id,
                        o.id,
                        ov.id
                    from public.options o
                    join public.option_values ov
                        on ov.option_id = o.id
                    where o.name = v_config.second_option
                      and ov.value = v_second;

                end if;

                -- Initial inventory audit record

                if v_stock > 0 then

                    insert into public.stock_movements (
                        variant_id,
                        movement_type,
                        quantity_change,
                        stock_before,
                        stock_after,
                        reason
                    )
                    values (
                        v_variant_id,
                        'initial_stock',
                        v_stock,
                        0,
                        v_stock,
                        'Demonstration catalogue seed'
                    );

                end if;

            end loop;

        end loop;

    end loop;

end;
$$;

-- =====================================================
-- 8. Configure homepage featured products
-- =====================================================

update public.website_content
set
    draft_content = jsonb_set(
        draft_content,
        '{product_ids}',
        (
            select jsonb_agg(id order by base_price)
            from public.products
            where is_featured = true
        ),
        true
    ),
    published_content = jsonb_set(
        coalesce(published_content, '{}'::jsonb),
        '{product_ids}',
        (
            select jsonb_agg(id order by base_price)
            from public.products
            where is_featured = true
        ),
        true
    ),
    published_at = now()
where content_key = 'homepage_featured';

-- =====================================================
-- 9. Configure homepage category shortcuts
-- =====================================================

update public.website_content
set
    draft_content = jsonb_set(
        draft_content,
        '{category_ids}',
        (
            select jsonb_agg(id order by sort_order)
            from public.categories
            where is_active = true
        ),
        true
    ),
    published_content = jsonb_set(
        coalesce(published_content, '{}'::jsonb),
        '{category_ids}',
        (
            select jsonb_agg(id order by sort_order)
            from public.categories
            where is_active = true
        ),
        true
    ),
    published_at = now()
where content_key = 'homepage_categories';

commit;
