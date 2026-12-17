import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';

import {
  BUILT_IN_NETWORKS,
  BUILT_IN_NETWORK_TYPES,
  HEGOTA_DEVNET_0,
} from '../../../../../../app/scripts/controllers/network/enums';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import NetworkDropdown from '../network-dropdown';

// The DOM reports a style as it parsed it, e.g. a hex color as rgb().
function normalizeStyle(property, value) {
  const element = document.createElement('div');
  element.style[property] = value;
  assert.ok(element.style[property], `unparsed ${property}: ${value}`);
  return element.style[property];
}

describe('Network Dropdown', function () {
  const createMockStore = configureMockStore([thunk]);

  describe('NetworkDropdown in appState is true', function () {
    const mockState = {
      ecfWallet: {
        network: '1',
        provider: {
          type: 'test',
        },
        frequentRpcListDetail: [{ rpcUrl: 'http://localhost:7545' }],
      },
      appState: {
        networkDropdownOpen: true,
      },
    };
    const store = createMockStore(mockState);

    let container;

    const render = () =>
      renderWithProvider(<NetworkDropdown />, store, {
        t: (str) => str,
        pathname: '/',
      });

    beforeEach(function () {
      ({ container } = render());
    });

    const builtInCount = BUILT_IN_NETWORK_TYPES.length;
    const items = () => [
      ...container.querySelectorAll('li.dropdown-menu-item'),
    ];
    const names = () =>
      [...container.querySelectorAll('.network-name-item')].map(
        (item) => item.textContent,
      );
    // The colored circle NetworkDropdownIcon draws for an item.
    const iconCircle = (item) =>
      item.querySelector(
        '.menu-icon-circle > div, .menu-icon-circle--active > div',
      );

    it('renders every built-in network, the saved RPC and the custom RPC option', function () {
      assert.equal(items().length, builtInCount + 2);
    });

    it('lists the built-in networks in order, mainnets before testnets, with their colors', function () {
      const mainnets = BUILT_IN_NETWORK_TYPES.filter(
        (type) => !BUILT_IN_NETWORKS[type].testnet,
      );
      const testnets = BUILT_IN_NETWORK_TYPES.filter(
        (type) => BUILT_IN_NETWORKS[type].testnet,
      );
      const ordered = [...mainnets, ...testnets];
      assert.deepEqual(
        names().slice(0, builtInCount),
        ordered.map((type) => BUILT_IN_NETWORKS[type].name),
      );
      assert.equal(names()[0], 'Ethereum Mainnet');
      ordered.forEach((type, index) => {
        assert.equal(
          iconCircle(items()[index]).style.background,
          normalizeStyle('background', BUILT_IN_NETWORKS[type].color),
        );
      });
    });

    it('lists the Hegota devnet among the test networks without any setting', function () {
      const hegota = names().indexOf(BUILT_IN_NETWORKS[HEGOTA_DEVNET_0].name);
      assert.ok(hegota > names().indexOf('Sepolia'));
      assert.ok(
        container.querySelector(
          `[data-testid="network-dropdown-${HEGOTA_DEVNET_0}"]`,
        ),
      );
    });

    it('offers Localhost 8545 only in test builds', function () {
      assert.equal(names().includes('localhost'), false);

      const inTest = process.env.IN_TEST;
      process.env.IN_TEST = 'true';
      try {
        ({ container } = render());
        assert.equal(names().includes('localhost'), true);
      } finally {
        if (inTest === undefined) {
          delete process.env.IN_TEST;
        } else {
          process.env.IN_TEST = inTest;
        }
      }
    });

    it('checks dropdown for frequestRPCList from  state ', function () {
      assert.equal(items()[builtInCount].textContent, '✓http://localhost:7545');
    });

    it('shows the custom RPC option last', function () {
      const customRpc = items()[builtInCount + 1];
      assert.equal(
        customRpc.querySelector('.network-name-item').textContent,
        'customRPC',
      );
      assert.equal(
        iconCircle(customRpc).style.border,
        normalizeStyle('border', '1px solid var(--color-border-muted)'),
      );
    });
  });
});
