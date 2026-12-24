// JustFit — Basket, simulated checkout and local order confirmation.
import { element, link, money, catalogue, picture, rpc } from './storefront-data.js';
import { branding } from './components.js';
import { readBasket, writeBasket, finishBasket, pendingKey, basketReady } from './basket-store.js';
import { customer, checked } from './customer-session.js';
import { supabase } from './supabase-client.js';

const main = document.querySelector('#main-content');
const receiptKey = 'justfit-receipt-v1';
const page = document.body.dataset.page;

function button(text, handler, primary = false) {
    const node = element('button', text, `btn btn-${primary ? 'primary' : 'secondary'}`);
    node.type = 'button';
    node.onclick = handler;
    return node;
}

function notice(text) {
    const node = element('p', text, 'purchase-notice');
    node.setAttribute('role', 'status');
    return node;
}

async function load() {
    await basketReady;
    const [data, brand] = await Promise.all([catalogue(), branding]);
    const lines = readBasket().map((row) => {
        const product = data.products.find((p) => p.variants.some((v) => v.id === row.variant_id));
        const variant = product?.variants.find((v) => v.id === row.variant_id);
        return {
            ...row, product, variant,
            price: Number(variant?.price_override ?? product?.base_price ?? 0),
            valid: Boolean(variant && row.quantity <= variant.stock_quantity)
        };
    });
    return { lines, brand };
}

function totals(lines, brand, method = 'standard') {
    const subtotal = Math.round(lines.reduce((sum, row) => sum + row.price * row.quantity, 0) * 100) / 100;
    const delivery = method === 'express' ? Number(brand.express_delivery_charge) :
        subtotal >= Number(brand.free_delivery_threshold) ? 0 : Number(brand.standard_delivery_charge);
    return { subtotal, delivery, total: subtotal + delivery };
}

function summary(panel, lines, brand, method = 'standard') {
    const value = totals(lines, brand, method);
    panel.replaceChildren(element('h2', 'Order summary'));
    for (const row of lines) {
        panel.append(element('p', `${row.quantity} × ${row.product?.name || 'Unavailable product'} — ${money(row.price * row.quantity)}`));
    }
    panel.append(element('p', `Subtotal: ${money(value.subtotal)}`),
        element('p', `Delivery: ${money(value.delivery)}`),
        element('p', `Total: ${money(value.total)}`, 'purchase-total'));
    const threshold = Number(brand.free_delivery_threshold);
    if (threshold > 0 && method === 'standard') {
        const progress = element('progress');
        progress.max = threshold;
        progress.value = Math.min(threshold, value.subtotal);
        progress.setAttribute('aria-label', 'Progress towards free standard delivery');
        panel.append(progress, element('p', value.subtotal >= threshold ? 'Free standard delivery unlocked.' :
            `${money(threshold - value.subtotal)} until free standard delivery.`));
    }
}

function layout(title) {
    const grid = element('div', null, 'purchase-layout');
    const left = element('section', null, 'purchase-panel');
    const right = element('aside', null, 'purchase-panel purchase-summary');
    grid.append(left, right);
    main.replaceChildren(link('Continue shopping', 'catalogue.html'), element('h1', title), grid);
    return { left, right };
}

async function basket() {
    const { lines, brand } = await load();
    const { left, right } = layout('Your basket');
    const feedback = notice('Stock and prices are checked again at checkout.');
    left.append(feedback);
    if (!lines.length) left.append(element('p', 'Your basket is empty.'));
    for (const row of lines) {
        const item = element('article', null, 'purchase-row');
        const details = element('div');
        const name = row.product?.name || 'Unavailable product';
        details.append(element('h3', name), element('p', row.variant?.values.map((v) => v.value).join(' / ') || ''),
            element('p', money(row.price)));
        if (!row.valid) details.append(notice('Unavailable or insufficient stock. Amend or remove this item.'));
        const quantity = element('input');
        quantity.type = 'number';
        quantity.min = '1';
        quantity.max = String(Math.min(1000, row.variant?.stock_quantity || 0));
        quantity.value = String(row.quantity);
        quantity.setAttribute('aria-label', `Quantity for ${name}`);
        quantity.disabled = !row.variant?.stock_quantity;
        const change = async (remove) => {
            try {
                const count = Number(quantity.value);
                if (!remove && (!Number.isInteger(count) || count < 1 || count > Number(quantity.max))) {
                    throw new Error('Choose a quantity within available stock.');
                }
                const rows = readBasket().filter((r) => r.variant_id !== row.variant_id);
                if (!remove) rows.push({ variant_id: row.variant_id, quantity: count });
                await writeBasket(rows);
                await basket();
            } catch (error) {
                feedback.textContent = error.message;
            }
        };
        item.append(picture(row.product?.images.find((i) => i.variant_id === row.variant_id) || row.product?.images[0], name),
            details, quantity, button('Update', () => change(false)), button('Remove', () => change(true)));
        left.append(item);
    }
    summary(right, lines, brand);
    if (lines.length && lines.every((r) => r.valid) || localStorage.getItem(pendingKey)) {
        right.append(link('Proceed to checkout', 'checkout.html', 'btn btn-primary'));
    }
}

function field(form, name, label, required = true, type = 'text') {
    const wrapper = element('label', label);
    const input = element('input');
    input.name = name;
    input.type = type;
    input.required = required;
    input.maxLength = 200;
    wrapper.append(input);
    form.append(wrapper);
    return input;
}

function choice(form, name, label, options) {
    const wrapper = element('label', label);
    const select = element('select');
    select.name = name;
    for (const [value, text] of options) {
        const option = element('option', text);
        option.value = value;
        select.append(option);
    }
    wrapper.append(select);
    form.append(wrapper);
    return select;
}

async function checkout() {
    const { lines, brand } = await load();
    const { left, right } = layout('Checkout');
    left.append(link('Return to basket', 'basket.html'), notice('Basket → Checkout → Confirmation. Demonstration only; no real payment is taken.'));
    if (localStorage.getItem(pendingKey)) {
        left.append(notice('A previous submission has an uncertain outcome. Do not place another order. Ask an administrator to check the request ID in the orders table: ' + localStorage.getItem(pendingKey)));
        return;
    }
    if (!lines.length || lines.some((r) => !r.valid)) {
        left.append(notice('Return to your basket to resolve unavailable items.'));
        return;
    }
    const account = await customer();
    if (!account) left.append(link('Sign in to use saved details', 'login.html?return=checkout'));
    const form = element('form');
    form.append(element('h2', 'Contact and delivery address'));
    field(form, 'name', 'Full name');
    field(form, 'email', 'Email address', true, 'email');
    field(form, 'address_line_1', 'Address line 1');
    field(form, 'address_line_2', 'Address line 2', false);
    field(form, 'town', 'Town or city');
    field(form, 'postcode', 'Postcode');
    form.append(element('p', 'United Kingdom delivery only.'));
    const delivery = choice(form, 'delivery', 'Delivery method', [['standard', 'Standard'], ['express', 'Express']]);
    choice(form, 'payment', 'Simulated payment method', [['card', 'Card'], ['paypal', 'PayPal'], ['apple_pay', 'Apple Pay']]);
    if (account) {
        form.elements.name.value = `${account.profile.first_name} ${account.profile.last_name}`.trim();
        form.elements.email.value = account.user.email;
        const addresses = await checked(supabase.from('addresses').select('*').eq('user_id', account.user.id).order('is_default', { ascending: false }));
        if (addresses.length) {
            const saved = choice(form, 'saved_address', 'Saved address', [['', 'Enter manually'], ...addresses.map((a) => [a.id, a.label])]);
            const apply = () => {
                const address = addresses.find((a) => a.id === saved.value);
                if (address) {
                    for (const key of ['address_line_1', 'address_line_2', 'town', 'postcode']) form.elements[key].value = address[key] || '';
                }
            };
            saved.onchange = apply;
            if (addresses[0].is_default) { saved.value = addresses[0].id; apply(); }
        }
        if (account.profile.preferred_payment_method) form.elements.payment.value = account.profile.preferred_payment_method;
    }
    const submit = element('button', 'Place simulated order', 'btn btn-primary');
    submit.type = 'submit';
    const feedback = notice('No card numbers or payment credentials are required.');
    form.append(feedback, submit);
    left.append(form);
    summary(right, lines, brand);
    delivery.onchange = () => summary(right, lines, brand, delivery.value);
    let busy = false;
    form.onsubmit = async (event) => {
        event.preventDefault();
        if (busy) return;
        busy = true;
        submit.disabled = true;
        let request;
        try {
            const values = Object.fromEntries(new FormData(form));
            for (const key of ['name', 'email', 'address_line_1', 'town', 'postcode']) {
                if (!values[key].trim()) throw new Error('Complete all required fields.');
            }
            const fresh = await load();
            if (fresh.lines.some((r) => !r.valid) || JSON.stringify(fresh.lines.map((r) => [r.variant_id, r.quantity, r.price])) !== JSON.stringify(lines.map((r) => [r.variant_id, r.quantity, r.price]))) {
                throw new Error('Your basket, price or stock has changed. Return to your basket.');
            }
            const current = totals(fresh.lines, fresh.brand, values.delivery);
            if (current.total !== totals(lines, brand, values.delivery).total) throw new Error('Delivery charges changed. Refresh checkout.');
            if (localStorage.getItem(pendingKey)) throw new Error('Another checkout is unresolved.');
            request = crypto.randomUUID();
            localStorage.setItem(pendingKey, request);
            const { data, error } = await supabase.rpc('process_sale', {
                p_request_id: request,
                p_channel: 'online',
                p_items: lines.map((r) => ({ variant_id: r.variant_id, quantity: r.quantity })),
                p_payment_method: values.payment,
                p_customer_name: values.name.trim(),
                p_customer_email: values.email.trim(),
                p_delivery_address: {
                    address_line_1: values.address_line_1.trim(),
                    address_line_2: values.address_line_2.trim(),
                    town: values.town.trim(), postcode: values.postcode.trim(), country: 'United Kingdom'
                },
                p_delivery_method: values.delivery
            });
            if (error) {
                // A database rejection is definitive; a network failure is not.
                if (/^(P0001|22\w{3}|23\w{3})$/.test(error.code || '') && !/already processed/i.test(error.message)) {
                    localStorage.removeItem(pendingKey);
                    request = null;
                }
                throw error;
            }
            if (!data?.success || data.duplicate_request) throw new Error('Order outcome requires verification.');
            // Keep only non-contact receipt details in this browser tab.
            sessionStorage.setItem(receiptKey, JSON.stringify({
                reference: data.order_reference, date: new Date().toISOString(),
                subtotal: data.subtotal, delivery: data.delivery_charge, total: data.total,
                method: values.delivery, payment: values.payment,
                items: lines.map((r) => ({ name: r.product.name, options: r.variant.values.map((v) => v.value).join(' / '), quantity: r.quantity, price: r.price }))
            }));
            await finishBasket();
            location.replace('confirmation.html');
        } catch (error) {
            feedback.textContent = request ? `Order outcome uncertain. Do not resubmit. Ask staff to check request ${request}.` : error.message || 'Checkout failed.';
        } finally {
            busy = false;
            submit.disabled = Boolean(localStorage.getItem(pendingKey));
        }
    };
}

function confirmation() {
    const receipt = JSON.parse(sessionStorage.getItem(receiptKey) || 'null');
    main.replaceChildren(element('h1', receipt ? 'Thank you for your order' : 'No order confirmation available'));
    if (receipt) {
        const panel = element('section', null, 'purchase-panel');
        panel.append(notice('Simulated order received. No payment was taken.'), element('h2', receipt.reference),
            element('p', new Date(receipt.date).toLocaleString('en-GB')));
        for (const item of receipt.items) {
            panel.append(element('p', `${item.quantity} × ${item.name} ${item.options} — ${money(item.price * item.quantity)}`));
        }
        panel.append(element('p', `Delivery (${receipt.method}): ${money(receipt.delivery)}`),
            element('p', `Subtotal: ${money(receipt.subtotal)}`), element('p', `Total: ${money(receipt.total)}`, 'purchase-total'),
            element('p', `Simulated payment: ${receipt.payment}`), element('p', 'Status: Received'));
        main.append(panel);
    }
    main.append(link('Continue shopping', 'catalogue.html', 'btn btn-primary'));
}

Promise.resolve().then(() => page === 'basket' ? basket() : page === 'checkout' ? checkout() : confirmation()).catch((error) => {
    main.replaceChildren(notice(error.message || 'Unable to load. Refresh to retry.'), link('Return to shop', 'catalogue.html'));
});
