
-- =====================================================
-- JustFit Platform
-- Migration 007: Product Image Storage
-- =====================================================

begin;

-- =====================================================
-- 1. Create private product image bucket
-- =====================================================

insert into storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
values (
    'product-images',
    'product-images',
    false,
    5242880,
    array[
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/avif'
    ]
)
on conflict (id)
do update set
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- =====================================================
-- 2. Add storage path to product image records
-- =====================================================

alter table public.product_images
add column storage_path text;

create unique index idx_product_image_storage_path
on public.product_images (storage_path)
where storage_path is not null;

-- =====================================================
-- 3. Administrator image viewing
-- =====================================================

create policy justfit_admin_image_read
on storage.objects
for select
to authenticated
using (
    bucket_id = 'product-images'
    and public.is_admin()
);

-- =====================================================
-- 4. Administrator image uploads
-- =====================================================

create policy justfit_admin_image_upload
on storage.objects
for insert
to authenticated
with check (
    bucket_id = 'product-images'
    and public.is_admin()
    and lower(storage.extension(name)) in (
        'jpg',
        'jpeg',
        'png',
        'webp',
        'avif'
    )
);

-- =====================================================
-- 5. Administrator image updates
-- =====================================================

create policy justfit_admin_image_update
on storage.objects
for update
to authenticated
using (
    bucket_id = 'product-images'
    and public.is_admin()
)
with check (
    bucket_id = 'product-images'
    and public.is_admin()
    and lower(storage.extension(name)) in (
        'jpg',
        'jpeg',
        'png',
        'webp',
        'avif'
    )
);

-- =====================================================
-- 6. Administrator image deletion
-- =====================================================

create policy justfit_admin_image_delete
on storage.objects
for delete
to authenticated
using (
    bucket_id = 'product-images'
    and public.is_admin()
);

-- =====================================================
-- 7. Catalogue-based image viewing
-- =====================================================

-- Existing product_images RLS policies determine
-- whether the current user can view the image record.

create policy justfit_catalogue_image_read
on storage.objects
for select
to anon, authenticated
using (
    bucket_id = 'product-images'
    and exists (
        select 1
        from public.product_images pi
        where pi.storage_path = storage.objects.name
    )
);

commit;
