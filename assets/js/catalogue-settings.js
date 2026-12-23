
import { supabase } from './supabase-client.js';

import {
    ROLES,
    getCurrentProfile
} from './auth.js';

// =====================================================
// JustFit Catalogue Configuration
// =====================================================

const state = {
    categories: [],
    options: [],
    values: [],
    products: [],
    productOptions: [],
    variantValues: [],
    editor: null,
    loading: false,
    saving: false,
    loaded: false,
    dirty: false
};

const $ = id => document.getElementById(id);

const editor = $('settings-editor');
const form = $('settings-form');
const fields = $('editor-fields');

const tab = new URLSearchParams(
    window.location.search
).get('tab') === 'options'
    ? 'options'
    : 'categories';

// -----------------------------------------------------
// General helpers
// -----------------------------------------------------

function createElement(tag, className, text) {

    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined) {
        element.textContent = String(text);
    }

    return element;

}

function createButton(text, className, action) {

    const button = createElement(
        'button',
        className,
        text
    );

    button.type = 'button';

    button.disabled =
        state.loading || state.saving;

    button.addEventListener('click', action);

    return button;

}

function showMessage(id, message) {

    const element = $(id);

    element.textContent = message;
    element.hidden = !message;

}

function normalise(value) {

    return String(value)
        .trim()
        .toLowerCase();

}

function generateSlug(name) {

    return name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

}

async function requireAdmin() {

    const profile = await getCurrentProfile();

    if (profile?.role !== ROLES.ADMIN) {

        throw new Error(
            'Administrator access required.'
        );

    }

}

async function fetchAllRows(table, columns) {

    const pageSize = 500;
    const rows = [];

    let offset = 0;

    // Composite-key tables require their own ordering.

    const ordering = {
        product_options: [
            'product_id',
            'option_id'
        ],
        variant_option_values: [
            'variant_id',
            'option_id'
        ]
    };

    while (true) {

        let query = supabase
            .from(table)
            .select(columns);

        for (const column of (
            ordering[table] ?? ['id']
        )) {

            query = query.order(
                column,
                { ascending: true }
            );

        }

        const { data, error } = await query.range(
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

function setConnection(status) {

    const indicator = $(
        'settings-connection-indicator'
    );

    indicator.classList.remove(
        'connected',
        'disconnected'
    );

    if (status === 'connected') {

        indicator.classList.add('connected');

        $('settings-connection-status').textContent =
            'Database connected';

    } else if (status === 'disconnected') {

        indicator.classList.add('disconnected');

        $('settings-connection-status').textContent =
            'Catalogue data unavailable';

    } else {

        $('settings-connection-status').textContent =
            'Loading catalogue settings...';

    }

}

function setControls() {

    const disabled =
        state.loading ||
        state.saving ||
        !state.loaded;

    $('add-category').disabled = disabled;
    $('add-option').disabled = disabled;

    $('refresh-settings').disabled =
        state.loading || state.saving;

    for (const button of document.querySelectorAll(
        '#category-table-body button, #option-list button'
    )) {

        button.disabled = disabled;

    }

}

// -----------------------------------------------------
// Tab navigation
// -----------------------------------------------------

$(`${tab}-tab`).classList.add('active');

$(`${tab}-tab`).setAttribute(
    'aria-current',
    'page'
);

$(`${tab}-panel`).hidden = false;

// -----------------------------------------------------
// Render categories
// -----------------------------------------------------

function categoryProductCount(categoryId) {

    return state.products.filter(
        product => product.category_id === categoryId
    ).length;

}

function renderCategories() {

    const body = $('category-table-body');

    body.replaceChildren();

    const categories = [...state.categories].sort(
        (a, b) =>
            a.sort_order - b.sort_order ||
            a.name.localeCompare(b.name)
    );

    if (categories.length === 0) {

        const row = createElement('tr');

        const cell = createElement(
            'td',
            'product-empty-state',
            'No categories have been created.'
        );

        cell.colSpan = 6;

        row.appendChild(cell);
        body.appendChild(row);

        return;

    }

    for (const category of categories) {

        const row = createElement('tr');

        const status = createElement('td');

        status.appendChild(
            createElement(
                'span',
                `product-status ${
                    category.is_active
                        ? 'active'
                        : 'archived'
                }`,
                category.is_active
                    ? 'Active'
                    : 'Inactive'
            )
        );

        const action = createElement('td');

        action.appendChild(
            createButton(
                'Edit',
                'settings-edit-button',
                () => openEditor(
                    'category',
                    category
                )
            )
        );

        row.append(
            createElement('td', '', category.name),
            createElement('td', '', category.slug),
            createElement(
                'td',
                '',
                categoryProductCount(category.id)
            ),
            createElement(
                'td',
                '',
                category.sort_order
            ),
            status,
            action
        );

        body.appendChild(row);

    }

}

// -----------------------------------------------------
// Render options and values
// -----------------------------------------------------

function renderOptions() {

    const container = $('option-list');

    container.replaceChildren();

    const options = [...state.options].sort(
        (a, b) => a.name.localeCompare(b.name)
    );

    if (options.length === 0) {

        container.textContent =
            'No product options have been created.';

        return;

    }

    const displayLabels = {
        button: 'Buttons',
        swatch: 'Colour swatches',
        dropdown: 'Dropdown'
    };

    for (const option of options) {

        const card = createElement(
            'article',
            'option-card'
        );

        const header = createElement(
            'div',
            'option-card-header'
        );

        const heading = createElement('div');

        const usage = state.productOptions.filter(
            item => item.option_id === option.id
        ).length;

        heading.append(
            createElement('h3', '', option.name),
            createElement(
                'div',
                'option-meta',
                `${displayLabels[option.display_type]} · ${
                    usage
                } associated products`
            )
        );

        header.append(
            heading,
            createButton(
                'Edit option',
                'settings-edit-button',
                () => openEditor('option', option)
            )
        );

        const valueList = createElement(
            'div',
            'option-values'
        );

        const values = state.values.filter(
            value => value.option_id === option.id
        ).sort(
            (a, b) =>
                a.sort_order - b.sort_order ||
                a.value.localeCompare(b.value)
        );

        for (const value of values) {

            const button = createButton(
                '',
                'option-value-button',
                () => openEditor(
                    'value',
                    value,
                    option
                )
            );

            button.setAttribute(
                'aria-label',
                `Edit ${option.name}: ${value.value}`
            );

            if (
                value.colour_hex &&
                /^#[0-9a-f]{6}$/i.test(
                    value.colour_hex
                )
            ) {

                const swatch = createElement(
                    'span',
                    'option-colour'
                );

                swatch.style.backgroundColor =
                    value.colour_hex;

                swatch.setAttribute(
                    'aria-hidden',
                    'true'
                );

                button.appendChild(swatch);

            }

            button.appendChild(
                createElement(
                    'span',
                    '',
                    value.value
                )
            );

            valueList.appendChild(button);

        }

        valueList.appendChild(
            createButton(
                '+ Add value',
                'option-value-button',
                () => openEditor(
                    'value',
                    null,
                    option
                )
            )
        );

        card.append(header, valueList);

        container.appendChild(card);

    }

}

// -----------------------------------------------------
// Form field creation
// -----------------------------------------------------

function addField({
    name,
    label,
    type = 'text',
    value = '',
    required = false,
    fullWidth = false,
    readonly = false,
    maxLength,
    min,
    max,
    choices,
    help
}) {

    const wrapper = createElement(
        'div',
        `settings-field ${
            fullWidth ? 'full-width' : ''
        }`
    );

    const id = `field-${name}`;

    const labelElement = createElement(
        'label',
        '',
        label
    );

    labelElement.htmlFor = id;

    let input;

    if (type === 'select') {

        input = createElement('select');

        for (const choice of choices) {

            const option = createElement(
                'option',
                '',
                choice.label
            );

            option.value = choice.value;

            input.appendChild(option);

        }

    } else if (type === 'textarea') {

        input = createElement('textarea');

    } else {

        input = createElement('input');
        input.type = type;

    }

    input.id = id;
    input.name = name;
    input.required = required;

    if (type === 'checkbox') {

        input.checked = Boolean(value);

    } else {

        input.value = value ?? '';

    }

    if (readonly) {
        input.readOnly = true;
    }

    if (maxLength !== undefined) {
        input.maxLength = maxLength;
    }

    if (min !== undefined) {
        input.min = min;
    }

    if (max !== undefined) {
        input.max = max;
    }

    if (type === 'number') {
        input.step = '1';
    }

    wrapper.append(labelElement, input);

    if (help) {

        const description = createElement(
            'small',
            '',
            help
        );

        description.id = `${id}-help`;

        input.setAttribute(
            'aria-describedby',
            description.id
        );

        wrapper.appendChild(description);

    }

    fields.appendChild(wrapper);

    return input;

}

// -----------------------------------------------------
// Editor management
// -----------------------------------------------------

function confirmDiscard() {

    return !state.dirty ||
        window.confirm(
            'Discard your unsaved changes?'
        );

}

function closeEditor() {

    state.editor = null;
    state.dirty = false;

    fields.replaceChildren();

    editor.hidden = true;

    showMessage('editor-error', '');

}

function openEditor(type, record = null, parent = null) {

    if (
        !state.loaded ||
        state.loading ||
        state.saving ||
        !confirmDiscard()
    ) {
        return;
    }

    state.editor = {
        type,
        record,
        parent
    };

    state.dirty = false;

    fields.replaceChildren();

    showMessage('editor-error', '');
    showMessage('settings-success', '');

    const action = record ? 'Edit' : 'Add';

    $('editor-title').textContent =
        `${action} ${
            type === 'value'
                ? 'option value'
                : type
        }`;

    $('editor-description').textContent = '';

    if (type === 'category') {

        const nameInput = addField({
            name: 'name',
            label: 'Category name',
            value: record?.name,
            required: true,
            maxLength: 100
        });

        const slugInput = addField({
            name: 'slug',
            label: 'URL slug',
            value: record?.slug,
            readonly: true,
            help: record
                ? 'Existing slugs are preserved.'
                : 'Automatically generated from the name.'
        });

        if (!record) {

            nameInput.addEventListener(
                'input',
                () => {

                    slugInput.value = generateSlug(
                        nameInput.value
                    );

                }
            );

        }

        addField({
            name: 'description',
            label: 'Description',
            type: 'textarea',
            value: record?.description,
            maxLength: 2000,
            fullWidth: true
        });

        addField({
            name: 'sort_order',
            label: 'Display order',
            type: 'number',
            value: record?.sort_order ?? 0,
            required: true,
            min: 0,
            max: 9999
        });

        addField({
            name: 'is_active',
            label: 'Active category',
            type: 'checkbox',
            value: record?.is_active ?? true,
            help:
                'Inactive categories are hidden from ' +
                'the online storefront.'
        });

        if (record) {

            $('editor-description').textContent =
                `${categoryProductCount(record.id)} ` +
                'products currently use this category.';

        }

    }

    if (type === 'option') {

        addField({
            name: 'name',
            label: 'Option name',
            value: record?.name,
            required: true,
            maxLength: 100
        });

        addField({
            name: 'display_type',
            label: 'Display type',
            type: 'select',
            value: record?.display_type ?? 'button',
            choices: [
                {
                    value: 'button',
                    label: 'Buttons'
                },
                {
                    value: 'swatch',
                    label: 'Colour swatches'
                },
                {
                    value: 'dropdown',
                    label: 'Dropdown'
                }
            ]
        });

        $('editor-description').textContent =
            'Options can be reused across multiple products.';

    }

    if (type === 'value') {

        $('editor-description').textContent =
            `Managing values for ${parent.name}.`;

        addField({
            name: 'value',
            label: 'Option value',
            value: record?.value,
            required: true,
            maxLength: 100
        });

        addField({
            name: 'sort_order',
            label: 'Display order',
            type: 'number',
            value: record?.sort_order ?? 0,
            required: true,
            min: 0,
            max: 9999
        });

        if (parent.display_type === 'swatch') {

            const colour = addField({
                name: 'colour_hex',
                label: 'Swatch colour',
                type: 'color',
                value: record?.colour_hex ?? '#171717',
                help:
                    'Select the colour displayed to customers.'
            });

            colour.style.minHeight = '50px';

        }

    }

    editor.hidden = false;

    editor.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
    });

    fields.querySelector(
        'input, select, textarea'
    )?.focus();

}

// -----------------------------------------------------
// Validation
// -----------------------------------------------------

function requireText(value, label) {

    const text = String(value ?? '').trim();

    if (!text) {

        throw new Error(
            `${label} is required.`
        );

    }

    if (text.length > 100) {

        throw new Error(
            `${label} must not exceed 100 characters.`
        );

    }

    return text;

}

function validateOrder(value) {

    const order = Number(value);

    if (
        value === null ||
        value === '' ||
        !Number.isInteger(order) ||
        order < 0 ||
        order > 9999
    ) {

        throw new Error(
            'Display order must be between 0 and 9999.'
        );

    }

    return order;

}

function buildPayload() {

    const { type, record, parent } = state.editor;

    const data = new FormData(form);

    if (type === 'category') {

        const name = requireText(
            data.get('name'),
            'Category name'
        );

        const duplicate = state.categories.some(
            category =>
                category.id !== record?.id &&
                normalise(category.name) ===
                    normalise(name)
        );

        if (duplicate) {

            throw new Error(
                'A category with this name already exists.'
            );

        }

        const slug = record?.slug ??
            generateSlug(name);

        if (!slug) {

            throw new Error(
                'Enter a name containing letters or numbers.'
            );

        }

        if (state.categories.some(
            category =>
                category.id !== record?.id &&
                category.slug === slug
        )) {

            throw new Error(
                'This category URL is already in use.'
            );

        }

        return {
            table: 'categories',
            payload: {
                name,
                slug,
                description:
                    String(
                        data.get('description') ?? ''
                    ).trim(),
                sort_order: validateOrder(
                    data.get('sort_order')
                ),
                is_active:
                    $('field-is_active').checked
            }
        };

    }

    if (type === 'option') {

        const name = requireText(
            data.get('name'),
            'Option name'
        );

        if (state.options.some(
            option =>
                option.id !== record?.id &&
                normalise(option.name) ===
                    normalise(name)
        )) {

            throw new Error(
                'An option with this name already exists.'
            );

        }

        const displayType = data.get(
            'display_type'
        );

        if (![
            'button',
            'swatch',
            'dropdown'
        ].includes(displayType)) {

            throw new Error(
                'Invalid option display type.'
            );

        }

        return {
            table: 'options',
            payload: {
                name,
                display_type: displayType
            }
        };

    }

    if (type === 'value') {

        const value = requireText(
            data.get('value'),
            'Option value'
        );

        if (state.values.some(
            item =>
                item.id !== record?.id &&
                item.option_id === parent.id &&
                normalise(item.value) ===
                    normalise(value)
        )) {

            throw new Error(
                'This value already exists for the option.'
            );

        }

        let colour = record?.colour_hex ?? null;

        if (parent.display_type === 'swatch') {

            colour = String(
                data.get('colour_hex') ?? ''
            ).toUpperCase();

            if (!/^#[0-9A-F]{6}$/.test(colour)) {

                throw new Error(
                    'Select a valid colour.'
                );

            }

        }

        return {
            table: 'option_values',
            payload: {
                option_id: parent.id,
                value,
                sort_order: validateOrder(
                    data.get('sort_order')
                ),
                colour_hex: colour
            }
        };

    }

    throw new Error('Invalid editor type.');

}

// -----------------------------------------------------
// Save records
// -----------------------------------------------------

async function saveRecord(event) {

    event.preventDefault();

    if (
        state.saving ||
        state.loading ||
        !state.loaded ||
        !state.editor
    ) {
        return;
    }

    showMessage('editor-error', '');
    showMessage('settings-success', '');

    let configuration;

    try {

        configuration = buildPayload();

    } catch (error) {

        showMessage(
            'editor-error',
            error.message
        );

        return;

    }

    const { type, record } = state.editor;

    const { table, payload } = configuration;

    // Warn before changing shared catalogue records.

    if (
        type === 'category' &&
        record?.is_active &&
        !payload.is_active &&
        categoryProductCount(record.id) > 0
    ) {

        const confirmed = window.confirm(
            'This category contains products. ' +
            'Deactivating it will hide them from ' +
            'the online storefront. Continue?'
        );

        if (!confirmed) {
            return;
        }

    }

    if (
        type === 'option' &&
        record &&
        (
            record.name !== payload.name ||
            record.display_type !== payload.display_type
        ) &&
        state.productOptions.some(
            item => item.option_id === record.id
        )
    ) {

        if (!window.confirm(
            'This option is used by existing products. ' +
            'Changes will affect all associated products. ' +
            'Continue?'
        )) {
            return;
        }

    }

    if (
        type === 'value' &&
        record &&
        record.value !== payload.value &&
        state.variantValues.some(
            item => item.option_value_id === record.id
        )
    ) {

        if (!window.confirm(
            'This value is used by existing variants. ' +
            'Renaming it changes their displayed options. ' +
            'Existing SKUs will not change. Continue?'
        )) {
            return;
        }

    }

    state.saving = true;

    setControls();

    $('save-editor').disabled = true;
    $('cancel-editor').disabled = true;

    $('save-editor').textContent = 'Saving...';

    for (const input of fields.querySelectorAll(
        'input, select, textarea'
    )) {

        input.disabled = true;

    }

    try {

        await requireAdmin();

        let query;

        if (record) {

            query = supabase
                .from(table)
                .update(payload)
                .eq('id', record.id);

        } else {

            query = supabase
                .from(table)
                .insert(payload);

        }

        const { error } = await query
            .select('id')
            .single();

        if (error) {
            throw error;
        }

        closeEditor();

        showMessage(
            'settings-success',
            'Changes saved successfully.'
        );

        await loadSettings();

    } catch (error) {

        console.error(
            'Catalogue save failed:',
            error
        );

        const message = error.code === '23505'
            ? 'A record with these details already exists.'
            : 'Save could not be confirmed. Check your ' +
              'connection and refresh before retrying.';

        showMessage(
            'editor-error',
            message
        );

    } finally {

        state.saving = false;

        $('save-editor').disabled = false;
        $('cancel-editor').disabled = false;

        $('save-editor').textContent = 'Save changes';

        for (const input of fields.querySelectorAll(
            'input, select, textarea'
        )) {

            input.disabled = false;

        }

        setControls();

    }

}

// -----------------------------------------------------
// Load catalogue configuration
// -----------------------------------------------------

async function loadSettings() {

    if (state.loading) {
        return;
    }

    state.loading = true;
    state.loaded = false;

    setControls();

    showMessage('settings-error', '');

    setConnection('loading');

    try {

        await requireAdmin();

        const [
            categories,
            options,
            values,
            products,
            productOptions,
            variantValues
        ] = await Promise.all([

            fetchAllRows(
                'categories',
                'id,name,slug,description,is_active,sort_order'
            ),

            fetchAllRows(
                'options',
                'id,name,display_type'
            ),

            fetchAllRows(
                'option_values',
                'id,option_id,value,colour_hex,sort_order'
            ),

            fetchAllRows(
                'products',
                'id,category_id'
            ),

            fetchAllRows(
                'product_options',
                'product_id,option_id'
            ),

            fetchAllRows(
                'variant_option_values',
                'variant_id,option_id,option_value_id'
            )

        ]);

        state.categories = categories;
        state.options = options;
        state.values = values;
        state.products = products;
        state.productOptions = productOptions;
        state.variantValues = variantValues;

        state.loaded = true;

        renderCategories();
        renderOptions();

        setConnection('connected');

    } catch (error) {

        console.error(
            'Catalogue configuration loading failed:',
            error
        );

        state.categories = [];
        state.options = [];
        state.values = [];
        state.products = [];
        state.productOptions = [];
        state.variantValues = [];

        const row = createElement('tr');

        const cell = createElement(
            'td',
            '',
            'Unable to retrieve categories.'
        );

        cell.colSpan = 6;

        row.appendChild(cell);

        $('category-table-body').replaceChildren(row);

        $('option-list').textContent =
            'Unable to retrieve options.';

        setConnection('disconnected');

        showMessage(
            'settings-error',
            'Unable to retrieve catalogue settings. ' +
            'Check your connection and refresh.'
        );

    } finally {

        state.loading = false;

        setControls();

    }

}

// -----------------------------------------------------
// Event listeners
// -----------------------------------------------------

$('add-category').addEventListener(
    'click',
    () => openEditor('category')
);

$('add-option').addEventListener(
    'click',
    () => openEditor('option')
);

$('cancel-editor').addEventListener(
    'click',
    () => {

        if (!state.saving && confirmDiscard()) {
            closeEditor();
        }

    }
);

$('refresh-settings').addEventListener(
    'click',
    () => {

        if (confirmDiscard()) {

            closeEditor();

            showMessage('settings-success', '');

            loadSettings();

        }

    }
);

form.addEventListener(
    'input',
    () => {
        state.dirty = true;
    }
);

form.addEventListener(
    'submit',
    saveRecord
);

window.addEventListener(
    'beforeunload',
    event => {

        if (state.dirty || state.saving) {

            event.preventDefault();
            event.returnValue = '';

        }

    }
);

// Initialise only after workspace authentication.

document.addEventListener(
    'justfit:workspace-ready',
    event => {

        if (
            event.detail.profile.role === ROLES.ADMIN
        ) {

            loadSettings();

        }

    }
);

if (!$('workspace').hidden) {

    loadSettings();

}
