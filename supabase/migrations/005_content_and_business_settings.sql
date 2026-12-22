
-- =====================================================
-- JustFit Platform
-- Migration 005: Content and Business Settings
-- =====================================================

begin;

-- =====================================================
-- 1. Website content
-- =====================================================

create table public.website_content (

    id uuid primary key default gen_random_uuid(),

    content_key text not null unique,

    page_key text not null,

    section_type text not null,

    display_name text not null,

    draft_content jsonb not null default '{}'::jsonb,

    published_content jsonb,

    draft_visible boolean not null default true,

    published_visible boolean not null default false,

    sort_order integer not null default 0,

    updated_by uuid
        references public.profiles(id)
        on delete set null,

    published_by uuid
        references public.profiles(id)
        on delete set null,

    published_at timestamptz,

    created_at timestamptz not null default now(),

    updated_at timestamptz not null default now(),

    check (
        jsonb_typeof(draft_content) = 'object'
    ),

    check (
        published_content is null
        or jsonb_typeof(published_content) = 'object'
    ),

    check (
        not published_visible
        or published_content is not null
    ),

    check (sort_order >= 0)

);

create index idx_website_content_page
on public.website_content(page_key, sort_order);

create trigger website_content_updated_at
before update on public.website_content
for each row
execute function public.set_updated_at();

-- =====================================================
-- 2. Central business settings
-- =====================================================

create table public.business_settings (

    id integer primary key default 1
        check (id = 1),

    business_name text not null default 'JustFit',

    tagline text not null
        default 'Fitness Without Compromise',

    logo_url text,

    favicon_url text,

    primary_colour text not null default '#C4F238',

    secondary_colour text not null default '#171717',

    background_colour text not null default '#F5F5F5',

    text_colour text not null default '#171717',

    heading_font text not null default 'Montserrat',

    body_font text not null default 'Inter',

    contact_email text,

    contact_phone text,

    business_address jsonb not null default '{}'::jsonb,

    opening_hours jsonb not null default '{}'::jsonb,

    social_links jsonb not null default '{}'::jsonb,

    currency text not null default 'GBP'
        check (currency = 'GBP'),

    standard_delivery_charge numeric(10,2)
        not null default 3.99
        check (standard_delivery_charge >= 0),

    express_delivery_charge numeric(10,2)
        not null default 5.99
        check (express_delivery_charge >= 0),

    free_delivery_threshold numeric(10,2)
        not null default 50.00
        check (free_delivery_threshold >= 0),

    low_stock_threshold integer not null default 5
        check (low_stock_threshold >= 0),

    receipt_footer text not null
        default 'Thank you for shopping with JustFit.',

    updated_by uuid
        references public.profiles(id)
        on delete set null,

    created_at timestamptz not null default now(),

    updated_at timestamptz not null default now(),

    check (
        length(trim(business_name)) > 0
    ),

    check (
        primary_colour ~ '^#[0-9A-Fa-f]{6}$'
    ),

    check (
        secondary_colour ~ '^#[0-9A-Fa-f]{6}$'
    ),

    check (
        background_colour ~ '^#[0-9A-Fa-f]{6}$'
    ),

    check (
        text_colour ~ '^#[0-9A-Fa-f]{6}$'
    ),

    check (
        jsonb_typeof(business_address) = 'object'
    ),

    check (
        jsonb_typeof(opening_hours) = 'object'
    ),

    check (
        jsonb_typeof(social_links) = 'object'
    )

);

create trigger business_settings_updated_at
before update on public.business_settings
for each row
execute function public.set_updated_at();

-- Create initial business configuration

insert into public.business_settings (id)
values (1);

-- =====================================================
-- 3. Row Level Security
-- =====================================================

alter table public.website_content
enable row level security;

alter table public.business_settings
enable row level security;

revoke all on public.website_content
from public, anon, authenticated;

revoke all on public.business_settings
from public, anon, authenticated;

-- Administrators can read content and settings

grant select on public.website_content
to authenticated;

grant select on public.business_settings
to authenticated;

create policy website_content_admin_read
on public.website_content
for select
to authenticated
using (public.is_admin());

create policy business_settings_staff_read
on public.business_settings
for select
to authenticated
using (public.is_staff());

-- =====================================================
-- 4. Save website content drafts
-- =====================================================

create function public.save_content_draft(
    p_content_key text,
    p_draft_content jsonb,
    p_visible boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_content_id uuid;
begin

    if not public.is_admin() then
        raise exception 'Administrator access required';
    end if;

    if p_draft_content is null
       or jsonb_typeof(p_draft_content) <> 'object' then

        raise exception 'Invalid content format';

    end if;

    if p_visible is null then
        raise exception 'Visibility is required';
    end if;

    update public.website_content

    set draft_content = p_draft_content,
        draft_visible = p_visible,
        updated_by = auth.uid()

    where content_key = p_content_key

    returning id into v_content_id;

    if not found then
        raise exception 'Content section not found';
    end if;

    return v_content_id;

end;
$$;

-- =====================================================
-- 5. Publish website content
-- =====================================================

create function public.publish_content(
    p_content_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_content_id uuid;
begin

    if not public.is_admin() then
        raise exception 'Administrator access required';
    end if;

    update public.website_content

    set published_content = draft_content,
        published_visible = draft_visible,
        published_by = auth.uid(),
        published_at = now(),
        updated_by = auth.uid()

    where content_key = p_content_key

    returning id into v_content_id;

    if not found then
        raise exception 'Content section not found';
    end if;

    return v_content_id;

end;
$$;

-- =====================================================
-- 6. Public published content function
-- =====================================================

create function public.get_published_content(
    p_page_key text
)
returns table (
    content_key text,
    section_type text,
    content jsonb,
    sort_order integer
)
language sql
stable
security definer
set search_path = ''
as $$

    select
        wc.content_key,
        wc.section_type,
        wc.published_content,
        wc.sort_order

    from public.website_content wc

    where wc.page_key = p_page_key
      and wc.published_visible = true
      and wc.published_content is not null

    order by wc.sort_order, wc.content_key;

$$;

-- =====================================================
-- 7. Public business configuration
-- =====================================================

create function public.get_public_business_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$

    select jsonb_build_object(

        'business_name', bs.business_name,
        'tagline', bs.tagline,
        'logo_url', bs.logo_url,
        'favicon_url', bs.favicon_url,

        'primary_colour', bs.primary_colour,
        'secondary_colour', bs.secondary_colour,
        'background_colour', bs.background_colour,
        'text_colour', bs.text_colour,

        'heading_font', bs.heading_font,
        'body_font', bs.body_font,

        'contact_email', bs.contact_email,
        'contact_phone', bs.contact_phone,
        'business_address', bs.business_address,
        'opening_hours', bs.opening_hours,
        'social_links', bs.social_links,

        'currency', bs.currency,

        'standard_delivery_charge',
            bs.standard_delivery_charge,

        'express_delivery_charge',
            bs.express_delivery_charge,

        'free_delivery_threshold',
            bs.free_delivery_threshold

    )

    from public.business_settings bs
    where bs.id = 1;

$$;

-- =====================================================
-- 8. Administrative settings management
-- =====================================================

-- Allow administrators to modify approved columns only.

grant update (
    business_name,
    tagline,
    logo_url,
    favicon_url,
    primary_colour,
    secondary_colour,
    background_colour,
    text_colour,
    heading_font,
    body_font,
    contact_email,
    contact_phone,
    business_address,
    opening_hours,
    social_links,
    standard_delivery_charge,
    express_delivery_charge,
    free_delivery_threshold,
    low_stock_threshold,
    receipt_footer
)
on public.business_settings
to authenticated;

create policy business_settings_admin_update
on public.business_settings
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

-- Automatically record the administrator making changes

create function public.record_settings_editor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin

    new.updated_by := auth.uid();

    return new;

end;
$$;

create trigger business_settings_editor
before update on public.business_settings
for each row
execute function public.record_settings_editor();

-- =====================================================
-- 9. Function permissions
-- =====================================================

revoke all on function public.save_content_draft(
    text, jsonb, boolean
)
from public, anon, authenticated;

revoke all on function public.publish_content(text)
from public, anon, authenticated;

revoke all on function public.get_published_content(text)
from public, anon, authenticated;

revoke all on function public.get_public_business_settings()
from public, anon, authenticated;

revoke all on function public.record_settings_editor()
from public, anon, authenticated;

grant execute on function public.save_content_draft(
    text, jsonb, boolean
)
to authenticated;

grant execute on function public.publish_content(text)
to authenticated;

grant execute on function public.get_published_content(text)
to anon, authenticated;

grant execute on function public.get_public_business_settings()
to anon, authenticated;

-- =====================================================
-- 10. Initial website content sections
-- =====================================================

insert into public.website_content (
    content_key,
    page_key,
    section_type,
    display_name,
    draft_content,
    published_content,
    published_visible,
    sort_order,
    published_at
)
values

(
    'homepage_hero',
    'home',
    'hero',
    'Homepage Hero Banner',
    '{
        "eyebrow": "NEW COLLECTION",
        "heading": "FITNESS WITHOUT COMPROMISE",
        "description": "Discover performance clothing designed for every workout.",
        "button_text": "Shop Now",
        "button_url": "catalogue.html",
        "image_url": null,
        "image_alt": ""
    }'::jsonb,
    '{
        "eyebrow": "NEW COLLECTION",
        "heading": "FITNESS WITHOUT COMPROMISE",
        "description": "Discover performance clothing designed for every workout.",
        "button_text": "Shop Now",
        "button_url": "catalogue.html",
        "image_url": null,
        "image_alt": ""
    }'::jsonb,
    true,
    10,
    now()
),

(
    'homepage_reassurance',
    'home',
    'reassurance',
    'Customer Reassurance Bar',
    '{
        "items": [
            {"icon": "truck", "text": "Free standard delivery on qualifying orders"},
            {"icon": "package", "text": "30-day returns"},
            {"icon": "lock", "text": "Simulated checkout"},
            {"icon": "headphones", "text": "Customer support"}
        ]
    }'::jsonb,
    '{
        "items": [
            {"icon": "truck", "text": "Free standard delivery on qualifying orders"},
            {"icon": "package", "text": "30-day returns"},
            {"icon": "lock", "text": "Simulated checkout"},
            {"icon": "headphones", "text": "Customer support"}
        ]
    }'::jsonb,
    true,
    20,
    now()
),

(
    'homepage_categories',
    'home',
    'category_shortcuts',
    'Homepage Category Shortcuts',
    '{"heading": "Shop by Category", "category_ids": []}',
    '{"heading": "Shop by Category", "category_ids": []}',
    true,
    30,
    now()
),

(
    'homepage_featured',
    'home',
    'featured_products',
    'Featured Products',
    '{"heading": "Featured Products", "product_ids": []}',
    '{"heading": "Featured Products", "product_ids": []}',
    true,
    40,
    now()
),

(
    'main_navigation',
    'global',
    'navigation',
    'Main Navigation',
    '{
        "items": [
            {"label": "Men", "url": "catalogue.html?category=men"},
            {"label": "Women", "url": "catalogue.html?category=women"},
            {"label": "Accessories", "url": "catalogue.html?category=accessories"},
            {"label": "New In", "url": "catalogue.html?collection=new"},
            {"label": "Sale", "url": "catalogue.html?collection=sale"}
        ]
    }',
    '{
        "items": [
            {"label": "Men", "url": "catalogue.html?category=men"},
            {"label": "Women", "url": "catalogue.html?category=women"},
            {"label": "Accessories", "url": "catalogue.html?category=accessories"},
            {"label": "New In", "url": "catalogue.html?collection=new"},
            {"label": "Sale", "url": "catalogue.html?collection=sale"}
        ]
    }',
    true,
    10,
    now()
);

-- =====================================================
-- 11. Editable informational pages
-- =====================================================

insert into public.website_content (
    content_key,
    page_key,
    section_type,
    display_name,
    draft_content
)
values

(
    'about_page',
    'about',
    'information',
    'About Us',
    '{"heading": "About JustFit", "body": ""}'
),

(
    'contact_page',
    'contact',
    'information',
    'Contact Us',
    '{"heading": "Contact Us", "body": ""}'
),

(
    'delivery_page',
    'delivery',
    'information',
    'Delivery and Returns',
    '{"heading": "Delivery and Returns", "body": ""}'
),

(
    'faq_page',
    'faq',
    'information',
    'Frequently Asked Questions',
    '{"heading": "Frequently Asked Questions", "items": []}'
),

(
    'privacy_page',
    'privacy',
    'information',
    'Privacy Policy',
    '{"heading": "Privacy Policy", "body": ""}'
),

(
    'terms_page',
    'terms',
    'information',
    'Terms and Conditions',
    '{"heading": "Terms and Conditions", "body": ""}'
);

commit;
