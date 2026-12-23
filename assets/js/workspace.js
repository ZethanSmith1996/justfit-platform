
import { supabase } from './supabase-client.js';

import {
    ROLES,
    requireRole,
    signOut
} from './auth.js';

// =====================================================
// Shared Staff Workspace
// =====================================================

const loginUrl = new URL(
    '../../staff-login.html',
    import.meta.url
).href;

const roleLabels = {
    [ROLES.ADMIN]: 'Administrator',
    [ROLES.STAFF]: 'Retail Staff'
};

let checking = false;
let signingOut = false;

async function initialiseWorkspace() {

    if (checking || signingOut) {
        return;
    }

    checking = true;

    const workspace = document.getElementById(
        'workspace'
    );

    const loading = document.getElementById(
        'workspace-loading'
    );

    workspace.hidden = true;
    loading.hidden = false;

    try {

        const access = document.body.dataset.access;

        const allowedRoles = access === 'admin'
            ? [ROLES.ADMIN]
            : access === 'staff'
                ? [ROLES.ADMIN, ROLES.STAFF]
                : [];

        if (allowedRoles.length === 0) {
            throw new Error(
                'Missing workspace access configuration'
            );
        }

        const profile = await requireRole(
            allowedRoles,
            loginUrl
        );

        if (!profile) {
            return;
        }

        const fullName = [
            profile.first_name,
            profile.last_name
        ].filter(Boolean).join(' ');

        const roleName = roleLabels[profile.role];

        document.querySelectorAll(
            '[data-staff-name]'
        ).forEach(element => {

            element.textContent =
                fullName || roleName;

        });

        document.querySelectorAll(
            '[data-staff-role]'
        ).forEach(element => {

            element.textContent = roleName;

        });

        document.querySelectorAll(
            '[data-admin-only]'
        ).forEach(element => {

            element.hidden =
                profile.role !== ROLES.ADMIN;

        });

    loading.hidden = true;
    workspace.hidden = false;

    document.dispatchEvent(
        new CustomEvent('justfit:workspace-ready', {
            detail: {
                profile
            }
        })
    );

    } catch (error) {

        console.error(
            'Workspace initialisation failed:',
            error.message
        );

        window.location.replace(loginUrl);

    } finally {

        checking = false;

    }

}

// Sign out of the current staff session.

document.querySelectorAll(
    '[data-signout]'
).forEach(button => {

    button.addEventListener('click', async () => {

        signingOut = true;
        button.disabled = true;
        button.textContent = 'Signing out...';

        try {

            await signOut();

            window.location.replace(loginUrl);

        } catch (error) {

            signingOut = false;

            button.disabled = false;
            button.textContent = 'Sign out';

            const message = document.getElementById(
                'workspace-error'
            );

            message.textContent =
                'Unable to sign out. Please try again.';

            message.hidden = false;

        }

    });

});

// Responsive navigation.

const menuButton = document.getElementById(
    'workspace-menu-toggle'
);

const sidebar = document.getElementById(
    'workspace-sidebar'
);

menuButton?.addEventListener('click', () => {

    const open = sidebar.classList.toggle(
        'is-open'
    );

    menuButton.setAttribute(
        'aria-expanded',
        String(open)
    );

});

// Respond to session changes, including sign-out
// from another tab.

supabase.auth.onAuthStateChange(
    (event) => {

        if (event === 'SIGNED_OUT') {

            document.getElementById(
                'workspace'
            ).hidden = true;

            window.location.replace(loginUrl);

        }

    }
);

// Revalidate access when returning to the page.

window.addEventListener('pageshow', event => {

    if (event.persisted) {
        initialiseWorkspace();
    }

});

document.addEventListener(
    'visibilitychange',
    () => {

        if (
            document.visibilityState === 'visible'
        ) {
            initialiseWorkspace();
        }

    }
);

initialiseWorkspace();
