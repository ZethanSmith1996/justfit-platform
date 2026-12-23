
import { supabase } from './supabase-client.js';

import {
    ROLES,
    getCurrentProfile
} from './auth.js';

// =====================================================
// JustFit CMS Dashboard
// =====================================================

let loading = false;

const refreshButton = document.getElementById(
    'dashboard-refresh'
);

const alertsBody = document.getElementById(
    'inventory-alerts'
);

const errorMessage = document.getElementById(
    'dashboard-error'
);

function setText(id, value) {

    document.getElementById(id).textContent =
        String(value);

}

// Display database connection status.

function setConnection(status) {

    const indicator = document.getElementById(
        'connection-indicator'
    );

    indicator.classList.remove(
        'connected',
        'disconnected'
    );

    if (status === 'connected') {

        indicator.classList.add('connected');

        setText(
            'connection-status',
            'Database connected'
        );

    } else if (status === 'disconnected') {

        indicator.classList.add('disconnected');

        setText(
            'connection-status',
            'Unable to retrieve dashboard data'
        );

    } else {

        setText(
            'connection-status',
            'Connecting to database...'
        );

    }

}

// Retrieve all rows using pagination.
// This avoids silently truncating larger catalogues
// at the database API's default row limit.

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

// Render inventory alerts using safe DOM methods.

function renderInventoryAlerts(variants, products) {

    alertsBody.replaceChildren();

    setText(
        'inventory-alert-count',
        `${variants.length} variants`
    );

    if (variants.length === 0) {

        const row = document.createElement('tr');
        const cell = document.createElement('td');

        cell.colSpan = 4;
        cell.textContent =
            'No inventory alerts. Stock levels are healthy.';

        row.appendChild(cell);
        alertsBody.appendChild(row);

        return;

    }

    const sorted = [...variants].sort(
        (a, b) =>
            a.stock_quantity - b.stock_quantity ||
            a.sku.localeCompare(b.sku)
    );

    for (const variant of sorted) {

        const row = document.createElement('tr');

        const productCell =
            document.createElement('td');

        productCell.textContent =
            products.get(variant.product_id)?.name
            ?? 'Unknown product';

        const skuCell =
            document.createElement('td');

        skuCell.textContent = variant.sku;

        const stockCell =
            document.createElement('td');

        stockCell.textContent =
            variant.stock_quantity;

        const statusCell =
            document.createElement('td');

        const status =
            document.createElement('span');

        const outOfStock =
            variant.stock_quantity === 0;

        status.className = outOfStock
            ? 'inventory-status out'
            : 'inventory-status low';

        status.textContent = outOfStock
            ? 'Out of stock'
            : 'Low stock';

        statusCell.appendChild(status);

        row.append(
            productCell,
            skuCell,
            stockCell,
            statusCell
        );

        alertsBody.appendChild(row);

    }

}

// Clear statistics if a refresh fails.

function clearDashboard() {

    [
        'stat-products',
        'stat-variants',
        'stat-low-stock',
        'stat-out-of-stock'
    ].forEach(id => setText(id, '—'));

    setText('inventory-alert-count', 'Unavailable');
    setText('dashboard-updated', '');
    setText(
        'stock-threshold-label',
        'Inventory threshold unavailable'
    );

    alertsBody.replaceChildren();

    const row = document.createElement('tr');
    const cell = document.createElement('td');

    cell.colSpan = 4;
    cell.textContent =
        'Inventory data could not be retrieved.';

    row.appendChild(cell);
    alertsBody.appendChild(row);

}

// Retrieve and calculate live dashboard statistics.

async function loadDashboard() {

    if (loading) {
        return;
    }

    loading = true;

    refreshButton.disabled = true;
    refreshButton.textContent = 'Refreshing...';

    errorMessage.hidden = true;

    setConnection('loading');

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
            settingsResult
        ] = await Promise.all([

            fetchAllRows(
                'products',
                'id, name, status'
            ),

            fetchAllRows(
                'product_variants',
                'id, product_id, sku, stock_quantity, is_active'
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

        const threshold =
            settingsResult.data.low_stock_threshold;

        const activeProducts = products.filter(
            product => product.status === 'active'
        );

        const productMap = new Map(
            activeProducts.map(
                product => [product.id, product]
            )
        );

        const activeVariants = variants.filter(
            variant =>
                variant.is_active &&
                productMap.has(variant.product_id)
        );

        const lowStock = activeVariants.filter(
            variant =>
                variant.stock_quantity > 0 &&
                variant.stock_quantity <= threshold
        );

        const outOfStock = activeVariants.filter(
            variant =>
                variant.stock_quantity === 0
        );

        setText(
            'stat-products',
            activeProducts.length
        );

        setText(
            'stat-variants',
            activeVariants.length
        );

        setText(
            'stat-low-stock',
            lowStock.length
        );

        setText(
            'stat-out-of-stock',
            outOfStock.length
        );

        setText(
            'stock-threshold-label',
            `1–${threshold} units remaining`
        );

        renderInventoryAlerts(
            [...outOfStock, ...lowStock],
            productMap
        );

        const firstName =
            profile.first_name?.trim();

        setText(
            'dashboard-welcome',
            firstName
                ? `Welcome, ${firstName}`
                : 'Welcome to JustFit'
        );

        setConnection('connected');

        const updated = new Date().toLocaleString(
            'en-GB',
            {
                dateStyle: 'short',
                timeStyle: 'medium'
            }
        );

        setText(
            'dashboard-updated',
            `Last updated: ${updated}`
        );

    } catch (error) {

        console.error(
            'Dashboard loading failed:',
            error.message
        );

        clearDashboard();

        setConnection('disconnected');

        errorMessage.textContent =
            'Unable to load dashboard data. ' +
            'Check your connection and try refreshing.';

        errorMessage.hidden = false;

    } finally {

        loading = false;

        refreshButton.disabled = false;
        refreshButton.textContent =
            'Refresh dashboard';

    }

}

// Initialise after workspace authentication.

document.addEventListener(
    'justfit:workspace-ready',
    event => {

        if (
            event.detail.profile.role === ROLES.ADMIN
        ) {
            loadDashboard();
        }

    }
);

// Manual dashboard refresh.

refreshButton.addEventListener(
    'click',
    loadDashboard
);

// Handle cases where authentication completed
// before this module registered its event listener.

const workspace = document.getElementById(
    'workspace'
);

if (!workspace.hidden) {
    loadDashboard();
}
