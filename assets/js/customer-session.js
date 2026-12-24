// Resolve the authenticated customer without treating staff as customers.
import { supabase } from './supabase-client.js';

export async function checked(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data;
}

export async function customer() {
    const session = await checked(supabase.auth.getSession());
    if (!session.session) return null;
    const { user } = await checked(supabase.auth.getUser());
    const profile = await checked(supabase.from('profiles').select('*').eq('id', user.id).single());
    return profile.role === 'customer' ? { user, profile } : null;
}
