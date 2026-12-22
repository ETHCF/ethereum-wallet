import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import NetworksTab from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import * as actions from '../../../../store/actions';

const MINE = {
  rpcUrl: 'http://10.0.0.1:8545',
  chainId: '0x539',
  nickname: 'Mine',
};

describe('NetworksTab', function () {
  let setUseBuiltInNetworks;

  beforeEach(function () {
    setUseBuiltInNetworks = sinon.stub().callsArgWith(1, null);
    actions._setBackgroundConnection({ setUseBuiltInNetworks });
  });

  const renderTab = (ecfWallet) => {
    const store = configureMockStore([thunk])({
      ecfWallet: {
        provider: { type: 'mainnet' },
        frequentRpcListDetail: [],
        useBuiltInNetworks: true,
        ...ecfWallet,
      },
      appState: {},
    });
    const view = renderWithProvider(<NetworksTab />, store, {
      t: (key) => key,
      pathname: '/',
    });
    return {
      ...view,
      names: () =>
        [
          ...view.container.querySelectorAll(
            '.networks-tab__networks-list-name',
          ),
        ].map((item) => item.textContent),
    };
  };

  it('turns the built-in networks off', function () {
    const { getByRole, names } = renderTab({ frequentRpcListDetail: [MINE] });
    assert.ok(names().includes('Ethereum Mainnet'));
    fireEvent.click(getByRole('switch'));
    assert.equal(setUseBuiltInNetworks.firstCall.args[0], false);
  });

  it('explains that turning them off needs another network', function () {
    const { queryByRole, getByText } = renderTab();
    assert.equal(queryByRole('switch'), null);
    assert.ok(getByText('showBuiltInNetworksNeedsNetwork'));
  });

  it('lists only the user’s networks while they are off, and turns them on', function () {
    const { getByRole, names } = renderTab({
      provider: { type: 'rpc', rpcTarget: MINE.rpcUrl },
      frequentRpcListDetail: [MINE],
      useBuiltInNetworks: false,
    });
    assert.deepEqual(names(), ['Mine']);
    fireEvent.click(getByRole('switch'));
    assert.equal(setUseBuiltInNetworks.firstCall.args[0], true);
  });
});
