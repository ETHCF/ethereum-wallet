import assert from 'assert';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

import { TOKEN_TRANSFER_FUNCTION_SIGNATURE } from '../../send.constants';

const stubs = {
  encode: sinon.stub().returns([0x12, 0x34]),
};

const sendUtils = proxyquire('../send-footer.utils.js', {
  '@metamask/abi-utils': {
    encode: stubs.encode,
  },
});
const {
  addressIsNew,
  constructTxParams,
  constructUpdatedTx,
  addHexPrefixToObjectValues,
} = sendUtils;

describe('send-footer utils', function () {
  describe('addHexPrefixToObjectValues()', function () {
    it('should return a new object with the same properties with a 0x prefix', function () {
      assert.deepEqual(
        addHexPrefixToObjectValues({
          prop1: '0x123',
          prop2: '456',
          prop3: 'x',
        }),
        {
          prop1: '0x123',
          prop2: '0x456',
          prop3: '0xx',
        },
      );
    });
  });

  describe('addressIsNew()', function () {
    it('should return false if the address exists in toAccounts', function () {
      assert.equal(
        addressIsNew(
          [{ address: '0xabc' }, { address: '0xdef' }, { address: '0xghi' }],
          '0xdef',
        ),
        false,
      );
    });

    it('should return true if the address does not exists in toAccounts', function () {
      assert.equal(
        addressIsNew(
          [{ address: '0xabc' }, { address: '0xdef' }, { address: '0xghi' }],
          '0xxyz',
        ),
        true,
      );
    });
  });

  describe('constructTxParams()', function () {
    it('should return a new txParams object with data if there data is given', function () {
      assert.deepEqual(
        constructTxParams({
          data: 'someData',
          sendToken: undefined,
          to: 'mockTo',
          amount: 'mockAmount',
          from: 'mockFrom',
          gas: 'mockGas',
          gasPrice: 'mockGasPrice',
        }),
        {
          data: '0xsomeData',
          to: '0xmockTo',
          value: '0xmockAmount',
          from: '0xmockFrom',
          gas: '0xmockGas',
          gasPrice: '0xmockGasPrice',
        },
      );
    });

    it('should return a new txParams object with value and to properties if there is no sendToken', function () {
      assert.deepEqual(
        constructTxParams({
          sendToken: undefined,
          to: 'mockTo',
          amount: 'mockAmount',
          from: 'mockFrom',
          gas: 'mockGas',
          gasPrice: 'mockGasPrice',
        }),
        {
          data: undefined,
          to: '0xmockTo',
          value: '0xmockAmount',
          from: '0xmockFrom',
          gas: '0xmockGas',
          gasPrice: '0xmockGasPrice',
        },
      );
    });

    it('should return a new txParams object without a to property and a 0 value if there is a sendToken', function () {
      assert.deepEqual(
        constructTxParams({
          sendToken: { address: '0x0' },
          to: 'mockTo',
          amount: 'mockAmount',
          from: 'mockFrom',
          gas: 'mockGas',
          gasPrice: 'mockGasPrice',
        }),
        {
          data: undefined,
          value: '0x0',
          from: '0xmockFrom',
          gas: '0xmockGas',
          gasPrice: '0xmockGasPrice',
        },
      );
    });
  });

  describe('custom gas prices and EIP-1559 fees', function () {
    const feeMarketTx = {
      id: 1,
      txParams: {
        from: '0xfrom',
        to: '0xto',
        value: '0x1',
        gas: '0x5208',
        type: '0x2',
        maxFeePerGas: '0x77359400',
        maxPriorityFeePerGas: '0x3b9aca00',
      },
    };
    const edit = (gasPriceIsCustom) =>
      constructUpdatedTx({
        amount: '0x1',
        editingTransactionId: 1,
        from: '0xfrom',
        gas: '0x5208',
        gasPrice: '0x2540be400',
        gasPriceIsCustom,
        to: '0xto',
        unapprovedTxs: {
          1: { ...feeMarketTx, txParams: { ...feeMarketTx.txParams } },
        },
      }).txParams;

    it('sends a chosen gas price as a legacy transaction', function () {
      assert.equal(
        constructTxParams({
          from: 'from',
          to: 'to',
          amount: '0x1',
          gas: '0x5208',
          gasPrice: '0x2540be400',
          gasPriceIsCustom: true,
        }).type,
        '0x0',
      );
    });

    it('lets the wallet choose the fee type for an estimated gas price', function () {
      assert.equal(
        constructTxParams({
          from: 'from',
          to: 'to',
          amount: '0x1',
          gas: '0x5208',
          gasPrice: '0x2540be400',
        }).type,
        undefined,
      );
    });

    it("replaces an edited transaction's EIP-1559 fees with a chosen gas price", function () {
      const txParams = edit(true);
      assert.equal(txParams.type, '0x0');
      assert.equal(txParams.gasPrice, '0x2540be400');
      assert.equal(txParams.maxFeePerGas, undefined);
      assert.equal(txParams.maxPriorityFeePerGas, undefined);
    });

    it("keeps an edited transaction's EIP-1559 fees when the gas price is an estimate", function () {
      const txParams = edit(false);
      assert.equal(txParams.type, '0x2');
      assert.equal(txParams.maxFeePerGas, '0x77359400');
      assert.equal(txParams.gasPrice, undefined);
    });
  });

  describe('constructUpdatedTx()', function () {
    it('should return a new object with an updated txParams', function () {
      const result = constructUpdatedTx({
        amount: 'mockAmount',
        editingTransactionId: '0x456',
        from: 'mockFrom',
        gas: 'mockGas',
        gasPrice: 'mockGasPrice',
        sendToken: false,
        to: 'mockTo',
        unapprovedTxs: {
          '0x123': {},
          '0x456': {
            unapprovedTxParam: 'someOtherParam',
            txParams: {
              data: 'someData',
            },
          },
        },
      });
      assert.deepEqual(result, {
        unapprovedTxParam: 'someOtherParam',
        txParams: {
          from: '0xmockFrom',
          gas: '0xmockGas',
          gasPrice: '0xmockGasPrice',
          value: '0xmockAmount',
          to: '0xmockTo',
          data: '0xsomeData',
        },
      });
    });

    it('should not have data property if there is non in the original tx', function () {
      const result = constructUpdatedTx({
        amount: 'mockAmount',
        editingTransactionId: '0x456',
        from: 'mockFrom',
        gas: 'mockGas',
        gasPrice: 'mockGasPrice',
        sendToken: false,
        to: 'mockTo',
        unapprovedTxs: {
          '0x123': {},
          '0x456': {
            unapprovedTxParam: 'someOtherParam',
            txParams: {
              from: 'oldFrom',
              gas: 'oldGas',
              gasPrice: 'oldGasPrice',
            },
          },
        },
      });

      assert.deepEqual(result, {
        unapprovedTxParam: 'someOtherParam',
        txParams: {
          from: '0xmockFrom',
          gas: '0xmockGas',
          gasPrice: '0xmockGasPrice',
          value: '0xmockAmount',
          to: '0xmockTo',
        },
      });
    });

    it('drops the token transfer when switching to ETH', function () {
      const update = (extra) =>
        constructUpdatedTx({
          amount: '1',
          data: null,
          editingTransactionId: '1',
          from: 'from',
          gas: '5208',
          gasPrice: '1',
          sendToken: null,
          to: 'to',
          unapprovedTxs: {
            1: {
              txParams: {
                to: '0xtoken',
                value: '0x0',
                data: `${TOKEN_TRANSFER_FUNCTION_SIGNATURE}1234`,
              },
            },
          },
          ...extra,
        }).txParams;
      for (const gasPriceIsCustom of [false, true]) {
        const txParams = update({ gasPriceIsCustom });
        assert.equal(Object.hasOwn(txParams, 'data'), false);
        assert.equal(txParams.to, '0xto');
        assert.equal(txParams.value, '0x1');
      }
      assert.equal(update({ data: 'abcd' }).data, '0xabcd');
    });

    it('should have token property values if sendToken is truthy', function () {
      const result = constructUpdatedTx({
        amount: 'mockAmount',
        editingTransactionId: '0x456',
        from: 'mockFrom',
        gas: 'mockGas',
        gasPrice: 'mockGasPrice',
        sendToken: {
          address: 'mockTokenAddress',
        },
        to: 'mockTo',
        unapprovedTxs: {
          '0x123': {},
          '0x456': {
            unapprovedTxParam: 'someOtherParam',
            txParams: {},
          },
        },
      });

      assert.deepEqual(result, {
        unapprovedTxParam: 'someOtherParam',
        txParams: {
          from: '0xmockFrom',
          gas: '0xmockGas',
          gasPrice: '0xmockGasPrice',
          value: '0x0',
          to: '0xmockTokenAddress',
          data: `${TOKEN_TRANSFER_FUNCTION_SIGNATURE}1234`,
        },
      });
    });
  });
});
