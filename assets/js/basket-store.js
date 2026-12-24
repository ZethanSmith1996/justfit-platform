// Guest storage and authenticated basket synchronisation.
import { supabase } from './supabase-client.js';
import { customer, checked } from './customer-session.js';

const key = 'justfit-basket-v1';
export const pendingKey = 'justfit-pending-sale-v1';
let account = null;
let cloud = [];
let busy = false;

function sorted(rows) {
    return [...rows].sort((a, b) => a.variant_id.localeCompare(b.variant_id));
}

function guestRows() {
    const rows = JSON.parse(localStorage.getItem(key) || '[]');
    return rows.filter((row) => typeof row.variant_id === 'string' &&
        Number.isInteger(row.quantity) && row.quantity > 0 && row.quantity <= 1000);
}

export function readBasket() {
    return account ? cloud.map((row) => ({ ...row })) : guestRows();
}

async function fetchCloud() {
    const basket = await checked(supabase.from('baskets').select('id').eq('user_id', account.user.id).maybeSingle());
    return basket ? sorted(await checked(supabase.from('basket_items').select('variant_id,quantity').eq('basket_id', basket.id))) : [];
}

async function saveCloud(rows) {
    await checked(supabase.rpc('save_customer_basket', { p_expected: cloud, p_items: sorted(rows) }));
    cloud = sorted(rows);
}

export const basketReady = (async () => {
    account = await customer();
    if (account) {
        cloud = await fetchCloud();
        // Merge using maximum quantity, so retrying a merge is idempotent.
        const guest = guestRows();
        if (guest.length && !localStorage.getItem(pendingKey)) {
            const merged = new Map(cloud.map((row) => [row.variant_id, row.quantity]));
            for (const row of guest) {
                merged.set(row.variant_id, Math.max(merged.get(row.variant_id) || 0, row.quantity));
            }
            await saveCloud([...merged].map(([variant_id, quantity]) => ({ variant_id, quantity })));
            localStorage.removeItem(key);
        }
    }
    window.dispatchEvent(new Event('justfit:basket-change'));
})();

export async function writeBasket(rows) {
    await basketReady;
    if (busy || localStorage.getItem(pendingKey)) throw new Error('Basket is busy or checkout is unresolved.');
    busy = true;
    try {
        if (account) await saveCloud(rows);
        else localStorage.setItem(key, JSON.stringify(rows));
        window.dispatchEvent(new Event('justfit:basket-change'));
    } finally {
        busy = false;
    }
}

export async function addToBasket(id, quantity, stock) {
    await basketReady;
    const rows = readBasket();
    const existing = rows.find((row) => row.variant_id === id);
    const total = (existing?.quantity || 0) + quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || total > stock || total > 1000) {
        throw new Error('Requested quantity exceeds available stock or the purchase limit.');
    }
    if (existing) existing.quantity = total;
    else rows.push({ variant_id: id, quantity });
    if (rows.length > 100) throw new Error('Basket limit reached.');
    await writeBasket(rows);
}

export async function finishBasket() {
    if (account) await saveCloud([]);
    else localStorage.removeItem(key);
    localStorage.removeItem(pendingKey);
    window.dispatchEvent(new Event('justfit:basket-change'));
}
