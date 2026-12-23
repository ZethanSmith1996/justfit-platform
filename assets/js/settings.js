import { supabase } from './supabase-client.js';
import { byId, element, field, safeLink, message, initialise } from './management-fields.js';

const form = byId('management-form');
const fields = byId('management-fields');
const preview = byId('management-preview');
let row;
let inputs = {};
let dirty = false;
let busy = false;
const groups = [
    ['Branding', [
        ['business_name', 'Business name'], ['tagline', 'Tagline'],
        ['logo_url', 'Logo URL'], ['favicon_url', 'Favicon URL'],
        ['primary_colour', 'Primary colour', 'color'], ['secondary_colour', 'Secondary colour', 'color'],
        ['background_colour', 'Background colour', 'color'], ['text_colour', 'Text colour', 'color'],
        ['heading_font', 'Heading font'], ['body_font', 'Body font']
    ]],
    ['Business information', [
        ['contact_email', 'Contact email', 'email'], ['contact_phone', 'Contact phone', 'tel']
    ]],
    ['Delivery and inventory', [
        ['standard_delivery_charge', 'Standard delivery (£)', 'number'],
        ['express_delivery_charge', 'Express delivery (£)', 'number'],
        ['free_delivery_threshold', 'Free standard delivery threshold (£)', 'number'],
        ['low_stock_threshold', 'Low stock threshold', 'number'],
        ['receipt_footer', 'Receipt footer', 'textarea']
    ]]
];
const nested = {
    business_address: ['address_line_1', 'address_line_2', 'town', 'county', 'postcode', 'country'],
    opening_hours: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    social_links: ['instagram', 'facebook', 'tiktok']
};

function renderPreview() {
    preview.hidden = false;
    preview.replaceChildren(element('h2', 'Brand preview'));
    const sample = element('div', undefined, 'brand-preview');
    sample.style.backgroundColor = inputs.secondary_colour.value;
    sample.style.color = '#ffffff';
    sample.append(element('h2', inputs.business_name.value), element('p', inputs.tagline.value));
    const button = element('span', 'Shop now', 'btn');
    button.style.backgroundColor = inputs.primary_colour.value;
    button.style.color = inputs.secondary_colour.value;
    sample.append(button);
    preview.append(sample);
}

function render() {
    fields.replaceChildren();
    inputs = {};
    for (const [title, definitions] of groups) {
        const section = element('section', undefined, 'management-group');
        section.append(element('h2', title));
        const grid = element('div', undefined, 'settings-form-grid');
        section.append(grid);
        fields.append(section);
        for (const [key, label, type = 'text'] of definitions) {
            const options = type === 'number' ? { min: 0, step: key === 'low_stock_threshold' ? '1' : '0.01', required: true } : {};
            if (key === 'business_name') options.required = true;
            inputs[key] = field(grid, label, row[key], type, options);
        }
    }
    for (const [key, names] of Object.entries(nested)) {
        const section = element('section', undefined, 'management-group');
        section.append(element('h2', key.replaceAll('_', ' ')));
        const grid = element('div', undefined, 'settings-form-grid');
        section.append(grid);
        fields.append(section);
        for (const name of names) inputs[`${key}.${name}`] = field(grid, name.replaceAll('_', ' '), row[key]?.[name]);
    }
    form.hidden = false;
    dirty = false;
    renderPreview();
}

async function load() {
    const { data, error } = await supabase.from('business_settings').select('*').eq('id', 1).single();
    if (error) throw error;
    row = data;
    render();
}

async function run(action) {
    if (busy) return;
    busy = true;
    const controls = [...form.querySelectorAll('input,textarea,button')];
    controls.forEach((control) => control.disabled = true);
    try { await action(); } catch (error) { message(error.message || 'Request failed.', true); }
    finally { busy = false; controls.forEach((control) => control.disabled = false); }
}

form.addEventListener('input', () => { dirty = true; renderPreview(); });
form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(async () => {
        const payload = {};
        for (const [key, input] of Object.entries(inputs)) {
            const value = input.value.trim();
            if (key.includes('.')) {
                const [group, name] = key.split('.');
                payload[group] ||= { ...row[group] };
                payload[group][name] = group === 'social_links' ? safeLink(value) : value;
            } else {
                payload[key] = input.type === 'number' ? Number(value) : key.endsWith('_url') ? safeLink(value, true) || null : value;
            }
        }
        if (!payload.business_name) throw new Error('Business name is required.');
        const { data, error } = await supabase.from('business_settings').update(payload).eq('id', 1).eq('updated_at', row.updated_at).select('id').maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('Settings changed elsewhere. Reload before saving.');
        await load();
        message('Business settings saved.');
    });
});
byId('reload-editor').onclick = () => {
    if (!dirty || confirm('Discard unsaved changes?')) run(load);
};
window.addEventListener('beforeunload', (event) => {
    if (dirty || busy) { event.preventDefault(); event.returnValue = ''; }
});
initialise(() => run(load));
