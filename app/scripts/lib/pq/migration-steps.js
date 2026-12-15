// The steps of migrating an account to a post-quantum key, in order. Shared
// by the background and the UI, so it imports nothing.
export const MIGRATION_STEPS = Object.freeze([
  'preflight',
  'contracts',
  'canary',
  'confirm',
  'migrate',
  'postflight',
]);
