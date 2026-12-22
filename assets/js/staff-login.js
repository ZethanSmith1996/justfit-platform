
import { supabase } from './supabase-client.js';

import {
    signIn,
    signOut,
    getCurrentProfile,
    isStaff,
    isAdministrator
} from './auth.js';

// =====================================================
// Staff Login Interface
// =====================================================

const form = document.getElementById(
    'staff-login-form'
);

const emailInput = document.getElementById(
    'email'
);

const passwordInput = document.getElementById(
    'password'
);

const loginButton = document.getElementById(
    'login-button'
);

const message = document.getElementById(
    'login-message'
);

const passwordToggle = document.getElementById(
    'toggle-password'
);

// Display an accessible error message.

function showError(text) {

    message.textContent = text;
    message.hidden = false;

}

function clearError() {

    message.textContent = '';
    message.hidden = true;

}

// Prevent duplicate login requests.

function setLoading(loading) {

    loginButton.disabled = loading;

    loginButton.textContent = loading
        ? 'Signing in...'
        : 'Sign in';

    emailInput.disabled = loading;
    passwordInput.disabled = loading;

}

// Redirect staff to the appropriate workspace.

function redirectStaff(profile) {

    if (isAdministrator(profile)) {

        window.location.replace(
            'cms/index.html'
        );

    } else {

        window.location.replace(
            'epos/index.html'
        );

    }

}

// Password visibility control.

passwordToggle.addEventListener(
    'click',
    () => {

        const visible =
            passwordInput.type === 'text';

        passwordInput.type = visible
            ? 'password'
            : 'text';

        passwordToggle.textContent = visible
            ? 'Show'
            : 'Hide';

        passwordToggle.setAttribute(
            'aria-pressed',
            String(!visible)
        );

    }
);

// Staff login submission.

form.addEventListener(
    'submit',
    async (event) => {

        event.preventDefault();

        clearError();

        const email = emailInput.value.trim();
        const password = passwordInput.value;

        setLoading(true);

        let authenticated = false;
        let redirecting = false;

        try {

            await signIn(email, password);

            authenticated = true;

            const profile =
                await getCurrentProfile();

            if (!isStaff(profile)) {

                await signOut();

                authenticated = false;

                showError(
                    'This account does not have staff access.'
                );

                return;

            }

            redirectStaff(profile);
            redirecting = true;

        } catch (error) {

            if (authenticated) {

                try {

                    await signOut();

                } catch (signOutError) {

                    console.error(
                        'Session cleanup failed.'
                    );

                }

            }

            showError(
                'Unable to sign in. Please check your details and try again.'
            );

        } finally {

            passwordInput.value = '';

            if (!redirecting) {
                setLoading(false);
            }

        }

    }
);

// Check whether staff already have a valid session.

async function initialiseLogin() {

    let redirecting = false;

    try {

        const { data, error } =
            await supabase.auth.getSession();

        if (error) {
            throw error;
        }

        if (data.session) {

            const profile =
                await getCurrentProfile();

            if (isStaff(profile)) {

                redirectStaff(profile);
                redirecting = true;

                return;

            }

        }

    } catch (error) {

        showError(
            'Unable to verify your existing session. Please sign in again.'
        );

    } finally {

        if (!redirecting) {
            setLoading(false);
        }

    }

}

initialiseLogin();
