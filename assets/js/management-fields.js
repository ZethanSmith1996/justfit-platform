// Shared, accessible form controls for CMS management pages.
export const byId = (id) => document.getElementById(id);

export function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}

export function field(parent, label, value, type = 'text', options = {}) {
    const wrapper = element('label', undefined, 'settings-field');
    wrapper.append(element('span', label));
    const input = element(type === 'textarea' ? 'textarea' : type === 'select' ? 'select' : 'input');
    if (type === 'select') {
        for (const [key, name] of options.choices) {
            const option = element('option', name);
            option.value = key;
            input.append(option);
        }
    } else if (type !== 'textarea') {
        input.type = type;
    }
    if (type === 'checkbox') input.checked = Boolean(value);
    else input.value = value ?? '';
    for (const [key, val] of Object.entries(options)) {
        if (key !== 'choices') input[key] = val;
    }
    wrapper.append(input);
    parent.append(wrapper);
    return input;
}

export function safeLink(value, image = false) {
    if (!value) return '';
    const url = new URL(value, document.baseURI);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid link protocol.');
    if (image && url.protocol !== 'https:' && url.origin !== location.origin) {
        throw new Error('External images must use HTTPS.');
    }
    return value;
}

export function message(text, error = false) {
    const node = byId('editor-message');
    node.textContent = text;
    node.className = error ? 'workspace-error' : '';
}

export function initialise(callback) {
    let started = false;
    const start = () => {
        if (started) return;
        started = true;
        callback();
    };
    document.addEventListener('justfit:workspace-ready', start);
    if (!byId('workspace').hidden) start();
}
