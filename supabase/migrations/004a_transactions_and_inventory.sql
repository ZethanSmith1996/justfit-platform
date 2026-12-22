
-- =====================================================
-- JustFit Platform
-- Migration 004a: Transactions and Inventory
-- =====================================================

begin;

-- 1. Order reference sequence

create sequence public.order_reference_seq
    start with 1001;

-- 2. Orders

create table public.orders (
    id uuid primary key default gen_random_uuid(),

    order_reference text not null unique
        default (
            'JF-' ||
            nextval('public.order_reference_seq'::regclass)::text
        ),

    request_id uuid not null unique,

    customer_id uuid
        references public.profiles(id)
        on delete set null,

    staff_id uuid
        references public.profiles(id)
        on delete set null,

    channel text not null
        check (channel in ('online', 'epos')),

    status text not null default 'received'
        check (
            status in (
                'received',
                'processing',
                'dispatched',
                'completed'
            )
        ),

    customer_name text,
    customer_email text,

    delivery_address jsonb,
    delivery_method text,

    subtotal numeric(12,2) not null
        check (subtotal >= 0),

    delivery_charge numeric(12,2) not null default 0
        check (delivery_charge >= 0),

    total numeric(12,2)
        generated always as (
            subtotal + delivery_charge
        ) stored,

    currency text not null default 'GBP'
        check (currency = 'GBP'),

    payment_method text not null
        check (
            payment_method in (
                'card',
                'paypal',
                'apple_pay',
                'cash'
            )
        ),

    payment_status text not null default 'simulated'
        check (payment_status = 'simulated'),

    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),

    check (
        (channel = 'online'
            and payment_method in (
                'card', 'paypal', 'apple_pay'
            ))
        or
        (channel = 'epos'
            and payment_method in ('cash', 'card'))
    ),

    check (
        channel <> 'epos'
        or (
            status = 'completed'
            and delivery_charge = 0
        )
    )
);

-- 3. Individual order items

create table public.order_items (
    id uuid primary key default gen_random_uuid(),

    order_id uuid not null
        references public.orders(id)
        on delete restrict,

    product_id uuid not null
        references public.products(id)
        on delete restrict,

    variant_id uuid not null,

    product_name text not null,
    sku text not null,

    selected_options jsonb not null
        default '{}'::jsonb,

    unit_price numeric(10,2) not null
        check (unit_price >= 0),

    quantity integer not null
        check (quantity > 0),

    line_total numeric(12,2)
        generated always as (
            unit_price * quantity
        ) stored,

    created_at timestamptz not null default now(),

    foreign key (variant_id, product_id)
        references public.product_variants(id, product_id)
        on delete restrict,

    unique (order_id, variant_id)
);

-- 4. Inventory movement history

create table public.stock_movements (
    id uuid primary key default gen_random_uuid(),

    variant_id uuid not null
        references public.product_variants(id)
        on delete restrict,

    order_id uuid
        references public.orders(id)
        on delete restrict,

    performed_by uuid
        references public.profiles(id)
        on delete set null,

    movement_type text not null
        check (
            movement_type in (
                'online_sale',
                'epos_sale',
                'manual_adjustment',
                'stock_received',
                'initial_stock'
            )
        ),

    quantity_change integer not null
        check (quantity_change <> 0),

    stock_before integer not null
        check (stock_before >= 0),

    stock_after integer not null
        check (stock_after >= 0),

    reason text,

    created_at timestamptz not null default now(),

    check (
        stock_after = stock_before + quantity_change
    ),

    check (
        movement_type not in (
            'online_sale', 'epos_sale'
        )
        or (
            quantity_change < 0
            and order_id is not null
        )
    ),

    check (
        movement_type not in (
            'initial_stock', 'stock_received'
        )
        or quantity_change > 0
    )
);

-- 5. Database indexes

create index idx_orders_customer
    on public.orders(customer_id);

create index idx_orders_staff
    on public.orders(staff_id);

create index idx_orders_channel
    on public.orders(channel);

create index idx_orders_status
    on public.orders(status);

create index idx_orders_created
    on public.orders(created_at desc);

create index idx_order_items_variant
    on public.order_items(variant_id);

create index idx_stock_movements_variant
    on public.stock_movements(variant_id);

create index idx_stock_movements_order
    on public.stock_movements(order_id);

-- 6. Automatic timestamps

create trigger orders_updated_at
before update on public.orders
for each row
execute function public.set_updated_at();

-- 7. Enable Row Level Security

alter table public.orders
enable row level security;

alter table public.order_items
enable row level security;

alter table public.stock_movements
enable row level security;

-- 8. Restrict direct database access

revoke all on public.orders
from public, anon, authenticated;

revoke all on public.order_items
from public, anon, authenticated;

revoke all on public.stock_movements
from public, anon, authenticated;

revoke all on sequence public.order_reference_seq
from public, anon, authenticated;

grant select on public.orders
to authenticated;

grant select on public.order_items
to authenticated;

grant select on public.stock_movements
to authenticated;

-- 9. Customer order access

create policy "Customers view their own orders"
on public.orders
for select
to authenticated
using (customer_id = auth.uid());

-- 10. Staff order access

create policy "Staff view all orders"
on public.orders
for select
to authenticated
using (public.is_staff());

-- 11. Order item access

create policy "Users view permitted order items"
on public.order_items
for select
to authenticated
using (
    exists (
        select 1
        from public.orders o
        where o.id = order_items.order_id
          and (
              o.customer_id = auth.uid()
              or public.is_staff()
          )
    )
);

-- 12. Inventory history access

create policy "Staff view inventory movements"
on public.stock_movements
for select
to authenticated
using (public.is_staff());

commit;
