// JustFit — Shared storefront navigation and branding
import { element, link, safeURL, settings, content } from './storefront-data.js';

import { customer } from './customer-session.js';
import { readBasket, basketReady } from './basket-store.js';

function contrast(hex) {
    const channels = hex.slice(1).match(/../g).map((v) => parseInt(v, 16) / 255);
    const luminance = channels.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return luminance[0] * 0.2126 + luminance[1] * 0.7152 + luminance[2] * 0.0722 > 0.179 ? '#171717' : '#ffffff';
}

export const branding = settings().then((data) => {
    const root = document.documentElement.style;
    for (const key of ['primary', 'secondary', 'background', 'text']) {
        const value = data[`${key}_colour`];
        if (/^#[0-9a-f]{6}$/i.test(value || '')) root.setProperty(`--colour-${key}`, value);
    }
    for (const key of ['primary', 'secondary']) {
        const value = data[`${key}_colour`];
        if (/^#[0-9a-f]{6}$/i.test(value || '')) root.setProperty(`--on-${key}`, contrast(value));
    }
    for (const key of ['heading', 'body']) {
        const value = data[`${key}_font`];
        if (/^[\w -]{1,60}$/.test(value || '')) root.setProperty(`--${key}-font`, `"${value}", Arial, sans-serif`);
    }
    if (safeURL(data.favicon_url)) {
        const favicon = element('link');
        favicon.rel = 'icon';
        favicon.href = safeURL(data.favicon_url);
        document.head.append(favicon);
    }
    return data;
});

function logo(data) {
    const name = data.business_name || 'JustFit';
    const anchor = link('', 'index.html', 'logo');
    anchor.setAttribute('aria-label', `${name} homepage`);
    if (safeURL(data.logo_url)) {
        const image = element('img');
        image.src = safeURL(data.logo_url);
        image.alt = name;
        anchor.append(image);
    } else if (name === 'JustFit') {
        anchor.append('Just', element('span', 'Fit'));
    } else {
        anchor.textContent = name;
    }
    return anchor;
}

async function render() {
    const [brand, navigation] = await Promise.all([branding, content('global')]);
    const header = document.querySelector('#site-header');
    const footer = document.querySelector('#site-footer');
    if (header) {
        const bar = element('header', null, 'site-header');
        const inner = element('div', null, 'container header-inner');
        const toggle = element('button', 'Menu', 'menu-toggle');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-controls', 'main-nav');
        const nav = element('nav', null, 'main-nav');
        nav.id = 'main-nav';
        nav.setAttribute('aria-label', 'Main navigation');
        for (const section of navigation) {
            for (const item of section.content.items || []) {
                if (safeURL(item.url)) nav.append(link(item.label, item.url));
            }
        }
        toggle.onclick = () => toggle.setAttribute('aria-expanded', String(nav.classList.toggle('is-open')));
        const actions = element('div', null, 'header-actions');
        const form = element('form', null, 'search-form');
        form.action = 'catalogue.html';
        const input = element('input');
        input.type = 'search';
        input.name = 'search';
        input.placeholder = 'Search products';
        input.setAttribute('aria-label', 'Search products');
        form.append(input);
        const basket = link('Basket', 'basket.html');
        const updateCount = () => {
            try {
                basket.textContent = `Basket (${readBasket().reduce((sum, row) => sum + row.quantity, 0)})`;
            } catch {
                basket.textContent = 'Basket';
            }
        };
        basketReady.then(updateCount).catch(() => { basket.textContent = 'Basket (unavailable)'; });
        window.addEventListener('justfit:basket-change', updateCount);
        window.addEventListener('storage', updateCount);
        const accountLink = link('Account', 'login.html');
        customer().then((value) => {
            if (value) accountLink.href = 'account.html';
        }).catch(() => {});
        actions.append(form, basket, accountLink);
        inner.append(toggle, logo(brand), nav, actions);
        bar.append(inner);
        header.replaceChildren(bar);
    }
    if (footer) {
        const bar = element('footer', null, 'site-footer');
        const inner = element('div', null, 'container footer-inner');
        const details = element('div');
        details.append(logo(brand), element('p', brand.tagline || ''));
        if (brand.contact_email) details.append(element('p', brand.contact_email));
        if (brand.contact_phone) details.append(element('p', brand.contact_phone));
        const nav = element('nav', null, 'footer-links');
        nav.setAttribute('aria-label', 'Footer navigation');
        for (const [key, label] of [['about','About Us'],['delivery','Delivery & Returns'],['faq','FAQs'],['contact','Contact Us'],['privacy','Privacy Policy'],['terms','Terms & Conditions']]) {
            nav.append(link(label, `information.html?page=${key}`));
        }
        inner.append(details, nav);
        bar.append(inner);
        footer.replaceChildren(bar);
    }
}

render().catch(() => {
    const header = document.querySelector('#site-header');
    if (header) header.replaceChildren(link('Home', 'index.html'), element('p', 'Navigation unavailable. Refresh to retry.'));
});
