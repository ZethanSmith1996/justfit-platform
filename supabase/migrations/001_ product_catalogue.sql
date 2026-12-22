
-- =====================================================
-- JustFit Platform
-- Migration 001: Product Catalogue
-- =====================================================

begin;

-- 1. Product categories

create table public.categories (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    slug text not null unique,
    description text,
    image_url text,
    is_active boolean not null default true,
    sort_order integer not null default 0,
    created_at timestamptz not null default now()
);

-- 2. Parent products

create table public.products (
    id uuid primary key default gen_random_uuid(),
    category_id uuid references public.categories(id)
        on delete restrict,
    name text not null,
    slug text not null unique,
    description text,
    base_price numeric(10,2) not null
        check (base_price >= 0),
    status text not null default 'draft'
        check (status in ('draft', 'active', 'archived')),
    website_visible boolean not null default false,
    epos_visible boolean not null default false,
    is_featured boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 3. Reusable product options

create table public.options (
    id uuid primary key default gen_random_uuid(),
    name text not null unique,
    display_type text not null default 'button'
        check (display_type in (
            'button', 'swatch', 'dropdown'
        )),
    created_at timestamptz not null default now()
);

-- 4. Available option values

create table public.option_values (
    id uuid primary key default gen_random_uuid(),
    option_id uuid not null
        references public.options(id)
        on delete restrict,
    value text not null,
    colour_hex text
        check (
            colour_hex is null or
            colour_hex ~ '^#[0-9A-Fa-f]{6}$'
        ),
    sort_order integer not null default 0,
    unique (option_id, value),
    unique (id, option_id)
);

-- 5. Options assigned to products

create table public.product_options (
    product_id uuid not null
        references public.products(id)
        on delete cascade,
    option_id uuid not null
        references public.options(id)
        on delete restrict,
    sort_order integer not null default 0,
    primary key (product_id, option_id)
);

-- 6. Individual product variants

create table public.product_variants (
    id uuid primary key default gen_random_uuid(),
    product_id uuid not null
        references public.products(id)
        on delete restrict,
    sku text not null unique,
    barcode text unique,
    price_override numeric(10,2)
        check (price_override >= 0),
    stock_quantity integer not null default 0
        check (stock_quantity >= 0),
    is_active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (id, product_id)
);

-- 7. Option values assigned to variants

create table public.variant_option_values (
    variant_id uuid not null,
    product_id uuid not null,
    option_id uuid not null,
    option_value_id uuid not null,

    primary key (variant_id, option_id),

    foreign key (variant_id, product_id)
        references public.product_variants(id, product_id)
        on delete cascade,

    foreign key (product_id, option_id)
        references public.product_options(product_id, option_id)
        on delete restrict,

    foreign key (option_value_id, option_id)
        references public.option_values(id, option_id)
        on delete restrict
);

-- 8. Product photography

create table public.product_images (
    id uuid primary key default gen_random_uuid(),
    product_id uuid not null
        references public.products(id)
        on delete cascade,
    variant_id uuid,
    image_url text not null,
    alt_text text not null default '',
    sort_order integer not null default 0,
    is_primary boolean not null default false,
    created_at timestamptz not null default now(),

    foreign key (variant_id, product_id)
        references public.product_variants(id, product_id)
        on delete restrict
);

-- =====================================================
-- Indexes
-- =====================================================

create index idx_products_category
    on public.products(category_id);

create index idx_products_status
    on public.products(status);

create index idx_variants_product
    on public.product_variants(product_id);

create index idx_images_product
    on public.product_images(product_id);

create unique index idx_product_primary_image
    on public.product_images(product_id)
    where is_primary = true;

-- =====================================================
-- Automatic updated_at timestamps
-- =====================================================

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

create trigger products_updated_at
before update on public.products
for each row
execute function public.set_updated_at();

create trigger variants_updated_at
before update on public.product_variants
for each row
execute function public.set_updated_at();

-- =====================================================
-- Enable Row Level Security
-- =====================================================

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.options enable row level security;
alter table public.option_values enable row level security;
alter table public.product_options enable row level security;
alter table public.product_variants enable row level security;
alter table public.variant_option_values enable row level security;
alter table public.product_images enable row level security;

commit;
