import { initMedia, openMedia, mediaBusy } from './image-manager.js';
import { initInventory, openInventory, inventoryPending, inventoryBusy } from './inventory-manager.js';

import { supabase } from './supabase-client.js';

import {
    initialiseVariantManager,
    openVariantManager,
    hasPendingVariantChanges
} from './variant-manager.js';

import {
    ROLES,
    getCurrentProfile
} from './auth.js';

// =====================================================
// JustFit CMS Product Editor
// =====================================================

const $ = id => document.getElementById(id);

const form = $('product-editor-form');

const params = new URLSearchParams(
    window.location.search
);

const state = {
    id: params.get('id'),
    duplicateId: params.get('duplicate'),
    product: null,
    categories: [],
    activeVariants: 0,
    loading: false,
    saving: false,
    loaded: false,
    dirty: false,
    uncertain: false
};

const productColumns = `
    id,
    name,
    slug,
    description,
    category_id,
    base_price,
    status,
    website_visible,
    epos_visible,
    is_featured,
    updated_at
`;

// -----------------------------------------------------
// General helpers
// -----------------------------------------------------

function showMessage(id, message) {

    const element = $(id);

    element.textContent = message;
    element.hidden = !message;

}

function generateSlug(name) {

    return name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

}

function validUUID(value) {

    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        .test(value);

}

async function requireAdmin() {

    const profile = await getCurrentProfile();

    if (profile?.role !== ROLES.ADMIN) {

        throw new Error(
            'Administrator access required.'
        );

    }

}

function setDirty(dirty) {

    state.dirty = dirty;

    const indicator = $('editor-change-status');

    indicator.textContent = dirty
        ? 'Unsaved changes'
        : 'No unsaved changes';

    indicator.classList.toggle(
        'unsaved',
        dirty
    );

}

function confirmDiscard() {

    return !state.dirty ||
        window.confirm(
            'Discard your unsaved product changes?'
        );

}

function setBusy(busy) {

    state.saving = busy;

    for (const element of form.querySelectorAll(
        'input, textarea, select, button'
    )) {

        element.disabled = busy;

    }

    // Preserve unavailable editor sections.

    for (const button of document.querySelectorAll(
        '.product-editor-tabs button:not([data-editor-section])'
    )) {

        button.disabled = true;

    }

    $('duplicate-product').disabled = busy;
    $('archive-product').disabled = busy;

    if (!busy) {

        updateStatusControls();

        if (state.uncertain) {

            $('save-product').disabled = true;
            $('save-product-draft').disabled = true;
            $('archive-product').disabled = true;
            $('duplicate-product').disabled = true;

        }

    }

}

// -----------------------------------------------------
// Editor sections
// -----------------------------------------------------


function showSection(section) {
    if (inventoryBusy() || mediaBusy()) return;
    $('editor-media').hidden = section !== 'media';
    if (section === 'media') openMedia();

    $('editor-general').hidden =
        section !== 'general';

    $('editor-visibility').hidden =
        section !== 'visibility';

    $('editor-variants').hidden =
        section !== 'variants';

    for (const button of document.querySelectorAll(
        '[data-editor-section]'
    )) {

        const active =
            button.dataset.editorSection === section;

        button.classList.toggle('active', active);

        button.setAttribute(
            'aria-pressed',
            String(active)
        );

    }

    $('editor-inventory').hidden = section !== 'inventory';
    if (section === 'inventory') openInventory();
    if (section === 'variants') {

        openVariantManager();

    }

}


// -----------------------------------------------------
// Category loading
// -----------------------------------------------------

async function fetchCategories() {

    const rows = [];

    let offset = 0;

    const pageSize = 500;

    while (true) {

        const { data, error } = await supabase
            .from('categories')
            .select('id,name,is_active,sort_order')
            .order('sort_order')
            .order('name')
            .order('id')
            .range(
                offset,
                offset + pageSize - 1
            );

        if (error) {
            throw error;
        }

        rows.push(...data);

        if (data.length < pageSize) {
            break;
        }

        offset += pageSize;

    }

    return rows;

}

function populateCategories(selectedId = null) {

    const select = $('product-category');

    select.replaceChildren();

    const empty = document.createElement('option');

    empty.value = '';
    empty.textContent = 'Uncategorised';

    select.appendChild(empty);

    for (const category of state.categories) {

        const option = document.createElement(
            'option'
        );

        option.value = category.id;

        option.textContent = category.is_active
            ? category.name
            : `${category.name} (inactive)`;

        // Existing inactive categories can be retained,
        // but cannot be newly assigned.

        option.disabled =
            !category.is_active &&
            category.id !== selectedId;

        select.appendChild(option);

    }

    select.value = selectedId ?? '';

}

// -----------------------------------------------------
// Product loading
// -----------------------------------------------------

async function fetchProduct(id) {

    const { data, error } = await supabase
        .from('products')
        .select(productColumns)
        .eq('id', id)
        .single();

    if (error) {
        throw error;
    }

    return data;

}

async function fetchActiveVariantCount(id) {

    if (!id) {
        return 0;
    }

    const { count, error } = await supabase
        .from('product_variants')
        .select('id', {
            count: 'exact',
            head: true
        })
        .eq('product_id', id)
        .eq('is_active', true);

    if (error) {
        throw error;
    }

    return count ?? 0;

}

function updateStatusControls() {

    const status = $('product-status');

    const activeOption = status.querySelector(
        'option[value="active"]'
    );

    const archivedOption = status.querySelector(
        'option[value="archived"]'
    );

    activeOption.disabled =
        !state.id ||
        state.activeVariants === 0;

    archivedOption.disabled = !state.id;

    $('editor-variant-count').textContent =
        state.activeVariants;

    $('product-status-help').textContent =
        state.activeVariants === 0
            ? 'At least one active variant is required before activation.'
            : 'Only active products are eligible for sale.';

}

function updateHeading() {

    const product = state.product;

    $('product-editor-title').textContent =
        product?.name ??
        (
            state.duplicateId
                ? 'Duplicate product'
                : 'Add product'
        );

    $('editor-breadcrumb-label').textContent =
        state.id ? 'Edit product' : 'Add product';

    $('product-editor-subtitle').textContent =
        state.id
            ? 'Edit the existing product information.'
            : 'Create a new draft product.';

    $('duplicate-product').hidden = !state.id;

    $('product-archive-panel').hidden = !state.id;

    const archived = product?.status === 'archived';

    $('archive-product').textContent = archived
        ? 'Restore as draft'
        : 'Archive product';

    $('archive-description').textContent = archived
        ? 'Restore this product to draft status for further editing.'
        : 'Archive products without removing their inventory or historical records.';

}

function populateForm(product = null) {

    $('product-name').value =
        product?.name ?? '';

    $('product-slug').value =
        product?.slug ?? '';

    $('product-description').value =
        product?.description ?? '';

    $('product-price').value =
        product?.base_price ?? '';

    $('product-status').value =
        product?.status ?? 'draft';

    $('product-website').checked =
        product?.website_visible ?? false;

    $('product-epos').checked =
        product?.epos_visible ?? false;

    $('product-featured').checked =
        product?.is_featured ?? false;

    populateCategories(
        product?.category_id ?? null
    );

    updateStatusControls();

    setDirty(false);

}

async function initialiseEditor() {

    if (
        state.loading ||
        state.loaded ||
        state.saving
    ) {
        return;
    }

    state.loading = true;

    try {

        await requireAdmin();

        if (
            (state.id && !validUUID(state.id)) ||
            (
                state.duplicateId &&
                !validUUID(state.duplicateId)
            ) ||
            (state.id && state.duplicateId)
        ) {

            throw new Error(
                'Invalid product reference.'
            );

        }

        state.categories = await fetchCategories();

        if (state.id) {

            state.product = await fetchProduct(
                state.id
            );

            state.activeVariants =
                await fetchActiveVariantCount(
                    state.id
                );

            populateForm(state.product);

        } else if (state.duplicateId) {

            const source = await fetchProduct(
                state.duplicateId
            );

            const copiedName = `${
                source.name.slice(0, 143)
            } (Copy)`;

            const category = state.categories.find(
                item => item.id === source.category_id
            );

            populateForm({

                name: copiedName,

                slug: generateSlug(copiedName),

                description: source.description,

                category_id: category?.is_active
                    ? category.id
                    : null,

                base_price: source.base_price,

                status: 'draft',

                website_visible: false,

                epos_visible: false,

                is_featured: false

            });

            setDirty(true);

        } else {

            populateForm();

        }

        updateHeading();

        state.loaded = true;

        $('product-editor-loading').hidden = true;

        form.hidden = false;

    } catch (error) {

        console.error(
            'Product editor loading failed:',
            error
        );

        $('product-editor-loading').hidden = true;

        form.hidden = true;

        showMessage(
            'product-editor-error',
            'Unable to load this product. Check the ' +
            'product reference and your connection, ' +
            'then refresh the page.'
        );

    } finally {

        state.loading = false;

    }

}

// -----------------------------------------------------
// Form validation
// -----------------------------------------------------

function validateForm(forceDraft = false) {

    const name = $('product-name').value.trim();

    const priceText = $('product-price').value;

    const price = Number(priceText);

    if (!name || name.length > 150) {

        throw new Error(
            'Enter a product name of 1–150 characters.'
        );

    }

    if (
        priceText === '' ||
        !Number.isFinite(price) ||
        price < 0 ||
        price > 999999.99 ||
        !/^\d+(\.\d{1,2})?$/.test(priceText)
    ) {

        throw new Error(
            'Enter a valid price with up to two decimal places.'
        );

    }

    const description =
        $('product-description').value.trim();

    if (description.length > 10000) {

        throw new Error(
            'The description is too long.'
        );

    }

    const slug = state.product?.slug ??
        generateSlug(name);

    if (!slug) {

        throw new Error(
            'The product name must generate a valid URL.'
        );

    }

    const categoryId =
        $('product-category').value || null;

    if (categoryId) {

        const category = state.categories.find(
            item => item.id === categoryId
        );

        if (
            !category ||
            (
                !category.is_active &&
                categoryId !== state.product?.category_id
            )
        ) {

            throw new Error(
                'Select a valid product category.'
            );

        }

    }

    const status =
        forceDraft || !state.id
            ? 'draft'
            : $('product-status').value;

    if (![
        'draft',
        'active',
        'archived'
    ].includes(status)) {

        throw new Error(
            'Invalid product status.'
        );

    }

    return {

        name,

        slug,

        description,

        category_id: categoryId,

        base_price: price,

        status,

        website_visible:
            $('product-website').checked,

        epos_visible:
            $('product-epos').checked,

        is_featured:
            $('product-featured').checked

    };

}

// -----------------------------------------------------
// Unique product URL
// -----------------------------------------------------

async function slugExists(slug) {

    let query = supabase
        .from('products')
        .select('id')
        .eq('slug', slug);

    if (state.id) {

        query = query.neq('id', state.id);

    }

    const { data, error } = await query.limit(1);

    if (error) {
        throw error;
    }

    return data.length > 0;

}

async function findDuplicateSlug(base) {

    let slug = base;

    for (let attempt = 2; attempt <= 100; attempt++) {

        if (!(await slugExists(slug))) {
            return slug;
        }

        slug = `${base}-${attempt}`;

    }

    throw new Error(
        'Unable to generate a unique product URL.'
    );

}

// -----------------------------------------------------
// Save product
// -----------------------------------------------------

async function saveProduct(forceDraft = false) {

    if (
        !state.loaded ||
        state.saving ||
        state.uncertain || inventoryBusy() || mediaBusy()
    ) {
        return;
    }

    showMessage('product-editor-error', '');
    showMessage('product-editor-success', '');

    let payload;

    try {

        payload = validateForm(forceDraft);

    } catch (error) {

        showSection('general');

        showMessage(
            'product-editor-error',
            error.message
        );

        return;

    }

    if (
        state.product?.status === 'active' &&
        payload.status !== 'active'
    ) {

        if (!window.confirm(
            'This product will no longer be ' +
            'available for sale. Continue?'
        )) {
            return;
        }

    }

    setBusy(true);

    $('save-product').textContent = 'Saving...';

    let writeStarted = false;

    try {

        await requireAdmin();

        if (payload.status === 'active') {

            state.activeVariants =
                await fetchActiveVariantCount(
                    state.id
                );

            if (state.activeVariants === 0) {

                throw new Error(
                    'Add at least one active variant before activating this product.'
                );

            }

        }

        if (!state.id) {

            if (state.duplicateId) {

                payload.slug =
                    await findDuplicateSlug(
                        payload.slug
                    );

            } else if (
                await slugExists(payload.slug)
            ) {

                throw new Error(
                    'A product with this URL already exists. Choose a different product name.'
                );

            }

        }

        let query;

        if (state.id) {

            query = supabase
                .from('products')
                .update(payload)
                .eq('id', state.id)
                .eq(
                    'updated_at',
                    state.product.updated_at
                );

        } else {

            query = supabase
                .from('products')
                .insert(payload);

        }

        writeStarted = true;

        const { data, error } = await query
            .select(productColumns)
            .maybeSingle();

        if (error) {
            throw error;
        }

        if (!data) {

            state.uncertain = true;

            throw new Error(
                'This product may have been modified elsewhere. Refresh before saving again.'
            );

        }

        state.id = data.id;

        state.product = data;

        state.duplicateId = null;

        const url = new URL(
            window.location.href
        );

        url.searchParams.delete('duplicate');

        url.searchParams.set('id', data.id);

        window.history.replaceState(
            null,
            '',
            url
        );

        populateForm(data);

        updateHeading();

        showMessage(
            'product-editor-success',
            'Product saved successfully.'
        );

    } catch (error) {

        console.error(
            'Product save failed:',
            error
        );

        let message = error.message;

        if (error.code === '23505') {

            message =
                'A product with this URL already exists.';

        } else if (writeStarted) {

            state.uncertain = true;

            message =
                'The save could not be confirmed. ' +
                'Check the product register and refresh ' +
                'before attempting another save.';

        }

        showMessage(
            'product-editor-error',
            message
        );

    } finally {

        $('save-product').textContent =
            'Save changes';

        setBusy(false);

    }

}

// -----------------------------------------------------
// Archive and restore
// -----------------------------------------------------

async function changeLifecycle() {

    if (
        !state.id ||
        state.saving ||
        state.uncertain ||
        !state.loaded
    ) {
        return;
    }

    if (!confirmDiscard()) {
        return;
    }

    const restoring =
        state.product.status === 'archived';

    const status = restoring
        ? 'draft'
        : 'archived';

    const confirmed = window.confirm(

        restoring

            ? 'Restore this product as a draft?'

            : 'Archive this product? It will be ' +
              'unavailable for sale, but its variants ' +
              'and historical records will be retained.'

    );

    if (!confirmed) {
        return;
    }

    showMessage('product-editor-error', '');
    showMessage('product-editor-success', '');

    setBusy(true);

    let writeStarted = false;

    try {

        await requireAdmin();

        writeStarted = true;

        const { data, error } = await supabase
            .from('products')
            .update({ status })
            .eq('id', state.id)
            .eq(
                'updated_at',
                state.product.updated_at
            )
            .select(productColumns)
            .maybeSingle();

        if (error) {
            throw error;
        }

        if (!data) {

            throw new Error(
                'Product changed elsewhere.'
            );

        }

        state.product = data;

        populateForm(data);

        updateHeading();

        showMessage(
            'product-editor-success',
            restoring
                ? 'Product restored as a draft.'
                : 'Product archived successfully.'
        );

    } catch (error) {

        console.error(
            'Product lifecycle change failed:',
            error
        );

        if (writeStarted) {
            state.uncertain = true;
        }

        showMessage(
            'product-editor-error',
            'Unable to confirm the status change. ' +
            'Refresh before trying again.'
        );

    } finally {

        setBusy(false);

    }

}

// -----------------------------------------------------
// Event listeners
// -----------------------------------------------------

document.querySelectorAll('[data-editor-section]').forEach(button => {
    button.addEventListener('click', () => showSection(button.dataset.editorSection));
});

$('product-name').addEventListener(
    'input',
    () => {

        if (!state.id) {

            $('product-slug').value =
                generateSlug(
                    $('product-name').value
                );

        }

    }
);


function handleGeneralChange(event) {

    if (event.target.closest('#editor-variants, #editor-inventory, #editor-media')) {
        return;
    }

    setDirty(true);

}

form.addEventListener(
    'input',
    handleGeneralChange
);

form.addEventListener(
    'change',
    handleGeneralChange
);



form.addEventListener(
    'submit',
    event => {

        event.preventDefault();

        if (
            event.target === form &&
            (!$('editor-variants').hidden || !$('editor-inventory').hidden || !$('editor-media').hidden)
        ) {

            return;

        }

        saveProduct();

    }
);


$('save-product-draft').addEventListener(
    'click',
    () => saveProduct(true)
);

$('archive-product').addEventListener(
    'click',
    changeLifecycle
);

$('duplicate-product').addEventListener(
    'click',
    () => {

        if (
            state.saving ||
            !confirmDiscard()
        ) {
            return;
        }

        if (!window.confirm(
            'Create a draft copy of this product? ' +
            'Variants, stock and images will not be copied.'
        )) {
            return;
        }

        setDirty(false);

        window.location.href =
            `product-editor.html?duplicate=${
                encodeURIComponent(state.id)
            }`;

    }
);


window.addEventListener(
    'beforeunload',
    event => {

        if (
            state.dirty ||
            state.saving ||
            hasPendingVariantChanges() || inventoryPending() || mediaBusy()
        ) {

            event.preventDefault();

            event.returnValue = '';

        }

    }
);


// Ensure hidden general fields do not prevent
// validation when saving from the Visibility section.

form.noValidate = true;

initInventory({
    getProduct: () => state.product,
    canWrite: () => state.loaded && !state.saving && !state.dirty && !state.uncertain && !hasPendingVariantChanges()
});

initialiseVariantManager({

    getProduct: () => state.product,

    canWrite: () =>
        state.loaded &&
        !state.saving &&
        !state.dirty &&
        !state.uncertain,

    onVariantsChanged: async () => {

        state.activeVariants =
            await fetchActiveVariantCount(
                state.id
            );

        updateStatusControls();

    }

});


// Initialise after successful staff authentication.

document.addEventListener(
    'justfit:workspace-ready',
    event => {

        if (
            event.detail.profile.role === ROLES.ADMIN
        ) {

            initialiseEditor();

        }

    }
);

if (!$('workspace').hidden) {

    initialiseEditor();

}

initMedia({getProduct:()=>state.product,canWrite:()=>state.loaded&&!state.saving&&!state.dirty&&!state.uncertain&&!inventoryBusy()&&!hasPendingVariantChanges()});
