
-- =====================================================
-- JustFit Platform
-- Migration 002: User Accounts and Permissions
-- =====================================================

begin;

-- 1. User roles

create type public.user_role as enum (
    'customer',
    'retail_staff',
    'administrator'
);

-- 2. User profiles

create table public.profiles (
    id uuid primary key
        references auth.users(id)
        on delete cascade,

    first_name text not null default '',
    last_name text not null default '',
    phone text,

    role public.user_role not null
        default 'customer',

    marketing_consent boolean not null default false,

    preferred_payment_method text
        check (
            preferred_payment_method in (
                'card',
                'paypal',
                'apple_pay'
            )
        ),

    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 3. Saved delivery addresses

create table public.addresses (
    id uuid primary key default gen_random_uuid(),

    user_id uuid not null
        references public.profiles(id)
        on delete cascade,

    label text not null default 'Home',
    recipient_name text not null,
    address_line_1 text not null,
    address_line_2 text,
    town text not null,
    county text,
    postcode text not null,
    country text not null default 'United Kingdom',

    is_default boolean not null default false,

    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index idx_addresses_user
    on public.addresses(user_id);

-- Prevent multiple default addresses per account

create unique index idx_default_address
    on public.addresses(user_id)
    where is_default = true;

-- 4. Automatic timestamps

create trigger profiles_updated_at
before update on public.profiles
for each row
execute function public.set_updated_at();

create trigger addresses_updated_at
before update on public.addresses
for each row
execute function public.set_updated_at();

-- 5. Automatically create customer profiles

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.profiles (
        id,
        first_name,
        last_name,
        role
    )
    values (
        new.id,
        coalesce(
            new.raw_user_meta_data ->> 'first_name',
            ''
        ),
        coalesce(
            new.raw_user_meta_data ->> 'last_name',
            ''
        ),
        'customer'
    );

    return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

-- Create profiles for any existing Auth users

insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;

-- 6. Secure role lookup functions

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.profiles
        where id = auth.uid()
          and role = 'administrator'
    );
$$;

create function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.profiles
        where id = auth.uid()
          and role in (
              'retail_staff',
              'administrator'
          )
    );
$$;

-- Restrict function execution

revoke all on function public.handle_new_user()
from public, anon, authenticated;

revoke all on function public.is_admin()
from public, anon, authenticated;

revoke all on function public.is_staff()
from public, anon, authenticated;

grant execute on function public.is_admin()
to authenticated;

grant execute on function public.is_staff()
to authenticated;

-- 7. Enable Row Level Security

alter table public.profiles
enable row level security;

alter table public.addresses
enable row level security;

-- 8. Profile access policies

create policy "Users can view their own profile"
on public.profiles
for select
to authenticated
using (id = auth.uid());

create policy "Users can update their own profile"
on public.profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

-- Restrict which profile columns users can edit.
-- Users must never be able to change their own role.

revoke all on public.profiles
from public, anon, authenticated;

grant select on public.profiles
to authenticated;

grant update (
    first_name,
    last_name,
    phone,
    marketing_consent,
    preferred_payment_method
)
on public.profiles
to authenticated;

-- 9. Saved address access policies

revoke all on public.addresses
from public, anon, authenticated;

grant select, insert, update, delete
on public.addresses
to authenticated;

create policy "Users manage their own addresses"
on public.addresses
for all
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

commit;
