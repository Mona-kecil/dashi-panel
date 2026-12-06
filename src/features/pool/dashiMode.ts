/**
 * Dashi shows quota and nothing else. This one switch makes "/" and "/dashboard" render the pool
 * page and hides the sidebar. Every other route stays registered and reachable by its URL.
 * Set it to false to get the upstream home page and navigation back.
 */
export const DASHI_QUOTA_ONLY = true;

export const DASHI_SHELL_CLASS = DASHI_QUOTA_ONLY ? 'app-shell--quota-only' : '';
