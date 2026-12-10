/**
 * Site-wide settings. Fill SUPABASE_* to turn on shared (all-player) rankings and the online inbox.
 * Left empty, rankings fall back to this device only and bug reports open a prefilled GitHub issue.
 * The anon key is public by design; table access is limited by the RLS policies in supabase/schema.sql.
 */
export const SUPABASE_URL = 'https://sqrjfozyvdstwnnsmypm.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_GbdWiR6jFpoACoK8jZ_qpA_lIrLnfGt';

export const GITHUB_REPO = 'aidopro/game-oasis';
export const SITE_NAME = 'Game Oasis';
