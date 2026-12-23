import { imageURL } from './image-manager.js';

import { supabase } from './supabase-client.js';

import {
    ROLES,
    getCurrentProfile
} from './auth.js';

// =====================================================
// JustFit CMS Product Management
// =====================================================

const state = {
    products: [],
    categories: [],
    threshold: 5,
    page: 1,
    loading: false,
    loaded: false
};

const elements = {
    search: document.getElementById('product-search'),
    category: document.getElementById('filter-category'),
    status: document.getElementById('filter-status'),
    channel: document.getElementById('filter-channel'),
    stock: document.getElementById('filter-stock'),
    sort: document.getElementById('product-sort'),
    pageSize: document.getElementById('page-size'),
    table: document.getElementById('product-table-body'),
    previous: document.getElementById('previous-page'),
    next: document.getElementById('next-page'),
    refresh: document.getElementById('refresh-products'),
    clear: document.getElementById('clear-filters'),
    error: document.getElementById('products-error')
};

const currency = new Intl.NumberFormat(
    'en-GB',
    {
        style: 'currency',
        currency: 'GBP'
    }
);

// -----------------------------------------------------
// General helpers
// -----------------------------------------------------

function setText(id, value) {

    document.getElementById(id).textContent =
        String(value);

}

function createElement(tag, className, text) {

    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined) {
        element.textContent = String(text);
    }

    return element;

}

// Retrieve paginated database records.

async function fetchAllRows(table, columns) {

    const pageSize = 500;
    const rows = [];

    let offset = 0;

    while (true) {

        const { data, error } = await supabase
            .from(table)
            .select(columns)
            .order('id', { ascending: true })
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

// -----------------------------------------------------
// Connection status
// -----------------------------------------------------

function setConnection(status) {

    const indicator = document.getElementById(
        'products-connection-indicator'
    );

    indicator.classList.remove(
        'connected',
        'disconnected'
    );

    if (status === 'connected') {

        indicator.classList.add('connected');

        setText(
            'products-connection-status',
            'Database connected'
        );

    } else if (status === 'disconnected') {

        indicator.classList.add('disconnected');

        setText(
            'products-connection-status',
            'Unable to retrieve catalogue'
        );

    } else {

        setText(
            'products-connection-status',
            'Loading catalogue...'
        );

    }

}

// -----------------------------------------------------
// Catalogue statistics
// -----------------------------------------------------

function updateStatistics() {

    setText(
        'count-all',
        state.products.length
    );

    for (const status of [
        'active',
        'draft',
        'archived'
    ]) {

        const count = state.products.filter(
            product => product.status === status
        ).length;

        setText(`count-${status}`, count);

    }

}

// Populate categories dynamically.

function populateCategories() {

    const previousValue = elements.category.value;

    elements.category.replaceChildren();

    const allOption = createElement(
        'option',
        '',
        'All categories'
    );

    allOption.value = 'all';

    elements.category.appendChild(allOption);

    const uncategorised = createElement(
        'option',
        '',
        'Uncategorised'
    );

    uncategorised.value = 'none';

    elements.category.appendChild(uncategorised);

    const sorted = [...state.categories].sort(
        (a, b) => a.name.localeCompare(b.name)
    );

    for (const category of sorted) {

        const option = createElement(
            'option',
            '',
            category.is_active
                ? category.name
                : `${category.name} (inactive)`
        );

        option.value = category.id;

        elements.category.appendChild(option);

    }

    const stillExists = Array.from(
        elements.category.options
    ).some(option => option.value === previousValue);

    elements.category.value = stillExists
        ? previousValue
        : 'all';

}

// -----------------------------------------------------
// Combine catalogue and inventory information
// -----------------------------------------------------

function prepareProducts(products, variants, categories) {

    const categoryMap = new Map(
        categories.map(category => [
            category.id,
            category
        ])
    );

    const variantMap = new Map();

    for (const variant of variants) {

        if (!variantMap.has(variant.product_id)) {

            variantMap.set(
                variant.product_id,
                []
            );

        }

        variantMap.get(
            variant.product_id
        ).push(variant);

    }

    return products.map(product => {

        const productVariants =
            variantMap.get(product.id) ?? [];

        const activeVariants =
            productVariants.filter(
                variant => variant.is_active
            );

        const stockTotal = activeVariants.reduce(
            (total, variant) =>
                total + variant.stock_quantity,
            0
        );

        const lowStock = activeVariants.filter(
            variant =>
                variant.stock_quantity > 0 &&
                variant.stock_quantity <= state.threshold
        ).length;

        const outOfStock = activeVariants.filter(
            variant => variant.stock_quantity === 0
        ).length;

        const category = categoryMap.get(
            product.category_id
        );

        return {
            ...product,

            categoryName:
                category?.name ?? 'Uncategorised',

            categoryActive:
                category?.is_active ?? true,

            variants: productVariants,

            variantCount: productVariants.length,

            activeVariantCount:
                activeVariants.length,

            stockTotal,

            lowStock,

            outOfStock
        };

    });

}

// -----------------------------------------------------
// Search and filters
// -----------------------------------------------------

function getFilteredProducts() {

    const search = elements.search.value
        .trim()
        .toLowerCase();

    const category = elements.category.value;
    const status = elements.status.value;
    const channel = elements.channel.value;
    const stock = elements.stock.value;

    const filtered = state.products.filter(product => {

        // Search product name or any associated SKU.

        if (search) {

            const nameMatches = product.name
                .toLowerCase()
                .includes(search);

            const skuMatches = product.variants.some(
                variant => variant.sku
                    .toLowerCase()
                    .includes(search)
            );

            if (!nameMatches && !skuMatches) {
                return false;
            }

        }

        // Category filter.

        if (category === 'none') {

            if (product.category_id !== null) {
                return false;
            }

        } else if (
            category !== 'all' &&
            product.category_id !== category
        ) {

            return false;

        }

        // Product status filter.

        if (
            status !== 'all' &&
            product.status !== status
        ) {
            return false;
        }

        // Configured sales channel filters.

        if (
            channel === 'website' &&
            !product.website_visible
        ) {
            return false;
        }

        if (
            channel === 'epos' &&
            !product.epos_visible
        ) {
            return false;
        }

        if (
            channel === 'both' &&
            !(
                product.website_visible &&
                product.epos_visible
            )
        ) {
            return false;
        }

        if (
            channel === 'hidden' &&
            (
                product.website_visible ||
                product.epos_visible
            )
        ) {
            return false;
        }

        // Variant-level stock filters.

        if (
            stock === 'low' &&
            product.lowStock === 0
        ) {
            return false;
        }

        if (
            stock === 'out' &&
            product.outOfStock === 0
        ) {
            return false;
        }

        if (
            stock === 'healthy' &&
            (
                product.activeVariantCount === 0 ||
                product.lowStock > 0 ||
                product.outOfStock > 0
            )
        ) {
            return false;
        }

        if (
            stock === 'none' &&
            product.activeVariantCount !== 0
        ) {
            return false;
        }

        return true;

    });

    // Apply selected sorting.

    const sort = elements.sort.value;

    filtered.sort((a, b) => {

        switch (sort) {

            case 'name-desc':
                return b.name.localeCompare(a.name);

            case 'price-asc':
                return Number(a.base_price) -
                       Number(b.base_price);

            case 'price-desc':
                return Number(b.base_price) -
                       Number(a.base_price);

            case 'stock-asc':
                return a.stockTotal - b.stockTotal;

            case 'stock-desc':
                return b.stockTotal - a.stockTotal;

            case 'updated':
                return new Date(b.updated_at) -
                       new Date(a.updated_at);

            default:
                return a.name.localeCompare(b.name);

        }

    });

    return filtered;

}

// -----------------------------------------------------
// Product table rendering
// -----------------------------------------------------

function renderMessage(message) {

    elements.table.replaceChildren();

    const row = createElement('tr');

    const cell = createElement(
        'td',
        'product-empty-state',
        message
    );

    cell.colSpan = 8;

    row.appendChild(cell);

    elements.table.appendChild(row);

}

function renderProductRow(product) {

    const row = createElement('tr');

    // Product name and placeholder thumbnail.

    const productCell = createElement('td');

    const productWrapper = createElement(
        'div',
        'product-cell'
    );

    const thumbnail = createElement(
        'div',
        'product-thumbnail',
        'No image'
    );

    if (product.thumbnailURL) {
        const img = document.createElement('img'); img.src=product.thumbnailURL; img.alt=''; img.style.cssText='width:100%;height:100%;object-fit:cover'; thumbnail.replaceChildren(img);
    }
    const details = createElement(
        'div',
        'product-cell-details'
    );

    details.appendChild(
        createElement(
            'span',
            'product-cell-name',
            product.name
        )
    );

    const firstSku = product.variants[0]?.sku;

    details.appendChild(
        createElement(
            'span',
            'product-cell-sku',
            firstSku
                ? `${firstSku}${
                    product.variantCount > 1
                        ? ` +${product.variantCount - 1}`
                        : ''
                }`
                : 'No SKU assigned'
        )
    );

    productWrapper.append(
        thumbnail,
        details
    );

    productCell.appendChild(productWrapper);

    // Category.

    const categoryCell = createElement(
        'td',
        '',
        product.categoryActive
            ? product.categoryName
            : `${product.categoryName} (inactive)`
    );

    // Base price.

    const priceCell = createElement(
        'td',
        '',
        currency.format(
            Number(product.base_price)
        )
    );

    // Variant count.

    const variantCell = createElement(
        'td',
        '',
        `${product.activeVariantCount}/${product.variantCount} active`
    );

    // Inventory information.

    const stockCell = createElement('td');

    stockCell.appendChild(
        createElement(
            'span',
            'product-stock-total',
            `${product.stockTotal} units`
        )
    );

    if (product.lowStock > 0) {

        stockCell.appendChild(
            createElement(
                'span',
                'product-stock-alert low',
                `${product.lowStock} low stock`
            )
        );

    }

    if (product.outOfStock > 0) {

        stockCell.appendChild(
            createElement(
                'span',
                'product-stock-alert out',
                `${product.outOfStock} out of stock`
            )
        );

    }

    if (product.activeVariantCount === 0) {

        stockCell.appendChild(
            createElement(
                'span',
                'product-stock-alert',
                'No active variants'
            )
        );

    }

    // Configured channel visibility.

    const channelCell = createElement('td');

    const channelList = createElement(
        'div',
        'product-channel-list'
    );

    for (const [label, enabled] of [

        ['Website', product.website_visible],

        ['EPOS', product.epos_visible]

    ]) {

        channelList.appendChild(
            createElement(
                'span',
                `product-channel ${
                    enabled ? 'enabled' : 'disabled'
                }`,
                `${label}: ${enabled ? 'On' : 'Off'}`
            )
        );

    }

    channelCell.appendChild(channelList);

    // Product status.

    const statusCell = createElement('td');

    const status = product.status;

    statusCell.appendChild(
        createElement(
            'span',
            `product-status ${status}`,
            status.charAt(0).toUpperCase() +
            status.slice(1)
        )
    );


// Product editing and duplication.

const actionCell = createElement('td');

const editButton = createElement(
    'a',
    'product-edit-button',
    'Edit'
);

editButton.href =
    `product-editor.html?id=${
        encodeURIComponent(product.id)
    }`;

editButton.setAttribute(
    'aria-label',
    `Edit ${product.name}`
);

actionCell.appendChild(editButton);


    row.append(
        productCell,
        categoryCell,
        priceCell,
        variantCell,
        stockCell,
        channelCell,
        statusCell,
        actionCell
    );

    return row;

}

// -----------------------------------------------------
// Pagination
// -----------------------------------------------------

function renderProducts() {

    if (!state.loaded) {
        return;
    }

    const filtered = getFilteredProducts();

    const pageSize = Number(
        elements.pageSize.value
    );

    const pageCount = Math.max(
        1,
        Math.ceil(filtered.length / pageSize)
    );

    state.page = Math.max(
        1,
        Math.min(state.page, pageCount)
    );

    const start = (state.page - 1) * pageSize;

    const visible = filtered.slice(
        start,
        start + pageSize
    );

    elements.table.replaceChildren();

    if (visible.length === 0) {

        renderMessage(
            'No products match your current filters.'
        );

    } else {

        for (const product of visible) {

            elements.table.appendChild(
                renderProductRow(product)
            );

        }

    }

    setText(
        'product-result-count',
        `${filtered.length} of ${state.products.length} products`
    );

    setText(
        'pagination-summary',
        filtered.length === 0
            ? 'Showing 0 products'
            : `Showing ${start + 1}–${
                Math.min(
                    start + pageSize,
                    filtered.length
                )
            } of ${filtered.length} products`
    );

    setText(
        'page-indicator',
        `Page ${state.page} of ${pageCount}`
    );

    elements.previous.disabled =
        state.page <= 1;

    elements.next.disabled =
        state.page >= pageCount;

}

// -----------------------------------------------------
// Load live catalogue
// -----------------------------------------------------

async function loadProducts() {

    if (state.loading) {
        return;
    }

    state.loading = true;
    state.loaded = false;

    elements.refresh.disabled = true;
    elements.refresh.textContent = 'Refreshing...';

    elements.previous.disabled = true;
    elements.next.disabled = true;

    elements.error.hidden = true;

    setConnection('loading');

    renderMessage('Loading catalogue...');

    setText(
        'product-result-count',
        'Loading products...'
    );

    setText('pagination-summary', '');

    try {

        const profile = await getCurrentProfile();

        if (profile?.role !== ROLES.ADMIN) {

            throw new Error(
                'Administrator access required.'
            );

        }

        const [
            products,
            variants,
            categories,
            settingsResult
        ] = await Promise.all([

            fetchAllRows(
                'products',
                `id,
                 category_id,
                 name,
                 slug,
                 base_price,
                 status,
                 website_visible,
                 epos_visible,
                 updated_at`
            ),

            fetchAllRows(
                'product_variants',
                `id,
                 product_id,
                 sku,
                 stock_quantity,
                 is_active`
            ),

            fetchAllRows(
                'categories',
                'id, name, is_active'
            ),

            supabase
                .from('business_settings')
                .select('low_stock_threshold')
                .eq('id', 1)
                .single()

        ]);

        if (settingsResult.error) {
            throw settingsResult.error;
        }

        state.threshold =
            settingsResult.data.low_stock_threshold;

        state.categories = categories;

        state.products = prepareProducts(
            products,
            variants,
            categories
        );

        const images = await fetchAllRows('product_images','id,product_id,storage_path,image_url,is_primary,sort_order');
        images.sort((a,b)=>Number(b.is_primary)-Number(a.is_primary)||a.sort_order-b.sort_order);
        await Promise.all(state.products.map(async p=>{const image=images.find(i=>i.product_id===p.id); if(image)try{p.thumbnailURL=await imageURL(image);}catch{}}));
        state.loaded = true;

        populateCategories();

        updateStatistics();

        renderProducts();

        setConnection('connected');

        setText(
            'products-updated',
            `Last updated: ${
                new Date().toLocaleString('en-GB')
            }`
        );

    } catch (error) {

        console.error(
            'Product catalogue loading failed:',
            error.message
        );

        state.products = [];
        state.categories = [];
        state.loaded = false;

        for (const status of [
            'all',
            'active',
            'draft',
            'archived'
        ]) {

            setText(`count-${status}`, '—');

        }

        renderMessage(
            'Unable to retrieve the product catalogue.'
        );

        setText(
            'product-result-count',
            'Catalogue unavailable'
        );

        setText('pagination-summary', '');
        setText('products-updated', '');
        setText('page-indicator', 'Page —');

        setConnection('disconnected');

        elements.error.textContent =
            'Unable to load products. Check your ' +
            'connection and try refreshing.';

        elements.error.hidden = false;

    } finally {

        state.loading = false;

        elements.refresh.disabled = false;

        elements.refresh.textContent = 'Refresh';

    }

}

// -----------------------------------------------------
// Event listeners
// -----------------------------------------------------

function resetPageAndRender() {

    state.page = 1;

    renderProducts();

}

elements.search.addEventListener(
    'input',
    resetPageAndRender
);

for (const element of [

    elements.category,
    elements.status,
    elements.channel,
    elements.stock,
    elements.sort,
    elements.pageSize

]) {

    element.addEventListener(
        'change',
        resetPageAndRender
    );

}

elements.clear.addEventListener('click', () => {

    elements.search.value = '';

    elements.category.value = 'all';
    elements.status.value = 'all';
    elements.channel.value = 'all';
    elements.stock.value = 'all';
    elements.sort.value = 'name-asc';

    resetPageAndRender();

});

elements.previous.addEventListener('click', () => {

    state.page -= 1;

    renderProducts();

});

elements.next.addEventListener('click', () => {

    state.page += 1;

    renderProducts();

});

elements.refresh.addEventListener(
    'click',
    loadProducts
);

// Initialise after successful workspace authentication.

document.addEventListener(
    'justfit:workspace-ready',
    event => {

        if (
            event.detail.profile.role === ROLES.ADMIN
        ) {

            loadProducts();

        }

    }
);

// Handle authentication completing before this module.

const workspace = document.getElementById(
    'workspace'
);

if (!workspace.hidden) {

    loadProducts();

}
