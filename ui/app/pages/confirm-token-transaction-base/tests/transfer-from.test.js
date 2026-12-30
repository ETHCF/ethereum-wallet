import { renderHook, render } from '@testing-library/react';
import assert from 'assert';
import proxyquire from 'proxyquire';
import React from 'react';
import * as reactRedux from 'react-redux';
import sinon from 'sinon';

import { getTokens } from '../../../ducks/ecf-wallet/ecf-wallet';
import { getTokenData } from '../../../helpers/utils/transactions.util';
import * as i18nhooks from '../../../hooks/useI18nContext';
import { useTransactionDisplayData } from '../../../hooks/useTransactionDisplayData';
import { getNativeCurrency } from '../../../selectors';

describe('a transferFrom call', function () {
  const signer = `0x${'1'.repeat(40)}`;
  const other = `0x${'2'.repeat(40)}`;
  const recipient = `0x${'3'.repeat(40)}`;
  const contract = `0x${'4'.repeat(40)}`;
  const word = (hex) => hex.replace('0x', '').padStart(64, '0');
  const callFrom = (from) =>
    `0x23b872dd${word(from)}${word(recipient)}${word('0x64')}`;
  const erc20 = { address: contract, symbol: 'DEMO', decimals: 1 };
  const nft = { address: contract, symbol: 'NFT', decimals: 0 };

  describe('confirmation', function () {
    const show = (from, details) => {
      let shown;
      const { ConfirmTokenTransactionWithDetails } = proxyquire(
        '../confirm-token-transaction-base.container.js',
        {
          '../../hooks/useTokenDetails': {
            useTokenDetails: () => ({
              known: true,
              loading: false,
              ...details,
            }),
          },
          './confirm-token-transaction-base.component': proxyquire(
            '../confirm-token-transaction-base.component.js',
            {
              '../confirm-transaction-base': {
                __esModule: true,
                '@noCallThru': true,
                default: (props) => {
                  shown = props;
                  return null;
                },
              },
            },
          ),
        },
      );
      render(
        <ConfirmTokenTransactionWithDetails
          toAddress={recipient}
          tokenAddress={contract}
          tokenValue="100"
          signer={signer}
          transferFromParams={getTokenData(callFrom(from)).params}
        />,
      );
      return shown;
    };

    it('shows the amount and recipient of the signer’s own tokens', function () {
      const { title, toAddress } = show(signer, erc20);
      assert.equal(title, '10 DEMO');
      assert.equal(toAddress, recipient);
    });

    it('shows an NFT, or another account’s tokens, as a contract call', function () {
      for (const shown of [show(signer, nft), show(other, erc20)]) {
        assert.equal(shown.title, undefined);
        assert.equal(shown.toAddress, undefined);
        assert.equal(shown.primaryTotalTextOverride, undefined);
      }
    });
  });

  describe('activity', function () {
    afterEach(function () {
      sinon.restore();
    });

    const display = (from, token) => {
      sinon.stub(reactRedux, 'useSelector').callsFake((selector) => {
        if (selector === getTokens) {
          return [token];
        }
        return selector === getNativeCurrency ? 'ETH' : null;
      });
      sinon
        .stub(i18nhooks, 'useI18nContext')
        .returns((key, values = []) => [key, ...values].join(' '));
      const transaction = {
        id: 1,
        time: 1,
        origin: 'https://site.test',
        status: 'confirmed',
        transactionCategory: 'transferfrom',
        txParams: {
          from: signer,
          to: contract,
          value: '0x0',
          data: callFrom(from),
        },
      };
      const { result } = renderHook(() =>
        useTransactionDisplayData({
          initialTransaction: transaction,
          primaryTransaction: transaction,
        }),
      );
      sinon.restore();
      return result.current;
    };

    it('is a send for the signer’s own tokens', function () {
      const { title, category, primaryCurrency, recipientAddress } = display(
        signer,
        erc20,
      );
      assert.equal(title, 'sendSpecifiedTokens DEMO');
      assert.equal(category, 'send');
      assert.equal(primaryCurrency, '-10 DEMO');
      assert.equal(recipientAddress, recipient);
    });

    it('is a labelled interaction for an NFT or another account’s tokens', function () {
      for (const shown of [display(signer, nft), display(other, erc20)]) {
        assert.equal(shown.title, 'transferFrom');
        assert.equal(shown.category, 'interaction');
        assert.equal(shown.subtitle, 'site.test');
        assert.equal(shown.primaryCurrency, '-0 ETH');
      }
    });
  });
});
