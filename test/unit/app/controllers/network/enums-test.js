import { strict as assert } from 'assert';

import {
  BUILT_IN_NETWORKS,
  MAINNET,
  getBuiltInNetworkByNetworkId,
} from '../../../../../app/scripts/controllers/network/enums';

describe('BUILT_IN_NETWORKS', function () {
  it('gives every network its ID', function () {
    for (const network of Object.values(BUILT_IN_NETWORKS)) {
      assert.equal(BigInt(network.networkId), BigInt(network.chainId));
      assert.equal(getBuiltInNetworkByNetworkId(network.networkId), network);
    }
  });

  it('cannot be changed by code that shares it', function () {
    const mainnet = BUILT_IN_NETWORKS[MAINNET];
    assert.throws(() => {
      BUILT_IN_NETWORKS.other = {};
    }, TypeError);
    assert.throws(() => {
      mainnet.rpcUrl = 'https://other.test';
    }, TypeError);
    assert.throws(() => mainnet.fallbackRpcUrls.push('x'), TypeError);
  });
});
