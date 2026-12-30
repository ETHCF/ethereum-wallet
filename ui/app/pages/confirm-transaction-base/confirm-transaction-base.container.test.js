import assert from 'assert';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

let mapStateToProps, mergeProps;

proxyquire('./confirm-transaction-base.container.js', {
  'react-redux': {
    connect: (ms, _md, mp) => {
      mapStateToProps = ms;
      mergeProps = mp;
      return () => ({});
    },
  },
});

describe('ConfirmTransactionBase container', function () {
  const from = '0x1111111111111111111111111111111111111111';
  const to = '0x2222222222222222222222222222222222222222';
  const txParams = { from, to, gas: '0x5208', gasPrice: '0x1', value: '0x0' };

  const stateWith = (unapprovedTxs) => ({
    appState: {},
    confirmTransaction: { txData: { id: 7, txParams }, tokenProps: {} },
    history: { mostRecentOverviewPage: '/' },
    ecfWallet: {
      accounts: { [from]: { address: from, balance: '0x0' } },
      addressBook: {},
      assetImages: {},
      cachedBalances: {},
      ensResolutionsByAddress: {},
      identities: { [from]: { address: from, name: 'Account' } },
      network: '1',
      nativeCurrency: 'ETH',
      preferences: {},
      provider: { chainId: '0x1', type: 'mainnet' },
      selectedAddress: from,
      tokens: [],
      unapprovedTxs,
    },
    gas: { customData: {} },
  });

  it('reports a transaction that is no longer waiting', function () {
    const { transactionMissing } = mapStateToProps(stateWith({}), {
      params: { id: '7' },
    });
    assert.equal(transactionMissing, true);
  });

  it('finds a transaction that is waiting', function () {
    const { transactionMissing } = mapStateToProps(
      stateWith({ 7: { id: 7, txParams } }),
      { params: { id: '7' } },
    );
    assert.equal(transactionMissing, false);
  });

  it('passes on a failed simulation without changing the state', function () {
    const simulationFails = { reason: 'reverted' };
    const state = stateWith({ 7: { id: 7, txParams, simulationFails } });
    const before = JSON.stringify(state);
    const { txData } = mapStateToProps(state, { params: { id: '7' } });
    assert.deepEqual(txData.simulationFails, simulationFails);
    assert.equal(JSON.stringify(state), before);
  });

  it('names a recipient saved as a contact on this network', function () {
    const nameOn = (network) => {
      const state = stateWith({ 7: { id: 7, txParams } });
      state.ecfWallet.addressBook = {
        [network]: { [to]: { address: to, name: 'Alice' } },
      };
      return mapStateToProps(state, { params: { id: '7' } }).toNickname;
    };
    assert.equal(nameOn('1'), 'Alice');
    assert.equal(nameOn('5'), '');
  });

  it('rejects only the transactions it counts, not other networks’', function () {
    const pending = (id, ecfWalletNetworkId) => ({
      id,
      ecfWalletNetworkId,
      txParams,
    });
    const stateProps = mapStateToProps(
      stateWith({
        7: pending(7, '1'),
        8: pending(8, '1'),
        9: pending(9, '11155111'),
      }),
      { params: { id: '7' } },
    );
    const cancelAllTransactions = sinon.spy();
    mergeProps(
      stateProps,
      { cancelAllTransactions },
      {},
    ).cancelAllTransactions();

    assert.equal(stateProps.unapprovedTxCount, 2);
    assert.deepEqual(
      cancelAllTransactions.firstCall.args[0].map(({ id }) => id),
      [7, 8],
    );
  });
});
