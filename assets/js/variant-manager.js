
import { supabase } from './supabase-client.js';

import {
    ROLES,
    getCurrentProfile
} from './auth.js';

// =====================================================
// JustFit CMS Variant Manager
// =====================================================

const $ = id => document.getElementById(id);

const state = {

    context: null,

    productId: null,

    options: [],

    values: [],

    assignedOptions: [],

    variants: [],

    associations: [],

    selected: new Map(),

    editingId: null,

    editDirty: false,

    configurationDirty: false,

    loading: false,

    saving: false,

    loaded: false,

    uncertain: false

};

const currency = new Intl.NumberFormat(

    'en-GB',

    {
        style: 'currency',
        currency: 'GBP'
    }

);

// -----------------------------------------------------
// Helpers
// -----------------------------------------------------

function element(tag, className, text) {

    const node = document.createElement(tag);

    if (className) {
        node.className = className;
    }

    if (text !== undefined) {
        node.textContent = text;
    }

    return node;

}

function message(id, text = '') {

    $(id).textContent = text;

    $(id).hidden = !text;

}

function clearMessages() {

    message('variant-error');

    message('variant-success');

}

async function requireAdmin() {

    const profile = await getCurrentProfile();

    if (profile?.role !== ROLES.ADMIN) {

        throw new Error(
            'Administrator access required.'
        );

    }

}

function getProduct() {

    return state.context?.getProduct();

}

function assertWritable() {

    if (!state.context?.canWrite()) {

        throw new Error(
            'Save your general product changes first.'
        );

    }

    if (state.uncertain) {

        throw new Error(
            'Refresh the variant information before continuing.'
        );

    }

    if (getProduct()?.status === 'archived') {

        throw new Error(
            'Restore this archived product before modifying variants.'
        );

    }

}

async function fetchRows(

    table,

    columns,

    filter = null

) {

    const rows = [];

    const pageSize = 500;

    let offset = 0;

    while (true) {

        let query = supabase

            .from(table)

            .select(columns);

        if (filter) {

            query = query.eq(
                filter.column,
                filter.value
            );

        }

        const orderColumns = {

            product_options: [
                'product_id',
                'option_id'
            ],

            variant_option_values: [
                'variant_id',
                'option_id'
            ]

        };

        for (const column of
            orderColumns[table] ?? ['id']
        ) {

            query = query.order(column);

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

function optionName(id) {

    return state.options.find(
        option => option.id === id
    )?.name ?? 'Unknown option';

}

function valueName(id) {

    return state.values.find(
        value => value.id === id
    )?.value ?? 'Unknown value';

}

function variantName(variantId) {

    const associations = state.associations

        .filter(
            item => item.variant_id === variantId
        )

        .sort((a, b) => {

            const first = state.assignedOptions.find(
                option => option.option_id === a.option_id
            );

            const second = state.assignedOptions.find(
                option => option.option_id === b.option_id
            );

            return (first?.sort_order ?? 0) -
                (second?.sort_order ?? 0);

        });

    return associations.length

        ? associations.map(

            item => valueName(
                item.option_value_id
            )

        ).join(' / ')

        : 'Standard';

}

function setBusy(busy) {

    state.saving = busy;

    for (const control of $('variant-manager')

        .querySelectorAll(
            'button, input, select'
        )) {

        control.disabled = busy;

    }

    // Prevent general product writes while a variant
    // operation is running.

    for (const id of [

        'save-product',

        'save-product-draft',

        'archive-product',

        'duplicate-product'

    ]) {

        if (busy) {

            $(id).dataset.variantWasDisabled =
                String($(id).disabled);

            $(id).disabled = true;

        } else if (
            'variantWasDisabled' in $(id).dataset
        ) {

            $(id).disabled =
                $(id).dataset.variantWasDisabled === 'true';

            delete $(id).dataset.variantWasDisabled;

        }

    }

    if (!busy) {

        renderOptionSelector();

        renderPreview();

        if (state.uncertain) {

            $('save-variant').disabled = true;

        }

    }

}

// -----------------------------------------------------
// Loading
// -----------------------------------------------------

async function loadVariants(

    preserveMessages = false

) {

    const product = getProduct();

    if (!product?.id || state.loading) {
        return false;
    }

    if (!preserveMessages) {
        clearMessages();
    }

    state.loading = true;

    state.loaded = false;

    $('variant-loading').hidden = false;

    $('variant-content').hidden = true;

    try {

        await requireAdmin();

        const filter = {

            column: 'product_id',

            value: product.id

        };

        const [

            options,

            values,

            assignedOptions,

            variants,

            associations

        ] = await Promise.all([

            fetchRows(

                'options',

                'id,name,display_type'

            ),

            fetchRows(

                'option_values',

                'id,option_id,value,colour_hex,sort_order'

            ),

            fetchRows(

                'product_options',

                'product_id,option_id,sort_order',

                filter

            ),

            fetchRows(

                'product_variants',

                `id,product_id,sku,barcode,
                 price_override,stock_quantity,
                 is_active,combination_key,updated_at`,

                filter

            ),

            fetchRows(

                'variant_option_values',

                'variant_id,product_id,option_id,option_value_id',

                filter

            )

        ]);

        state.productId = product.id;

        state.options = options.sort(

            (a, b) => a.name.localeCompare(b.name)

        );

        state.values = values;

        state.assignedOptions = assignedOptions.sort(

            (a, b) => a.sort_order - b.sort_order

        );

        state.variants = variants;

        state.associations = associations;

        state.selected = new Map();

        for (const option of state.assignedOptions) {

            const usedValues = associations

                .filter(

                    item => item.option_id ===
                        option.option_id

                )

                .map(

                    item => item.option_value_id

                );

            state.selected.set(

                option.option_id,

                new Set(usedValues)

            );

        }

        state.configurationDirty = false;

        state.uncertain = false;

        closeVariantEditor();

        state.loaded = true;

        renderOptionSelector();

        renderSelectedOptions();

        renderPreview();

        renderVariantTable();

        await state.context.onVariantsChanged();

        $('variant-content').hidden = false;

        return true;

    } catch (error) {

        console.error(
            'Variant loading failed:',
            error
        );

        state.loaded = false;

        message(

            'variant-error',

            'Unable to load variant information. ' +
            'Check your connection and refresh the page.'

        );

        return false;

    } finally {

        state.loading = false;

        $('variant-loading').hidden = true;

    }

}

// -----------------------------------------------------
// Option selection
// -----------------------------------------------------

function renderOptionSelector() {

    const select = $('available-product-option');

    select.replaceChildren();

    const placeholder = element(

        'option',

        '',

        'Choose an option'

    );

    placeholder.value = '';

    select.appendChild(placeholder);

    for (const option of state.options) {

        if (state.selected.has(option.id)) {
            continue;
        }

        const item = element(

            'option',

            '',

            option.name

        );

        item.value = option.id;

        select.appendChild(item);

    }

    const locked =

        state.variants.length > 0 ||

        state.selected.size >= 5 ||

        state.saving ||

        state.uncertain ||

        getProduct()?.status === 'archived';

    select.disabled = locked;

    $('add-product-option').disabled =

        locked || select.options.length <= 1;

    $('variant-structure-notice').hidden =

        state.variants.length === 0;

}

function renderSelectedOptions() {

    const container = $('selected-product-options');

    container.replaceChildren();

    if (state.selected.size === 0) {

        container.appendChild(

            element(

                'p',

                'editor-description',

                'No options selected. Generate a standard ' +
                'variant for products without variations.'

            )

        );

        return;

    }

    for (const [optionId, selectedValues]
        of state.selected
    ) {

        const card = element(

            'div',

            'variant-option-card'

        );

        const heading = element(

            'div',

            'variant-option-heading'

        );

        heading.appendChild(

            element(

                'h4',

                '',

                optionName(optionId)

            )

        );

        if (state.variants.length === 0) {

            const remove = element(

                'button',

                'btn filter-reset',

                'Remove option'

            );

            remove.type = 'button';

            remove.addEventListener(

                'click',

                () => {

                    state.selected.delete(optionId);

                    state.configurationDirty = true;

                    renderOptionSelector();

                    renderSelectedOptions();

                    renderPreview();

                }

            );

            heading.appendChild(remove);

        }

        card.appendChild(heading);

        const list = element(

            'div',

            'variant-value-list'

        );

        const values = state.values

            .filter(

                value => value.option_id === optionId

            )

            .sort(

                (a, b) =>

                    a.sort_order - b.sort_order ||

                    a.value.localeCompare(b.value)

            );

        if (values.length === 0) {

            list.appendChild(

                element(

                    'p',

                    '',

                    'No values available. Add values ' +
                    'through Options & Values management.'

                )

            );

        }

        for (const value of values) {

            const label = element(

                'label',

                'variant-value'

            );

            const checkbox = element('input');

            checkbox.type = 'checkbox';

            checkbox.checked = selectedValues.has(

                value.id

            );

            checkbox.disabled = state.saving;

            checkbox.addEventListener(

                'change',

                () => {

                    if (checkbox.checked) {

                        selectedValues.add(value.id);

                    } else {

                        selectedValues.delete(value.id);

                    }

                    state.configurationDirty = true;

                    renderPreview();

                }

            );

            label.appendChild(checkbox);

            if (

                value.colour_hex &&

                /^#[0-9a-f]{6}$/i.test(
                    value.colour_hex
                )

            ) {

                const swatch = element(

                    'span',

                    'variant-colour-swatch'

                );

                swatch.style.backgroundColor =

                    value.colour_hex;

                swatch.setAttribute(

                    'aria-hidden',

                    'true'

                );

                label.appendChild(swatch);

            }

            label.appendChild(

                element(

                    'span',

                    '',

                    value.value

                )

            );

            list.appendChild(label);

        }

        card.appendChild(list);

        container.appendChild(card);

    }

}

function addOption() {

    if (

        state.variants.length > 0 ||

        state.selected.size >= 5 ||

        state.saving

    ) {
        return;
    }

    const id = $('available-product-option').value;

    if (

        !id ||

        state.selected.has(id) ||

        !state.options.some(option => option.id === id)

    ) {
        return;
    }

    state.selected.set(id, new Set());

    state.configurationDirty = true;

    renderOptionSelector();

    renderSelectedOptions();

    renderPreview();

}

// -----------------------------------------------------
// Combination preview
// -----------------------------------------------------

function combinationCount() {

    let count = 1;

    for (const values of state.selected.values()) {

        count *= values.size;

    }

    return count;

}

function buildCombinations() {

    let combinations = [[]];

    for (const [optionId, values]
        of state.selected
    ) {

        combinations = combinations.flatMap(

            combination => [...values].map(

                valueId => [

                    ...combination,

                    {
                        option_id: optionId,
                        value_id: valueId
                    }

                ]

            )

        );

    }

    return combinations;

}

function combinationKey(combination) {

    return combination

        .map(item => item.value_id)

        .sort()

        .join(',');

}

function renderPreview() {

    const count = combinationCount();

    const preview = $('variant-combination-preview');

    preview.replaceChildren();

    $('variant-preview-count').textContent =

        `${count} possible ${
            count === 1
                ? 'combination'
                : 'combinations'
        }`;

    $('generate-variants').disabled =

        count === 0 ||

        count > 200 ||

        state.saving ||

        state.uncertain ||

        !state.loaded ||

        getProduct()?.status === 'archived';

    if (count === 0) {

        $('variant-preview-description').textContent =

            'Select at least one value for every option.';

        return;

    }

    if (count > 200) {

        $('variant-preview-description').textContent =

            'Reduce the selection to 200 combinations or fewer.';

        return;

    }

    const combinations = buildCombinations();

    const existingKeys = new Set(

        state.variants.map(

            variant => variant.combination_key

        )

    );

    const newCount = combinations.filter(

        combination => !existingKeys.has(

            combinationKey(combination)

        )

    ).length;

    $('variant-preview-description').textContent =

        `${newCount} new, ${
            count - newCount
        } already exist`;

    for (const combination of combinations.slice(0, 20)) {

        const name = combination.length

            ? combination.map(

                item => valueName(item.value_id)

            ).join(' / ')

            : 'Standard';

        const exists = existingKeys.has(

            combinationKey(combination)

        );

        preview.appendChild(

            element(

                'span',

                `variant-preview-item ${
                    exists ? 'existing' : ''
                }`,

                `${name}${exists ? ' (existing)' : ''}`

            )

        );

    }

    if (count > 20) {

        preview.appendChild(

            element(

                'span',

                'variant-preview-item',

                `+ ${count - 20} more`

            )

        );

    }

}

// -----------------------------------------------------
// Secure generation
// -----------------------------------------------------

async function generateVariants() {

    if (state.saving || !state.loaded) {
        return;
    }

    clearMessages();

    let writeStarted = false;

    try {

        assertWritable();

        if (state.editDirty) {

            throw new Error(
                'Save or cancel the current variant edit first.'
            );

        }

        const count = combinationCount();

        if (count < 1 || count > 200) {

            throw new Error(
                'Select between 1 and 200 valid combinations.'
            );

        }

        const options = [...state.selected].map(

            ([optionId, values]) => ({

                option_id: optionId,

                value_ids: [...values]

            })

        );

        if (!window.confirm(

            `Process ${count} possible combinations? ` +

            'Existing variants will be retained and ' +

            'new variants will begin with zero stock.'

        )) {
            return;
        }

        setBusy(true);

        await requireAdmin();

        writeStarted = true;

        const { data, error } = await supabase.rpc(

            'generate_product_variants',

            {

                p_product_id: state.productId,

                p_options: options

            }

        );

        if (error) {
            throw error;
        }

        if (!data?.success) {

            throw new Error(
                'Generation could not be confirmed.'
            );

        }

        state.configurationDirty = false;

        const refreshed = await loadVariants(true);

        if (!refreshed) {

            state.uncertain = true;

            throw new Error(

                'Generation succeeded, but the updated ' +
                'variants could not be retrieved.'

            );

        }

        message(

            'variant-success',

            `${data.created} variants created. ` +

            `${data.skipped} existing combinations retained.`

        );

    } catch (error) {

        console.error(
            'Variant generation failed:',
            error
        );

        if (writeStarted) {

            state.uncertain = true;

        }

        message(

            'variant-error',

            `${error.message ?? 'Variant generation failed.'}` +

            (writeStarted

                ? ' Refresh before attempting another operation.'

                : '')

        );

    } finally {

        if (state.saving) {

            setBusy(false);

        }

    }

}

// -----------------------------------------------------
// Variant register
// -----------------------------------------------------

function renderVariantTable() {

    const body = $('variant-table-body');

    body.replaceChildren();

    $('variant-total-count').textContent =

        `${state.variants.length} variants`;

    if (state.variants.length === 0) {

        const row = element('tr');

        const cell = element(

            'td',

            'product-empty-state',

            'No variants have been generated.'

        );

        cell.colSpan = 7;

        row.appendChild(cell);

        body.appendChild(row);

        return;

    }

    const variants = [...state.variants].sort(

        (a, b) => variantName(a.id)

            .localeCompare(variantName(b.id))

    );

    for (const variant of variants) {

        const row = element('tr');

        row.appendChild(

            element('td', '', variantName(variant.id))

        );

        row.appendChild(

            element(

                'td',

                'variant-sku-cell',

                variant.sku

            )

        );

        row.appendChild(

            element(

                'td',

                '',

                variant.barcode ?? '—'

            )

        );

        const price = element(

            'td',

            '',

            currency.format(

                Number(

                    variant.price_override ??

                    getProduct().base_price

                )

            )

        );

        price.appendChild(

            element(

                'small',

                'variant-price-note',

                variant.price_override === null

                    ? 'Base price'

                    : 'Override'

            )

        );

        row.appendChild(price);

        row.appendChild(

            element(

                'td',

                '',

                String(variant.stock_quantity)

            )

        );

        const statusCell = element('td');

        statusCell.appendChild(

            element(

                'span',

                `product-status ${
                    variant.is_active
                        ? 'active'
                        : 'archived'
                }`,

                variant.is_active

                    ? 'Active'

                    : 'Inactive'

            )

        );

        row.appendChild(statusCell);

        const actionCell = element('td');

        const edit = element(

            'button',

            'btn filter-reset',

            'Edit'

        );

        edit.type = 'button';

        edit.disabled =

            state.saving ||

            getProduct()?.status === 'archived';

        edit.setAttribute(

            'aria-label',

            `Edit ${variantName(variant.id)}`

        );

        edit.addEventListener(

            'click',

            () => openVariantEditor(variant.id)

        );

        actionCell.appendChild(edit);

        row.appendChild(actionCell);

        body.appendChild(row);

    }

}

// -----------------------------------------------------
// Individual variant editing
// -----------------------------------------------------

function openVariantEditor(id) {

    if (state.saving) {
        return;
    }

    if (

        state.editDirty &&

        !window.confirm(

            'Discard your unsaved variant changes?'

        )

    ) {
        return;
    }

    const variant = state.variants.find(

        item => item.id === id

    );

    if (!variant) {
        return;
    }

    state.editingId = id;

    state.editDirty = false;

    $('variant-edit-title').textContent =

        `Edit ${variantName(id)}`;

    $('variant-sku').value = variant.sku;

    $('variant-barcode').value =

        variant.barcode ?? '';

    $('variant-price').value =

        variant.price_override ?? '';

    $('variant-stock-display').textContent =

        variant.stock_quantity;

    $('variant-active').checked = variant.is_active;

    $('variant-edit-panel').hidden = false;

    $('save-variant').disabled = state.uncertain;

    $('variant-sku').focus();

}

function closeVariantEditor() {

    state.editingId = null;

    state.editDirty = false;

    $('variant-edit-panel').hidden = true;

}

function validateVariant() {

    const sku = $('variant-sku').value.trim();

    const barcode = $('variant-barcode').value.trim();

    const priceText = $('variant-price').value;

    if (!sku || sku.length > 100) {

        throw new Error(

            'Enter a valid SKU of 1–100 characters.'

        );

    }

    if (barcode.length > 100) {

        throw new Error(

            'Barcode must not exceed 100 characters.'

        );

    }

    if (

        $('variant-price').validity.badInput ||

        (

            priceText !== '' &&

            (

                !/^\d+(\.\d{1,2})?$/.test(priceText) ||

                Number(priceText) > 999999.99

            )

        )

    ) {

        throw new Error(

            'Enter a valid non-negative price with ' +

            'up to two decimal places.'

        );

    }

    return {

        sku,

        barcode: barcode || null,

        price_override:

            priceText === ''

                ? null

                : Number(priceText),

        is_active: $('variant-active').checked

    };

}

async function saveVariant() {

    if (

        !state.editingId ||

        state.saving ||

        !state.loaded

    ) {
        return;
    }

    clearMessages();

    let writeStarted = false;

    try {

        assertWritable();

        const variant = state.variants.find(

            item => item.id === state.editingId

        );

        if (!variant) {

            throw new Error(
                'Variant could not be found.'
            );

        }

        const payload = validateVariant();

        if (

            variant.is_active &&

            !payload.is_active

        ) {

            if (!window.confirm(

                'Deactivate this variant? Its stock and ' +

                'historical records will be retained.'

            )) {
                return;
            }

        }

        setBusy(true);

        await requireAdmin();

        writeStarted = true;

        const { data, error } = await supabase

            .from('product_variants')

            .update(payload)

            .eq('id', variant.id)

            .eq('product_id', state.productId)

            .eq('updated_at', variant.updated_at)

            .select(

                `id,product_id,sku,barcode,
                 price_override,stock_quantity,
                 is_active,combination_key,updated_at`

            )

            .maybeSingle();

        if (error) {
            throw error;
        }

        if (!data) {

            throw new Error(

                'The variant changed elsewhere. ' +

                'Refresh before saving again.'

            );

        }

        state.variants = state.variants.map(

            item => item.id === data.id

                ? data

                : item

        );

        closeVariantEditor();

        renderVariantTable();

        await state.context.onVariantsChanged();

        message(

            'variant-success',

            'Variant saved successfully.'

        );

    } catch (error) {

        console.error(
            'Variant update failed:',
            error
        );

        if (error.code === '23505') {

            message(

                'variant-error',

                'This SKU or barcode is already in use.'

            );

        } else if (error.code === 'P0001') {

            message(

                'variant-error',

                error.message

            );

        } else {

            if (writeStarted) {

                state.uncertain = true;

            }

            message(

                'variant-error',

                `${error.message ?? 'Unable to save variant.'}` +

                (writeStarted

                    ? ' Refresh before retrying.'

                    : '')

            );

        }

    } finally {

        if (state.saving) {

            setBusy(false);

        }

    }

}

// -----------------------------------------------------
// Public module interface
// -----------------------------------------------------

export function hasPendingVariantChanges() {

    return state.editDirty ||

        state.configurationDirty ||

        state.saving;

}

let inventoryChanged = false;
document.addEventListener("justfit:inventory-changed", () => { inventoryChanged = true; });

export async function openVariantManager() {

    const product = getProduct();

    $('variant-save-first').hidden = Boolean(

        product?.id

    );

    $('variant-manager').hidden = !product?.id;

    if (!product?.id) {
        return;
    }

    if (inventoryChanged && !hasPendingVariantChanges()) {
        if (await loadVariants()) inventoryChanged = false;
        return;
    }

    if (

        state.loaded &&

        state.productId === product.id

    ) {

        renderOptionSelector();

        renderPreview();

        renderVariantTable();

        return;

    }

    await loadVariants();

}

export function initialiseVariantManager(context) {

    state.context = context;

    $('add-product-option').addEventListener(

        'click',

        addOption

    );

    $('generate-variants').addEventListener(

        'click',

        generateVariants

    );

    $('save-variant').addEventListener(

        'click',

        saveVariant

    );

    $('cancel-variant-edit').addEventListener(

        'click',

        () => {

            if (

                !state.editDirty ||

                window.confirm(

                    'Discard your unsaved variant changes?'

                )

            ) {

                closeVariantEditor();

            }

        }

    );

    $('refresh-variants').addEventListener(

        'click',

        async () => {

            if (state.saving) {
                return;
            }

            if (

                hasPendingVariantChanges() &&

                !window.confirm(

                    'Refresh and discard unsaved variant changes?'

                )

            ) {
                return;
            }

            await loadVariants();

        }

    );

    for (const id of [

        'variant-sku',

        'variant-barcode',

        'variant-price',

        'variant-active'

    ]) {

        $(id).addEventListener(

            'input',

            () => {

                state.editDirty = true;

            }

        );

        $(id).addEventListener(

            'change',

            () => {

                state.editDirty = true;

            }

        );

    }

}
