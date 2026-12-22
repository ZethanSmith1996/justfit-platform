
import { supabase } from './supabase-client.js';

// =====================================================
// JustFit Platform
// Shared Authentication Module
// =====================================================

export const ROLES = Object.freeze({
    ADMIN: 'administrator',
    STAFF: 'retail_staff',
    CUSTOMER: 'customer'
});

// Retrieve and validate the current authenticated user.

export async function getCurrentUser() {

    const { data, error } =
        await supabase.auth.getUser();

    if (error) {
        throw error;
    }

    return data.user ?? null;

}

// Retrieve the user's profile and assigned role.

export async function getCurrentProfile() {

    const user = await getCurrentUser();

    if (!user) {
        return null;
    }

    const { data, error } = await supabase
        .from('profiles')
        .select(
            'id, first_name, last_name, role'
        )
        .eq('id', user.id)
        .single();

    if (error) {
        throw error;
    }

    return data;

}

// Determine whether a profile belongs to staff.

export function isStaff(profile) {

    return [
        ROLES.ADMIN,
        ROLES.STAFF
    ].includes(profile?.role);

}

// Determine whether a profile is an administrator.

export function isAdministrator(profile) {

    return profile?.role === ROLES.ADMIN;

}

// Sign in using Supabase Authentication.

export async function signIn(email, password) {

    const { data, error } =
        await supabase.auth.signInWithPassword({
            email: email.trim(),
            password
        });

    if (error) {
        throw error;
    }

    return data.user;

}

// Sign out of the current session.

export async function signOut() {

    const { error } =
        await supabase.auth.signOut({
            scope: 'local'
        });

    if (error) {
        throw error;
    }

}

// Require an authorised role before loading a page.

export async function requireRole(
    allowedRoles,
    loginUrl = '../staff-login.html'
) {

    try {

        const profile = await getCurrentProfile();

        if (!profile) {

            window.location.replace(loginUrl);
            return null;

        }

        if (!allowedRoles.includes(profile.role)) {

            if (isStaff(profile)) {

                window.location.replace(
                    new URL(
                        '../../epos/index.html',
                        import.meta.url
                    ).href
                );

            } else {

                window.location.replace(loginUrl);

            }

            return null;

        }

        return profile;

    } catch (error) {

        console.error(
            'Authentication verification failed:',
            error.message
        );

        window.location.replace(loginUrl);

        return null;

    }

}

// Shared staff access guard.

export async function requireStaff(
    loginUrl = '../staff-login.html'
) {

    return requireRole(
        [ROLES.ADMIN, ROLES.STAFF],
        loginUrl
    );

}

// Administrator-only access guard.

export async function requireAdministrator(
    loginUrl = '../staff-login.html'
) {

    return requireRole(
        [ROLES.ADMIN],
        loginUrl
    );

}
