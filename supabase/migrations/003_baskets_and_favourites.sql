
-- =====================================================
-- JustFit Platform
-- Migration 003: Baskets and Favourites
-- =====================================================

begin;

-- 1. Persistent customer baskets

create table public.baskets (
    id uuid primary key default gen_random_uuid(),

    user_id uuid not null unique
        references public.profiles(id)
        on delete cascade,

    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 2. Individual basket items

create table public.basket_items (
    id uuid primary key default gen_random_uuid(),

    basket_id uuid not null
        references public.baskets(id)
        on delete cascade,

    variant_id uuid not null
        references public.product_variants(id)
        on delete restrict,

    quantity integer not null default 1
        check (quantity > 0),

    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),

    unique (basket_id, variant_id)
);

-- 3. Customer favourites

create table public.favourites (
    user_id uuid not null
        references public.profiles(id)
        on delete cascade,

    product_id uuid not null
        references public.products(id)
        on delete cascade,

    created_at timestamptz not null default now(),

    primary key (user_id, product_id)
);

-- 4. Database indexes

create index idx_basket_items_variant
    on public.basket_items(variant_id);

create index idx_favourites_product
    on public.favourites(product_id);

-- 5. Automatic timestamps

create trigger baskets_updated_at
before update on public.baskets
for each row
execute function public.set_updated_at();

create trigger basket_items_updated_at
before update on public.basket_items
for each row
execute function public.set_updated_at();

-- 6. Enable Row Level Security

alter table public.baskets
enable row level security;

alter table public.basket_items
enable row level security;

alter table public.favourites
enable row level security;

-- 7. Restrict database permissions

revoke all on public.baskets
from public, anon, authenticated;

revoke all on public.basket_items
from public, anon, authenticated;

revoke all on public.favourites
from public, anon, authenticated;

grant select, insert, delete
on public.baskets
to authenticated;

grant select, insert, delete
on public.basket_items
to authenticated;

grant update (quantity)
on public.basket_items
to authenticated;

grant select, insert, delete
on public.favourites
to authenticated;

-- 8. Basket ownership policy

create policy "Users manage their own basket"
on public.baskets
for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- 9. Basket item ownership policy

create policy "Users manage their own basket items"
on public.basket_items
for all
to authenticated
using (
    exists (
        select 1
        from public.baskets b
        where b.id = basket_items.basket_id
          and b.user_id = auth.uid()
    )
)
with check (
    exists (
        select 1
        from public.baskets b
        where b.id = basket_items.basket_id
          and b.user_id = auth.uid()
    )
);

-- 10. Favourite ownership policy

create policy "Users manage their own favourites"
on public.favourites
for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

commit;
