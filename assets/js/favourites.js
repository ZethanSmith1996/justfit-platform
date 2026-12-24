import { element } from './storefront-data.js';
import { customer, checked } from './customer-session.js';
import { supabase } from './supabase-client.js';

export function favouriteButton(productId) {
    const button = element('button', 'Save to favourites', 'btn btn-secondary');
    button.type = 'button';
    button.disabled = true;
    let saved = false;
    const update = () => {
        button.textContent = saved ? 'Remove from favourites' : 'Save to favourites';
        button.setAttribute('aria-pressed', String(saved));
    };
    customer().then(async (account) => {
        if (!account) {
            button.onclick = () => { location.href = 'login.html'; };
            button.disabled = false;
            return;
        }
        saved = Boolean(await checked(supabase.from('favourites').select('product_id').eq('user_id', account.user.id).eq('product_id', productId).maybeSingle()));
        update();
        button.disabled = false;
        button.onclick = async () => {
            button.disabled = true;
            try {
                const query = supabase.from('favourites');
                await checked(saved ? query.delete().eq('user_id', account.user.id).eq('product_id', productId) : query.insert({ user_id: account.user.id, product_id: productId }));
                saved = !saved;
                update();
            } catch (error) {
                button.textContent = error.message || 'Unable to save favourite';
            } finally {
                button.disabled = false;
            }
        };
    }).catch(() => { button.textContent = 'Favourites unavailable'; });
    return button;
}
