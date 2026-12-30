import { strict as assert } from 'assert';

import TxUtils from '../../../../../app/scripts/controllers/transactions/tx-gas-utils';
import { createTransaction } from '../../../../../app/scripts/lib/transaction-codec';
import { hexToBn, bnToHex } from '../../../../../app/scripts/lib/util';

describe('txUtils', function () {
  let txUtils;

  before(function () {
    txUtils = new TxUtils(
      new Proxy(
        {},
        {
          get: () => {
            return () => undefined;
          },
        },
      ),
    );
  });

  describe('chain Id', function () {
    it('prepares a transaction with the provided chainId', function () {
      const txParams = {
        to: '0x70ad465e0bab6504002ad58c744ed89c7da38524',
        from: '0x69ad465e0bab6504002ad58c744ed89c7da38525',
        value: '0x0',
        gas: '0x7b0c',
        gasPrice: '0x199c82cc00',
        data: '0x',
        nonce: '0x3',
      };
      const ethTx = createTransaction(txParams, 42);
      assert.equal(
        Number(ethTx.common.chainId()),
        42,
        'chainId is set on the transaction',
      );
    });
  });

  describe('addGasBuffer', function () {
    it('multiplies by 1.5, when within block gas limit', function () {
      // naive estimatedGas: 0x16e360 (1.5 mil)
      const inputHex = '0x16e360';
      // dummy gas limit: 0x3d4c52 (4 mil)
      const blockGasLimitHex = '0x3d4c52';
      const output = txUtils.addGasBuffer(inputHex, blockGasLimitHex);
      const inputBn = hexToBn(inputHex);
      const outputBn = hexToBn(output);
      const expectedBn = inputBn.muln(3).divn(2);
      assert.ok(outputBn.eq(expectedBn), 'returns 1.5 the input value');
    });

    [
      // [block gas limit, estimate, expected]
      [68000000, 21000, 31500],
      [68000000, 2000000, 3000000],
      [68000000, 45000000, 61200000],
      [200000000, 2000000, 3000000],
      [200000000, 100000000, 150000000],
    ].forEach(([blockLimit, estimate, expected]) => {
      it(`buffers ${estimate} gas to ${expected} in a ${blockLimit} gas block`, function () {
        const hex = (value) => `0x${value.toString(16)}`;
        assert.equal(
          Number(txUtils.addGasBuffer(hex(estimate), hex(blockLimit))),
          expected,
        );
      });
    });

    it('uses original estimatedGas, when above block gas limit', function () {
      // naive estimatedGas: 0x16e360 (1.5 mil)
      const inputHex = '0x16e360';
      // dummy gas limit: 0x0f4240 (1 mil)
      const blockGasLimitHex = '0x0f4240';
      const output = txUtils.addGasBuffer(inputHex, blockGasLimitHex);
      const outputBn = hexToBn(output);
      const expectedBn = hexToBn(inputHex);
      assert.ok(
        outputBn.eq(expectedBn),
        'returns the original estimatedGas value',
      );
    });

    it('buffers up to recommend gas limit recommended ceiling', function () {
      // naive estimatedGas: 0x16e360 (1.5 mil)
      const inputHex = '0x16e360';
      // dummy gas limit: 0x1e8480 (2 mil)
      const blockGasLimitHex = '0x1e8480';
      const blockGasLimitBn = hexToBn(blockGasLimitHex);
      const ceilGasLimitBn = blockGasLimitBn.muln(9).divn(10);
      const output = txUtils.addGasBuffer(inputHex, blockGasLimitHex);
      const expectedHex = bnToHex(ceilGasLimitBn);
      assert.equal(
        output,
        expectedHex,
        'returns the gas limit recommended ceiling value',
      );
    });
  });
});
