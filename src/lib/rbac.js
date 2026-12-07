/**
 * Centralized Permission Resolver for Pairo Enterprise RBAC
 */

export const PERMISSION_MODULES = {
    PRODUCTS: 'products',
    ORDERS: 'orders',
    CUSTOMERS: 'customers',
    BLOGS: 'blogs',
    STAFF: 'staff',
    SETTINGS: 'settings',
    ANALYTICS: 'analytics',
    MEDIA: 'media',
    PROMOTIONS: 'promotions',
    SEO: 'seo',
    SCRIPTS: 'scripts',
    PAGES: 'pages',
    SUBMISSIONS: 'submissions',
    REVIEWS: 'reviews',
    AFFILIATES: 'affiliates',
    MARKETING: 'marketing'
};

export const ACTIONS = {
    VIEW: 'view',
    CREATE: 'create',
    EDIT: 'edit',
    DELETE: 'delete',
    PUBLISH: 'publish',
    REFUND: 'refund',
    // Submit a refund for admin approval (no money moves until someone with "refund" approves it).
    REFUND_REQUEST: 'refund_request',
    UPDATE: 'update',
    MANAGE: 'manage',
    MANAGE_ROLES: 'manage_roles',
    SETTINGS: 'settings'
};

/**
 * Checks if a staff member has permission to perform an action on a module.
 * 
 * @param {Object} staff - The staff object from the session (must include role and permissions)
 * @param {string} permissionKey - Format: "module.action" (e.g., "products.create")
 * @returns {boolean}
 */
export function can(staff, permissionKey) {
    if (!staff) return false;
    
    // Normalize role location (NextAuth session might store it as role or roleId)
    const role = staff.role || staff.roleId;
    if (!role) return false;

    // Super Admin Bypass
    if (role.slug === 'super-admin') return true;

    if (!permissionKey.includes('.')) {
        console.warn(`Invalid permission key format: ${permissionKey}. Expected "module.action"`);
        return false;
    }

    const [module, action] = permissionKey.split('.');
    
    // Check if the role has this specific action for the module
    const rolePermissions = role.permissions || {};
    const moduleActions = rolePermissions[module] || [];

    if (moduleActions.includes(action)) return true;

    // Any email-marketing permission (create, edit, publish, ...) is useless without being able to
    // open the Marketing screens, so it implies marketing.view.
    return module === PERMISSION_MODULES.MARKETING && action === ACTIONS.VIEW && moduleActions.length > 0;
}

/**
 * Utility to group permissions for the UI Matrix
 */
export const ALL_PERMISSIONS = {
    [PERMISSION_MODULES.PRODUCTS]: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE],
    [PERMISSION_MODULES.ORDERS]: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.UPDATE, ACTIONS.REFUND, ACTIONS.REFUND_REQUEST],
    [PERMISSION_MODULES.CUSTOMERS]: [ACTIONS.VIEW, ACTIONS.EDIT, ACTIONS.DELETE],
    [PERMISSION_MODULES.BLOGS]: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.PUBLISH, ACTIONS.DELETE],
    [PERMISSION_MODULES.STAFF]: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE, ACTIONS.MANAGE_ROLES],
    [PERMISSION_MODULES.SCRIPTS]: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE, ACTIONS.PUBLISH],
    [PERMISSION_MODULES.PROMOTIONS]: [ACTIONS.VIEW, ACTIONS.MANAGE],
    [PERMISSION_MODULES.SEO]: [ACTIONS.VIEW, ACTIONS.EDIT, 'sitemap', 'schema'],
    [PERMISSION_MODULES.SETTINGS]: [ACTIONS.VIEW, ACTIONS.EDIT, ACTIONS.MANAGE],
    [PERMISSION_MODULES.ANALYTICS]: [ACTIONS.VIEW],
    [PERMISSION_MODULES.MEDIA]: [ACTIONS.MANAGE],
    [PERMISSION_MODULES.PAGES]: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE, ACTIONS.PUBLISH],
    [PERMISSION_MODULES.SUBMISSIONS]: [ACTIONS.VIEW, 'reply', 'assign', ACTIONS.DELETE, 'export', 'manage_spam'],
    [PERMISSION_MODULES.REVIEWS]: [ACTIONS.VIEW, ACTIONS.EDIT, ACTIONS.DELETE, 'moderate'],
    [PERMISSION_MODULES.AFFILIATES]: [ACTIONS.VIEW, ACTIONS.MANAGE, 'payouts', ACTIONS.SETTINGS],
    // Email marketing: view = see contacts, campaigns, reports and the email log; create/edit/delete =
    // contacts, lists, templates, campaigns and automations; publish = send or schedule a campaign,
    // switch an automation on, email a contact; settings = sender identity and delivery mode.
    [PERMISSION_MODULES.MARKETING]: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE, ACTIONS.PUBLISH, ACTIONS.SETTINGS]
};

/** The role's permissions as "module.action" keys; a Super Admin role holds every permission. */
export function rolePermissionKeys(role) {
    if (!role) return [];
    if (role.slug === 'super-admin') return Object.entries(ALL_PERMISSIONS).flatMap(([m, acts]) => acts.map((a) => `${m}.${a}`)).concat('super-admin.*');
    const perms = role.permissions instanceof Map ? Object.fromEntries(role.permissions) : (role.permissions || {});
    return Object.entries(perms).flatMap(([m, acts]) => (Array.isArray(acts) ? acts.map((a) => `${m}.${a}`) : []));
}

/**
 * The permissions `role` would give that `actor` (a session user) doesn't have. Staff may only
 * hand out, or take over accounts with, permissions they hold themselves; otherwise someone who
 * can create users could create one with more power than they have and sign in as it.
 */
export function permissionsBeyond(actor, role) {
    const actorRole = actor?.role || actor?.roleId;
    if (actorRole?.slug === 'super-admin') return [];
    return rolePermissionKeys(role).filter((key) => key === 'super-admin.*' || !can(actor, key));
}

/** Only the permission keys the dashboard knows; anything else is dropped. */
export function knownPermissions(permissions) {
    const out = {};
    const entries = permissions instanceof Map ? [...permissions.entries()] : Object.entries(permissions || {});
    for (const [module, actions] of entries) {
        const allowed = ALL_PERMISSIONS[module];
        if (!allowed || !Array.isArray(actions)) continue;
        const kept = [...new Set(actions.filter((a) => typeof a === 'string' && allowed.includes(a)))];
        if (kept.length) out[module] = kept;
    }
    return out;
}

export const isSuperAdmin = (user) => (user?.role || user?.roleId)?.slug === 'super-admin';
