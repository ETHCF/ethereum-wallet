const path = require('path');

// The copy @lavamoat/webpack uses, which is not a dependency of our own.
/* eslint-disable import-x/no-dynamic-require, n/no-extraneous-require */
const { loadPoliciesSync } = require(
  require.resolve('lavamoat-core', {
    paths: [path.dirname(require.resolve('@lavamoat/webpack'))],
  }),
);
/* eslint-enable import-x/no-dynamic-require, n/no-extraneous-require */

module.exports = loadLavaMoatPolicy;

/**
 * Loads a LavaMoat policy with its overrides applied, as the plugin would,
 * but so that an override can narrow a whole global to several of its members.
 *
 * That takes a denied parent ("chrome": false) with the members allowed, and
 * lavamoat-core 19 then grants only the last member: each replaces the ones
 * before. Without the parent all are granted, and nothing else is, since what
 * a policy does not list is denied.
 *
 * @param {string} location - The directory with the policy files
 * @returns {object} The policy to apply
 */
function loadLavaMoatPolicy(location) {
  const { policy, applyOverride } = loadPoliciesSync({
    policyPath: path.join(location, 'policy.json'),
    policyOverridePath: path.join(location, 'policy-override.json'),
    debugMode: false,
  });
  const merged = applyOverride(policy);
  for (const { globals = {} } of Object.values(merged.resources)) {
    for (const [name, access] of Object.entries(globals)) {
      const hasAllowedMember = Object.entries(globals).some(
        ([member, memberAccess]) =>
          memberAccess !== false && member.startsWith(`${name}.`),
      );
      if (access === false && hasAllowedMember) {
        delete globals[name];
      }
    }
  }
  return merged;
}
