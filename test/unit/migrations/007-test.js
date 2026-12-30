import { strict as assert } from 'assert';

import migration7 from '../../../app/scripts/migrations/007';

describe('migration #7', function () {
  const migrate = (data) => migration7.migrate({ meta: { version: 6 }, data });

  it('moves transactions, balances and contacts from hex to decimal IDs', async function () {
    const contact = (name, chainId) => ({ name, chainId });
    const { meta, data } = await migrate({
      TransactionController: {
        transactions: [
          { id: 1, ecfWalletNetworkId: '0x1' },
          { id: 2, ecfWalletNetworkId: '1' },
          { id: 3, ecfWalletNetworkId: '0x89' },
          { id: 4 },
        ],
      },
      CachedBalancesController: {
        cachedBalances: {
          '0x1': { '0xa': '0x1', '0xb': '0x2' },
          1: { '0xa': '0x9' },
          '0x539': { '0xa': '0x3' },
        },
      },
      AddressBookController: {
        addressBook: {
          '0x1': { '0xa': contact('Old', '0x1'), '0xb': contact('Bob', '0x1') },
          1: { '0xa': contact('Alice', '1') },
        },
      },
    });
    assert.equal(meta.version, 7);
    assert.deepEqual(
      data.TransactionController.transactions.map(
        ({ ecfWalletNetworkId }) => ecfWalletNetworkId,
      ),
      ['1', '1', '137', undefined],
    );
    assert.deepEqual(data.CachedBalancesController.cachedBalances, {
      1: { '0xa': '0x9', '0xb': '0x2' },
      1337: { '0xa': '0x3' },
    });
    assert.deepEqual(data.AddressBookController.addressBook, {
      1: { '0xa': contact('Alice', '1'), '0xb': contact('Bob', '1') },
    });
  });

  it('leaves a new wallet and unknown IDs alone', async function () {
    assert.deepEqual((await migrate({})).data, {});
    const data = {
      CachedBalancesController: { cachedBalances: { '0xzz': {}, 5777: {} } },
      AddressBookController: { addressBook: {} },
    };
    assert.deepEqual((await migrate(data)).data, data);
  });
});
