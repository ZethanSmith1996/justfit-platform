// Customer authentication and account management.
import './components.js';
import { element, link, money, catalogue, productCard } from './storefront-data.js';
import { customer, checked } from './customer-session.js';
import { basketReady, readBasket } from './basket-store.js';
import { favouriteButton } from './favourites.js';
import { supabase } from './supabase-client.js';

const main = document.querySelector('#main-content');
const params = new URLSearchParams(location.search);
const feedback = element('p', '', 'purchase-notice');
feedback.setAttribute('role', 'status');
const destination = params.get('return') === 'checkout' ? 'checkout.html' : 'account.html';

function action(label, handler) {
    const button = element('button', label, 'btn btn-secondary');
    button.type = 'button';
    button.onclick = async () => {
        button.disabled = true;
        try {
            await handler();
        } catch (error) {
            feedback.textContent = error.message || 'Operation failed.';
        } finally {
            button.disabled = false;
        }
    };
    return button;
}

function formFor(fields, label, handler) {
    const form = element('form', null, 'purchase-panel');
    for (const [name, title, value = '', type = 'text', required = true] of fields) {
        const wrapper = element('label', title);
        const input = element('input');
        input.name = name;
        input.type = type;
        input.required = required;
        if (type === 'checkbox') input.checked = Boolean(value);
        else input.value = value || '';
        if (type === 'password') input.minLength = 8;
        wrapper.append(input);
        form.append(wrapper);
    }
    const submit = element('button', label, 'btn btn-primary');
    submit.type = 'submit';
    form.append(submit);
    form.onsubmit = async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
            await handler(Object.fromEntries(new FormData(form)));
        } catch (error) {
            feedback.textContent = error.message || 'Operation failed.';
        } finally {
            submit.disabled = false;
        }
    };
    return form;
}

function redirectURL() {
    return new URL('login.html?recovery=1', location.href).href;
}

async function login() {
    const recovery = params.has('recovery');
    if (recovery) {
        main.replaceChildren(element('h1', 'Reset password'), feedback,
            formFor([['password', 'New password', '', 'password']], 'Update password', async (v) => {
                if (!await customer()) throw new Error('Open a valid password recovery link.');
                await checked(supabase.auth.updateUser({ password: v.password }));
                location.replace('account.html');
            }));
        return;
    }
    if (await customer()) {
        location.replace(destination);
        return;
    }
    const panel = element('section', null, 'purchase-panel');
    const email = ['email', 'Email address', '', 'email'];
    const password = ['password', 'Password (at least 8 characters)', '', 'password'];
    function show(mode) {
        const fields = mode === 'register' ? [['first_name', 'First name'], ['last_name', 'Last name'], email, password] : mode === 'reset' ? [email] : [email, password];
        panel.replaceChildren(element('h2', mode === 'register' ? 'Create account' : mode === 'reset' ? 'Password recovery' : 'Sign in'),
            formFor(fields, mode === 'register' ? 'Register' : mode === 'reset' ? 'Send recovery email' : 'Sign in', async (v) => {
                if (mode === 'reset') {
                    await checked(supabase.auth.resetPasswordForEmail(v.email, { redirectTo: redirectURL() }));
                    feedback.textContent = 'If the account exists, a recovery email has been requested.';
                } else if (mode === 'register') {
                    const result = await checked(supabase.auth.signUp({ email: v.email, password: v.password, options: {
                        data: { first_name: v.first_name, last_name: v.last_name },
                        emailRedirectTo: new URL('login.html', location.href).href
                    } }));
                    if (result.session) location.replace(destination);
                    else feedback.textContent = 'Check your email to confirm registration.';
                } else {
                    await checked(supabase.auth.signInWithPassword({ email: v.email, password: v.password }));
                    if (!await customer()) throw new Error('Use the staff login for staff accounts.');
                    location.replace(destination);
                }
            }));
    }
    main.replaceChildren(element('h1', 'Your JustFit account'), feedback,
        action('Sign in', () => show('login')), action('Create account', () => show('register')),
        action('Forgot password', () => show('reset')), panel, link('Continue shopping', 'catalogue.html'));
    show('login');
}

async function accountPage() {
    const account = await customer();
    if (!account) {
        location.replace('login.html');
        return;
    }
    await basketReady;
    const { user, profile } = account;
    const panel = element('section', null, 'purchase-panel');
    const nav = element('nav', null, 'purchase-panel');
    const grid = element('div', null, 'purchase-layout');
    grid.append(panel, nav);
    main.replaceChildren(element('h1', 'My account'), feedback, grid);
    const refresh = () => location.reload();
    const profileUpdate = async (values) => {
        await checked(supabase.from('profiles').update(values).eq('id', user.id));
        feedback.textContent = 'Changes saved.';
    };
    const addressFields = [
        ['label', 'Address label'], ['recipient_name', 'Recipient name'],
        ['address_line_1', 'Address line 1'], ['address_line_2', 'Address line 2', '', 'text', false],
        ['town', 'Town'], ['county', 'County', '', 'text', false], ['postcode', 'Postcode']
    ];
    const sections = {
        'Overview': async () => {
            panel.append(element('h2', `Welcome, ${profile.first_name || 'customer'}`), element('p', user.email),
                link(`Basket (${readBasket().reduce((sum, row) => sum + row.quantity, 0)})`, 'basket.html'));
        },
        'Personal details': async () => {
            panel.append(formFor([['first_name', 'First name', profile.first_name], ['last_name', 'Last name', profile.last_name],
                ['phone', 'Telephone', profile.phone, 'tel', false]], 'Save details', profileUpdate));
        },
        'Saved addresses': async () => {
            const addresses = await checked(supabase.from('addresses').select('*').eq('user_id', user.id));
            for (const address of addresses) {
                const card = element('article', null, 'purchase-panel');
                card.append(element('h3', address.label + (address.is_default ? ' (default)' : '')),
                    element('p', `${address.recipient_name}, ${address.address_line_1}, ${address.town}, ${address.postcode}`),
                    action('Make default', async () => { await checked(supabase.rpc('set_default_address', { p_id: address.id })); await show('Saved addresses'); }),
                    action('Edit', () => {
                        card.append(formFor(addressFields.map(([key, title, , type, required]) => [key, title, address[key], type, required]), 'Save address', async (v) => {
                            await checked(supabase.from('addresses').update(v).eq('id', address.id).eq('user_id', user.id));
                            await show('Saved addresses');
                        }));
                    }), action('Remove', async () => {
                        if (!confirm('Remove this saved address?')) return;
                        await checked(supabase.from('addresses').delete().eq('id', address.id).eq('user_id', user.id));
                        await show('Saved addresses');
                    }));
                panel.append(card);
            }
            panel.append(element('h3', 'Add address'), formFor(addressFields, 'Add address', async (v) => {
                await checked(supabase.from('addresses').insert({ ...v, user_id: user.id, country: 'United Kingdom' }));
                await show('Saved addresses');
            }));
        },
        'Favourites': async () => {
            const saved = await checked(supabase.from('favourites').select('product_id').eq('user_id', user.id));
            const data = await catalogue();
            for (const row of saved) {
                const product = data.products.find((p) => p.id === row.product_id);
                const card = element('article', null, 'purchase-panel');
                card.append(product ? productCard(product) : element('p', 'Unavailable product'), favouriteButton(row.product_id));
                panel.append(card);
            }
            if (!saved.length) panel.append(element('p', 'No saved products yet.'));
        },
        'My orders': async () => {
            const orders = await checked(supabase.from('orders').select('*,order_items(*)').eq('customer_id', user.id).order('created_at', { ascending: false }));
            for (const order of orders) {
                const details = element('details');
                details.append(element('summary', `${order.order_reference} — ${money(order.total)} — ${order.status}`), element('p', new Date(order.created_at).toLocaleString('en-GB')));
                for (const item of order.order_items) {
                    details.append(element('p', `${item.quantity} × ${item.product_name} (${Object.values(item.selected_options || {}).join(' / ')}) — ${money(item.line_total)}`));
                }
                details.append(element('p', `Subtotal ${money(order.subtotal)} · Delivery ${money(order.delivery_charge)} · Total ${money(order.total)}`), element('p', `Simulated payment: ${order.payment_method}`));
                panel.append(details);
            }
            if (!orders.length) panel.append(element('p', 'No orders yet. Guest orders are not linked automatically.'));
        },
        'Preferences': async () => {
            panel.append(formFor([['marketing_consent', 'Receive marketing updates', profile.marketing_consent, 'checkbox', false]], 'Save consent', (v) => profileUpdate({ marketing_consent: Boolean(v.marketing_consent) })));
            const select = element('select');
            select.setAttribute('aria-label', 'Preferred simulated payment');
            for (const [value, label] of [['', 'No preference'], ['card', 'Card'], ['paypal', 'PayPal'], ['apple_pay', 'Apple Pay']]) {
                const option = element('option', label);
                option.value = value;
                select.append(option);
            }
            select.value = profile.preferred_payment_method || '';
            panel.append(element('h3', 'Simulated payment preference'), select, action('Save preference', () => profileUpdate({ preferred_payment_method: select.value || null })));
        },
        'Security': async () => {
            panel.append(formFor([['password', 'New password', '', 'password']], 'Change password', async (v) => {
                await checked(supabase.auth.updateUser({ password: v.password }));
                feedback.textContent = 'Password updated.';
            }));
        }
    };
    async function show(name) {
        panel.replaceChildren(element('h2', name));
        await sections[name]();
    }
    for (const name of Object.keys(sections)) nav.append(action(name, () => show(name)));
    nav.append(action('Sign out', async () => {
        sessionStorage.removeItem('justfit-receipt-v1');
        await checked(supabase.auth.signOut({ scope: 'local' }));
        location.replace('login.html');
    }));
    await show('Overview');
}

(document.body.dataset.page === 'login' ? login() : accountPage()).catch((error) => {
    main.replaceChildren(feedback, link('Return to shop', 'index.html'));
    feedback.textContent = error.message || 'Unable to load account.';
});
