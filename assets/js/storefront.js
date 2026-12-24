// JustFit — Homepage, catalogue, product and information views
import { element, link, money, safeURL, catalogue, content, picture, productCard } from './storefront-data.js';
import { addToBasket } from './basket-store.js';
import { favouriteButton } from './favourites.js';
import { branding } from './components.js';

const main = document.querySelector('#main-content');
const params = new URLSearchParams(location.search);

function section(heading) {
    const node = element('section', null, 'container featured-section');
    if (heading) node.append(element('h2', heading));
    return node;
}

function grid(products) {
    const node = element('div', null, 'product-grid');
    node.append(...products.map(productCard));
    if (!products.length) node.append(element('p', 'No products available.'));
    return node;
}

async function home() {
    const [sections, data] = await Promise.all([content('home'), catalogue()]);
    main.replaceChildren();
    for (const row of sections) {
        const c = row.content;
        if (row.section_type === 'hero') {
            const hero = element('section', null, 'hero');
            const copy = element('div', null, 'hero-content');
            copy.append(element('p', c.eyebrow, 'eyebrow'), element('h1', c.heading), element('p', c.description));
            if (safeURL(c.button_url)) copy.append(link(c.button_text || 'Shop now', c.button_url, 'btn btn-primary'));
            hero.append(copy, picture({ image_url: c.image_url, alt_text: c.image_alt }, 'Campaign image', 'hero-image'));
            main.append(hero);
        } else if (row.section_type === 'reassurance') {
            const bar = element('section', null, 'reassurance-bar');
            for (const item of c.items || []) bar.append(element('span', item.text));
            main.append(bar);
        } else if (row.section_type === 'category_shortcuts') {
            const block = section(c.heading);
            const cards = element('div', null, 'category-grid');
            for (const id of c.category_ids || []) {
                const category = data.categories.find((x) => x.id === id);
                if (!category) continue;
                const card = link('', `catalogue.html?category=${encodeURIComponent(category.slug)}`);
                card.append(picture({ image_url: category.image_url }, category.name), element('h3', category.name));
                cards.append(card);
            }
            block.append(cards);
            main.append(block);
        } else if (row.section_type === 'featured_products') {
            const block = section(c.heading);
            block.append(grid((c.product_ids || []).map((id) => data.products.find((p) => p.id === id)).filter((p) => p?.is_featured)));
            main.append(block);
        }
    }
    if (!main.children.length) main.append(element('p', 'Welcome. Browse our catalogue.'), link('Shop products', 'catalogue.html'));
}

function control(parent, label, choices, initial = '') {
    const wrapper = element('label', label, 'shop-field');
    const select = element('select');
    for (const [value, text] of choices) {
        const option = element('option', text);
        option.value = value;
        select.append(option);
    }
    select.value = initial;
    if (select.selectedIndex < 0) select.selectedIndex = 0;
    wrapper.append(select);
    parent.append(wrapper);
    return select;
}

async function browse() {
    const data = await catalogue();
    const block = section();
    block.append(link('Home', 'index.html'), element('h1', 'Shop products'));
    const layout = element('div', null, 'catalogue-layout');
    const filters = element('aside', null, 'shop-filters');
    const results = element('div');
    const searchLabel = element('label', 'Search', 'shop-field');
    const search = element('input');
    search.type = 'search';
    search.value = params.get('search') || '';
    searchLabel.append(search);
    filters.append(searchLabel);
    const category = control(filters, 'Category', [['','All categories'], ...data.categories.map((c) => [c.slug,c.name])], params.get('category') || '');
    const stock = control(filters, 'Availability', [['','All'],['in','In stock']]);
    const optionPanel = element('div');
    filters.append(optionPanel);
    const clear = element('button', 'Clear filters', 'btn btn-secondary');
    filters.append(clear);
    const toolbar = element('div', null, 'shop-toolbar');
    const count = element('p');
    const sort = control(toolbar, 'Sort by', [['name','Name A–Z'],['low','Price low to high'],['high','Price high to low'],['new','Newest']], params.get('collection') === 'new' ? 'new' : 'name');
    const view = control(toolbar, 'View', [['grid','Grid'],['list','List']]);
    toolbar.prepend(count);
    const cards = element('div');
    const paging = element('div', null, 'shop-toolbar');
    results.append(toolbar, cards, paging);
    layout.append(filters, results);
    block.append(layout);
    main.replaceChildren(block);
    let page = 1;
    let optionControls = [];
    function base() {
        return data.products.filter((p) => (!category.value || data.categories.some((c) => c.id === p.category_id && c.slug === category.value)) &&
            (params.get('collection') !== 'sale' || p.variants.some((v) => v.price_override != null && Number(v.price_override) < Number(p.base_price))));
    }
    function buildOptions() {
        optionPanel.replaceChildren();
        const groups = new Map();
        for (const p of base()) for (const v of p.variants) for (const value of v.values) {
            if (!groups.has(value.option_id)) groups.set(value.option_id, { name: value.option.name, values: new Map() });
            groups.get(value.option_id).values.set(value.id, value.value);
        }
        optionControls = [...groups.values()].map((g) => control(optionPanel, g.name, [['','Any'], ...g.values]));
        optionControls.forEach((input) => input.onchange = reset);
    }
    function render() {
        const term = search.value.trim().toLowerCase();
        const selected = optionControls.map((c) => c.value).filter(Boolean);
        const list = base().filter((p) => `${p.name} ${p.description || ''}`.toLowerCase().includes(term) &&
            ((!selected.length && !stock.value) || p.variants.some((v) => (!stock.value || v.stock_quantity > 0) && selected.every((id) => v.values.some((x) => x.id === id)))));
        list.sort((a,b) => sort.value === 'low' ? a.price-b.price : sort.value === 'high' ? b.price-a.price : sort.value === 'new' ? new Date(b.created_at)-new Date(a.created_at) : a.name.localeCompare(b.name));
        const pages = Math.max(1, Math.ceil(list.length / 12));
        page = Math.min(page, pages);
        count.textContent = `${list.length} products`;
        const display = grid(list.slice((page-1)*12, page*12));
        if (view.value === 'list') display.classList.add('product-list');
        cards.replaceChildren(display);
        const previous = element('button', 'Previous', 'btn btn-secondary');
        const next = element('button', 'Next', 'btn btn-secondary');
        previous.disabled = page === 1;
        next.disabled = page === pages;
        previous.onclick = () => { page--; render(); };
        next.onclick = () => { page++; render(); };
        paging.replaceChildren(previous, element('span', `Page ${page} of ${pages}`), next);
    }
    function reset() { page = 1; render(); }
    category.onchange = () => { buildOptions(); reset(); };
    search.oninput = reset;
    stock.onchange = sort.onchange = view.onchange = reset;
    clear.onclick = () => {
        params.delete('collection');
        history.replaceState(null, '', 'catalogue.html');
        category.value = stock.value = search.value = '';
        buildOptions(); reset();
    };
    buildOptions(); render();
}

async function productPage() {
    const data = await catalogue();
    const product = data.products.find((p) => p.id === params.get('id') || p.slug === params.get('slug'));
    if (!product) throw new Error('This product is unavailable.');
    const block = section();
    block.append(link('Home', 'index.html'), ' / ', link('Shop', 'catalogue.html'), ' / ', product.name);
    const layout = element('div', null, 'product-detail');
    const gallery = element('div');
    const details = element('div');
    details.append(element('h1', product.name));
    const price = element('p', money(product.price), 'detail-price');
    details.append(price, element('p', product.description || ''));
    const groups = new Map();
    for (const v of product.variants) for (const value of v.values) {
        if (!groups.has(value.option_id)) groups.set(value.option_id, { option: value.option, values: new Map() });
        groups.get(value.option_id).values.set(value.id, value);
    }
    const selected = new Map();
    const buttons = [];
    for (const [id, group] of groups) {
        const fieldset = element('fieldset', null, 'variant-options');
        fieldset.append(element('legend', group.option.name));
        for (const value of [...group.values.values()].sort((a,b) => a.sort_order-b.sort_order)) {
            const button = element('button', value.value, 'variant-choice');
            button.type = 'button';
            if (group.option.display_type === 'swatch' && /^#[0-9a-f]{6}$/i.test(value.colour_hex || '')) button.style.borderBottom = `5px solid ${value.colour_hex}`;
            button.onclick = () => { selected.set(id, value.id); update(); };
            buttons.push({ button, id, value });
            if (params.get('value') === value.id) selected.set(id, value.id);
            fieldset.append(button);
        }
        details.append(fieldset);
    }
    const status = element('p');
    status.setAttribute('role', 'status');
    const quantityLabel = element('label', 'Quantity', 'shop-field');
    const quantity = element('input');
    quantity.type = 'number'; quantity.min = '1'; quantity.value = '1'; quantity.step = '1';
    quantityLabel.append(quantity);
    const add = element('button', 'Add to basket', 'btn btn-primary');
    add.disabled = true;
    const feedback = element('p');
    feedback.setAttribute('role', 'status');
    details.append(status, quantityLabel, add, favouriteButton(product.id), feedback, link('View basket', 'basket.html'));
    add.onclick = async () => {
        add.disabled = true;
        try {
            const id = add.dataset.variantId;
            const count = Number(quantity.value);
            const fresh = await catalogue();
            const variant = fresh.products.find((p) => p.id === product.id)?.variants.find((v) => v.id === id);
            if (!variant) throw new Error('This variant is no longer available.');
            await addToBasket(id, count, variant.stock_quantity);
            feedback.textContent = 'Added to your basket.';
        } catch (error) {
            feedback.textContent = error.message || 'Unable to add product.';
        } finally {
            update();
        }
    };
    function showGallery(variant) {
        const images = product.images.filter((i) => !i.variant_id || i.variant_id === variant?.id);
        const preferred = images.find((i) => i.variant_id && i.variant_id === variant?.id) || images[0];
        const large = element('div');
        const show = (image) => large.replaceChildren(picture(image, product.name));
        show(preferred);
        const thumbs = element('div', null, 'gallery-thumbnails');
        images.forEach((image, index) => {
            const button = element('button');
            button.setAttribute('aria-label', `View image ${index+1}`);
            button.append(picture(image, `Image ${index+1}`));
            button.onclick = () => show(image);
            thumbs.append(button);
        });
        gallery.replaceChildren(large, thumbs);
    }
    function update() {
        const matching = product.variants.filter((v) => [...selected.values()].every((id) => v.values.some((x) => x.id === id)));
        const variant = selected.size === groups.size ? matching[0] : null;
        for (const { button, id, value } of buttons) {
            button.setAttribute('aria-pressed', String(selected.get(id) === value.id));
        }
        price.textContent = money(variant?.price_override ?? (variant ? product.base_price : product.price));
        status.textContent = variant ? (variant.stock_quantity > 0 ? `${variant.stock_quantity} in stock` : 'Out of stock') : matching.length ? 'Select all options to check availability.' : 'This combination is unavailable. Choose different options.';
        quantity.disabled = !variant || variant.stock_quantity < 1;
        quantity.max = String(variant?.stock_quantity || 1);
        quantity.value = String(Math.max(1, Math.min(Number(quantity.value) || 1, variant?.stock_quantity || 1)));
        // Enable purchase only for a complete, available variant.
        add.dataset.variantId = variant?.id || '';
        add.disabled = !variant || variant.stock_quantity < 1;
        showGallery(variant);
    }
    layout.append(gallery, details);
    block.append(layout, element('h2', 'Related products'), grid(data.products.filter((p) => p.id !== product.id && p.category_id === product.category_id).slice(0,4)));
    main.replaceChildren(block);
    update();
}

async function information() {
    const page = params.get('page');
    if (!['about','contact','delivery','faq','privacy','terms'].includes(page)) throw new Error('Page not found.');
    const sections = await content(page);
    const block = section();
    if (!sections.length) block.append(element('h1', 'Page not currently published'));
    for (const row of sections) {
        const c = row.content;
        block.append(element('h1', c.heading), element('p', c.body, 'information-text'));
        for (const item of c.items || []) {
            const details = element('details');
            details.append(element('summary', item.question), element('p', item.answer));
            block.append(details);
        }
    }
    if (page === 'contact' && sections.length) {
        const brand = await branding;
        block.append(element('p', brand.contact_email), element('p', brand.contact_phone));
        block.append(element('p', Object.values(brand.business_address || {}).filter(Boolean).join(', ')));
        for (const [day, hours] of Object.entries(brand.opening_hours || {})) block.append(element('p', `${day}: ${hours}`));
    }
    main.replaceChildren(block);
}

const pages = { home, catalogue: browse, product: productPage, information };
Promise.resolve().then(() => pages[document.body.dataset.page]()).catch((error) => {
    const message = element('p', error.message || 'Unable to load the shop. Please refresh.', 'shop-error');
    message.setAttribute('role', 'alert');
    main.replaceChildren(message, link('Return to catalogue', 'catalogue.html'));
});
