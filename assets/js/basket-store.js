// Guest basket: store identifiers and quantities, never authoritative prices.
const key = 'justfit-basket-v1';
export const pendingKey = 'justfit-pending-sale-v1';

export function readBasket() {
    const rows = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(rows)) throw new Error('Invalid saved basket.');
    return rows.filter((row) => typeof row.variant_id === 'string' &&
        Number.isInteger(row.quantity) && row.quantity > 0 && row.quantity <= 1000);
}

export function writeBasket(rows) {
    if (localStorage.getItem(pendingKey)) {
        throw new Error('A checkout is unresolved. Return to checkout before changing your basket.');
    }
    localStorage.setItem(key, JSON.stringify(rows));
    window.dispatchEvent(new Event('justfit:basket-change'));
}

export function addToBasket(id, quantity, stock) {
    const rows = readBasket();
    const existing = rows.find((row) => row.variant_id === id);
    const total = (existing?.quantity || 0) + quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || total > stock || total > 1000) {
        throw new Error('Requested quantity exceeds available stock or the purchase limit.');
    }
    if (existing) existing.quantity = total;
    else rows.push({ variant_id: id, quantity });
    if (rows.length > 100) throw new Error('Basket limit reached.');
    writeBasket(rows);
}

export function finishBasket() {
    localStorage.removeItem(key);
    localStorage.removeItem(pendingKey);
    window.dispatchEvent(new Event('justfit:basket-change'));
}
