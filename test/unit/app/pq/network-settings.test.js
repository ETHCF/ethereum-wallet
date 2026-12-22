import assert from 'assert';

import {
  ACCOUNT_RUNTIME_HEX,
  ACCOUNT_TEMPLATE_ADDRESS,
  ACCOUNT_TEMPLATE_INITCODE,
  DEFAULT_POST_QUANTUM_CONFIG,
  DETERMINISTIC_DEPLOYER,
  MIGRATOR_ADDRESS,
  MIGRATOR_INITCODE,
  MIGRATOR_RUNTIME_HEX,
  accountInitcode,
  classifyAccountCode,
  createPostQuantumConfig,
  ecdsaDisabledDelegation,
} from '../../../../app/scripts/lib/pq/contracts';
import {
  DEFAULT_POST_QUANTUM_SETTINGS,
  canUsePostQuantum,
  getInvalidPostQuantumFields,
  getPostQuantumNetwork,
  hasMigratedAccounts,
  normalizePostQuantumSettings,
} from '../../../../app/scripts/lib/pq/network-settings';

const VERIFIER = `0x${'0'.repeat(36)}91b4`;
const ADDRESS = `0x${'Ab'.repeat(20)}`;
const KEY_HASH = `0x${'11'.repeat(32)}`;

describe('post-quantum networks', function () {
  describe('configuration', function () {
    it('is the Hegota one by default', function () {
      for (const config of [
        DEFAULT_POST_QUANTUM_CONFIG,
        createPostQuantumConfig(
          normalizePostQuantumSettings(DEFAULT_POST_QUANTUM_SETTINGS, '0x539'),
        ),
      ]) {
        assert.equal(config.verifier, `0x${'0'.repeat(36)}81a3`);
        assert.equal(config.proofGas, 21300);
        assert.equal(config.deployer, DETERMINISTIC_DEPLOYER);
        assert.equal(config.accountRuntime, ACCOUNT_RUNTIME_HEX);
        assert.deepEqual(config.template, {
          address: ACCOUNT_TEMPLATE_ADDRESS,
          initcode: ACCOUNT_TEMPLATE_INITCODE,
          runtime: ACCOUNT_RUNTIME_HEX,
          deployable: true,
        });
        assert.deepEqual(config.migrator, {
          address: MIGRATOR_ADDRESS,
          initcode: MIGRATOR_INITCODE,
          runtime: MIGRATOR_RUNTIME_HEX,
          deployable: true,
        });
        assert.equal(
          config.canaryInitcode(KEY_HASH),
          accountInitcode(KEY_HASH),
        );
      }
    });

    it('puts another verifier in the account code, changing nothing else', function () {
      const { accountRuntime, template, canaryInitcode, migrator } =
        createPostQuantumConfig({ verifier: VERIFIER });
      assert.equal(
        accountRuntime,
        ACCOUNT_RUNTIME_HEX.replace('6181a3', '6191b4'),
      );
      assert.notEqual(template.address, ACCOUNT_TEMPLATE_ADDRESS);
      assert.ok(canaryInitcode(KEY_HASH).endsWith(accountRuntime.slice(2)));
      assert.equal(migrator.address, MIGRATOR_ADDRESS);
    });

    it('derives both addresses from the deployer', function () {
      const config = createPostQuantumConfig({ deployer: ADDRESS });
      assert.notEqual(config.template.address, ACCOUNT_TEMPLATE_ADDRESS);
      assert.notEqual(config.migrator.address, MIGRATOR_ADDRESS);
      assert.equal(config.template.deployable, true);
    });

    it('uses entered contracts, which it cannot deploy', function () {
      const { template } = createPostQuantumConfig({ template: ADDRESS });
      assert.equal(template.address, ADDRESS.toLowerCase());
      assert.equal(template.deployable, false);
      assert.equal(template.runtime, ACCOUNT_RUNTIME_HEX);
      const code = ecdsaDisabledDelegation(template.address);
      assert.equal(classifyAccountCode(code, template.address), 'migrated');
      assert.notEqual(classifyAccountCode(code), 'migrated');
    });
  });

  describe('settings', function () {
    it('finds invalid fields', function () {
      assert.deepEqual(getInvalidPostQuantumFields({}), []);
      const invalid = {
        // Does not fit the two-byte push in the account code.
        verifier: [ADDRESS, `0x${'0'.repeat(35)}10000`, '0x81a3', ''],
        proofGas: ['', '0', '-1', '1.5', '0x5', '10000001'],
        deployer: ['', '0x1', `0x${'0'.repeat(40)}`],
        template: ['0x1'],
        migrator: ['nope'],
      };
      for (const [field, values] of Object.entries(invalid)) {
        for (const value of values) {
          assert.deepEqual(
            getInvalidPostQuantumFields({ [field]: value }),
            [field],
            `${field}: ${value}`,
          );
        }
      }
    });

    it('refuses the chain ID of a public network without such accounts', function () {
      assert.equal(canUsePostQuantum('0x1'), false);
      assert.equal(canUsePostQuantum('1'), false);
      assert.equal(canUsePostQuantum('0xaa36a7'), false);
      assert.equal(canUsePostQuantum(undefined), false);
      assert.equal(canUsePostQuantum('0x2a0f1895'), true);
      assert.equal(canUsePostQuantum('1337'), true);
      assert.throws(
        () => normalizePostQuantumSettings({}, '0x1'),
        /public network/u,
      );
    });

    it('saves only known fields, in one form', function () {
      assert.deepEqual(
        normalizePostQuantumSettings(
          { proofGas: '30000', template: ADDRESS, extra: 1 },
          '0x539',
        ),
        {
          ...DEFAULT_POST_QUANTUM_SETTINGS,
          proofGas: 30000,
          template: ADDRESS.toLowerCase(),
        },
      );
    });

    it('belongs to the selected network, not to every one with its chain ID', function () {
      const postQuantum = normalizePostQuantumSettings({}, '0x539');
      const networks = [
        { rpcUrl: 'http://a.test', chainId: '0x539', postQuantum },
        { rpcUrl: 'http://b.test', chainId: '1337' },
      ];
      const select = (rpcTarget, chainId = '0x539') =>
        getPostQuantumNetwork({ type: 'rpc', rpcTarget, chainId }, networks);
      assert.deepEqual(select('http://a.test'), {
        settings: postQuantum,
        custom: true,
        chainId: '0x539',
      });
      assert.equal(select('http://b.test'), undefined);
      assert.equal(select('http://a.test', '0x53a'), undefined);
      // The user's own node for the Hegota devnet.
      assert.equal(select('http://c.test', '0x2a0f1895').custom, false);
    });

    it('knows whether an account migrated with its settings', function () {
      const postQuantum = normalizePostQuantumSettings({}, '0x539');
      const network = { chainId: '1337', postQuantum };
      const records = (record) => ({ '0x539': { [ADDRESS]: record } });
      const template = ACCOUNT_TEMPLATE_ADDRESS;
      assert.equal(hasMigratedAccounts(network, undefined), false);
      assert.equal(hasMigratedAccounts(network, records({ template })), false);
      assert.equal(
        hasMigratedAccounts(network, records({ template, migratedAt: 1 })),
        true,
      );
      assert.equal(
        hasMigratedAccounts(
          network,
          records({ template: ADDRESS, migratedAt: 1 }),
        ),
        false,
      );
    });
  });
});
