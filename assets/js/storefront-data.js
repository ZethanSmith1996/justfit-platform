// JustFit — Public catalogue and content access
import { supabase } from './supabase-client.js';

export function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
}

export function safeURL(value) {
    if (!value) return null;
    try {
        const url = new URL(value, document.baseURI);
        return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
    } catch {
        return null;
    }
}

export function link(text, href, className) {
    const node = element('a', text, className);
    node.href = safeURL(href) || '#';
    return node;
}

export function money(value) {
    return new Intl.NumberFormat('en-GB', {
        style: 'currency', currency: 'GBP'
    }).format(value);
}

export async function rpc(name, args = {}) {
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data;
}

async function rows(table, columns, order = ['id']) {
    const result = [];
    for (let offset = 0; ; offset += 500) {
        let query = supabase.from(table).select(columns);
        for (const key of order) query = query.order(key);
        const { data, error } = await query.range(offset, offset + 499);
        if (error) throw error;
        result.push(...data);
        if (data.length < 500) return result;
    }
}

export const settings = () => rpc('get_public_business_settings');
export const content = (page) => rpc('get_published_content', { p_page_key: page });

export async function catalogue() {
    const [categories, products, variants, options, values, associations, images] = await Promise.all([
        rows('categories', 'id,name,slug,description,image_url,is_active,sort_order'),
        rows('products', 'id,category_id,name,slug,description,base_price,status,website_visible,is_featured,created_at'),
        rows('product_variants', 'id,product_id,sku,price_override,stock_quantity,is_active'),
        rows('options', 'id,name,display_type'),
        rows('option_values', 'id,option_id,value,colour_hex,sort_order'),
        rows('variant_option_values', 'variant_id,option_id,option_value_id', ['variant_id','option_id']),
        rows('product_images', 'id,product_id,variant_id,image_url,storage_path,alt_text,sort_order,is_primary')
    ]);
    // Staff sessions can see additional rows under RLS; explicitly restrict the storefront.
    const activeCategories = categories.filter((c) => c.is_active);
    const visible = products.filter((p) => p.status === 'active' && p.website_visible &&
        (!p.category_id || activeCategories.some((c) => c.id === p.category_id)));
    const optionMap = new Map(options.map((o) => [o.id, o]));
    const valueMap = new Map(values.map((v) => [v.id, v]));
    for (const product of visible) {
        product.variants = variants.filter((v) => v.product_id === product.id && v.is_active);
        for (const variant of product.variants) {
            variant.values = associations.filter((a) => a.variant_id === variant.id)
                .map((a) => ({ ...valueMap.get(a.option_value_id), option: optionMap.get(a.option_id) }))
                .filter((v) => v.id && v.option);
        }
        product.images = images.filter((i) => i.product_id === product.id &&
            (!i.variant_id || product.variants.some((v) => v.id === i.variant_id)))
            .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order);
        product.price = product.variants.length ? Math.min(...product.variants.map((v) => Number(v.price_override ?? product.base_price))) : Number(product.base_price);
    }
    return { categories: activeCategories.sort((a,b) => a.sort_order - b.sort_order), products: visible };
}

export async function imageURL(image) {
    if (!image) return null;
    if (!image.storage_path) return safeURL(image.image_url);
    const { data, error } = await supabase.storage.from('product-images').createSignedUrl(image.storage_path, 600);
    return error ? null : safeURL(data.signedUrl);
}

export function picture(image, fallback, className = 'shop-picture') {
    const wrapper = element('div', fallback, className);
    imageURL(image).then((url) => {
        if (!url) return;
        const img = element('img');
        img.alt = image.alt_text || fallback;
        img.loading = 'lazy';
        img.addEventListener('error', () => wrapper.replaceChildren(document.createTextNode(fallback)));
        img.src = url;
        wrapper.replaceChildren(img);
    }).catch(() => {});
    return wrapper;
}

export function productCard(product) {
    const card = element('article', null, 'product-card');
    const anchor = link('', `product.html?id=${encodeURIComponent(product.id)}`);
    anchor.append(picture(product.images[0], product.name), element('h3', product.name));
    const prices = product.variants.map((v) => Number(v.price_override ?? product.base_price));
    anchor.append(element('p', `${prices.some((p) => p !== product.price) ? 'From ' : ''}${money(product.price)}`, 'product-price'));
    card.append(anchor);
    const colours = new Map();
    for (const variant of product.variants) {
        for (const value of variant.values) {
            if (value.option.display_type === 'swatch') colours.set(value.id, value);
        }
    }
    const swatches = element('div', null, 'colour-swatches');
    for (const value of colours.values()) {
        const swatch = link('', `product.html?id=${encodeURIComponent(product.id)}&value=${encodeURIComponent(value.id)}`, 'swatch');
        swatch.title = value.value;
        swatch.setAttribute('aria-label', `View ${product.name} in ${value.value}`);
        if (/^#[0-9a-f]{6}$/i.test(value.colour_hex || '')) swatch.style.backgroundColor = value.colour_hex;
        swatches.append(swatch);
    }
    card.append(swatches);
    if (!product.variants.some((v) => v.stock_quantity > 0)) card.append(element('p', 'Out of stock', 'shop-muted'));
    return card;
}
