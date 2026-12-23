import { supabase } from './supabase-client.js';
import { byId, element, field, safeLink, message, initialise } from './management-fields.js';

const form = byId('management-form');
const fields = byId('management-fields');
const controls = byId('editor-controls');
const preview = byId('management-preview');
const selector = field(controls, 'Content section', '', 'select', { choices: [] });
let rows = [];
let products = [];
let categories = [];
let current;
let readDraft;
let dirty = false;
let busy = false;

// Build structured editors from the existing content schema.
function render() {
    current = rows.find((row) => row.content_key === selector.value);
    if (!current) return;
    fields.replaceChildren();
    const data = current.draft_content || {};
    const visible = field(fields, 'Visible when published', current.draft_visible, 'checkbox');
    const readers = {};
    const add = (key, label, type = 'text') => {
        const input = field(fields, label, data[key], type);
        readers[key] = () => key.endsWith('_url') ? safeLink(input.value.trim(), key === 'image_url') : input.value.trim();
    };
    const type = current.section_type;
    if (type === 'hero') {
        add('eyebrow', 'Eyebrow');
        add('heading', 'Heading');
        add('description', 'Description', 'textarea');
        add('button_text', 'Button text');
        add('button_url', 'Button destination');
        add('image_url', 'Image URL');
        add('image_alt', 'Image alternative text');
    } else if (type === 'category_shortcuts' || type === 'featured_products') {
        add('heading', 'Heading');
        const key = type === 'category_shortcuts' ? 'category_ids' : 'product_ids';
        const source = type === 'category_shortcuts' ? categories : products;
        const list = element('div', undefined, 'management-list');
        fields.append(list);
        const ids = [...(data[key] || [])];
        for (const item of source) if (!ids.includes(item.id)) ids.push(item.id);
        const inputs = [];
        for (const id of ids) {
            const item = source.find((entry) => entry.id === id);
            if (!item) continue;
            const input = field(list, item.name, (data[key] || []).includes(id), 'checkbox');
            inputs.push({ id, input });
        }
        readers[key] = () => inputs.filter(({ input }) => input.checked).map(({ id }) => id);
    } else if (type === 'navigation' || type === 'reassurance' || current.content_key === 'faq_page') {
        if (current.content_key === 'faq_page') add('heading', 'Heading');
        const keys = type === 'navigation' ? ['label', 'url'] : type === 'reassurance' ? ['icon', 'text'] : ['question', 'answer'];
        const list = element('div');
        fields.append(list);
        const entries = [];
        const addItem = (item = {}) => {
            const row = element('div', undefined, 'management-item');
            const inputs = keys.map((key) => field(row, key, item[key] || ''));
            const remove = element('button', 'Remove item', 'btn btn-secondary');
            remove.type = 'button';
            remove.onclick = () => { row.remove(); dirty = true; };
            row.append(remove);
            list.append(row);
            entries.push({ row, inputs });
        };
        (data.items || []).forEach(addItem);
        const button = element('button', 'Add item', 'btn btn-secondary');
        button.type = 'button';
        button.onclick = () => { addItem(); dirty = true; };
        fields.append(button);
        readers.items = () => entries.filter(({ row }) => row.isConnected).map(({ inputs }) => Object.fromEntries(keys.map((key, i) => [key, key === 'url' ? safeLink(inputs[i].value.trim()) : inputs[i].value.trim()])));
    } else {
        add('heading', 'Heading');
        add('body', 'Page text', 'textarea');
    }
    readDraft = () => ({
        content: { ...data, ...Object.fromEntries(Object.entries(readers).map(([key, read]) => [key, read()])) },
        visible: visible.checked
    });
    preview.hidden = false;
    preview.replaceChildren(element('h2', 'Published version'), element('p', current.published_visible ? 'Visible on website' : 'Hidden or unpublished'), element('pre', JSON.stringify(current.published_content, null, 4)));
    form.hidden = false;
    dirty = false;
}

async function load(key = selector.value) {
    const results = await Promise.all([
        supabase.from('website_content').select('*').order('sort_order'),
        supabase.from('products').select('id,name').order('name'),
        supabase.from('categories').select('id,name').order('name')
    ]);
    for (const result of results) if (result.error) throw result.error;
    [rows, products, categories] = results.map((result) => result.data);
    selector.replaceChildren();
    for (const row of rows) {
        const option = element('option', row.display_name);
        option.value = row.content_key;
        selector.append(option);
    }
    if (rows.some((row) => row.content_key === key)) selector.value = key;
    render();
}

async function run(action) {
    if (busy) return;
    busy = true;
    selector.disabled = true;
    const inputs = [...form.querySelectorAll('input,select,textarea,button')];
    inputs.forEach((input) => input.disabled = true);
    try { await action(); } catch (error) { message(error.message || 'Request failed. Reload before retrying.', true); }
    finally {
        busy = false;
        selector.disabled = false;
        inputs.forEach((input) => input.disabled = false);
    }
}

form.addEventListener('input', () => { dirty = true; });
selector.addEventListener('change', () => {
    if (dirty && !confirm('Discard unsaved changes?')) { selector.value = current.content_key; return; }
    render();
});
form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(async () => {
        const draft = readDraft();
        const { error } = await supabase.rpc('save_content_draft', {
            p_content_key: current.content_key,
            p_draft_content: draft.content,
            p_visible: draft.visible
        });
        if (error) throw error;
        await load();
        message('Draft saved. Published content is unchanged.');
    });
});
byId('publish-content').onclick = () => {
    if (dirty) { message('Save your draft before publishing.', true); return; }
    if (!confirm('Publish this saved draft?')) return;
    run(async () => {
        const { error } = await supabase.rpc('publish_content', { p_content_key: current.content_key });
        if (error) throw error;
        await load();
        message('Content published.');
    });
};
byId('reload-editor').onclick = () => {
    if (!dirty || confirm('Discard unsaved changes?')) run(() => load());
};
window.addEventListener('beforeunload', (event) => {
    if (dirty || busy) { event.preventDefault(); event.returnValue = ''; }
});
initialise(() => run(() => load()));
