import { act, fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import NetworkSetup from '../network-setup.component';

const NODE = {
  ok: true,
  chainId: '0x539',
  networkId: '5777',
  blockNumber: '0x10',
  clientVersion: 'anvil/v1.7.1',
};
const URL_LOCAL = 'http://192.168.1.10:8545';

describe('NetworkSetup', function () {
  const renderPage = (probeRpc = sinon.stub().resolves(NODE)) => {
    const props = {
      chooseBuiltInNetworks: sinon.stub().resolves(),
      chooseFortressNetwork: sinon.stub().resolves(),
      navigate: sinon.spy(),
      probeRpc,
    };
    const view = renderWithProvider(<NetworkSetup {...props} />, undefined, {
      t: (key, args) => (args ? `${key}(${args})` : key),
    });
    const field = (id) => view.container.querySelector(`input#${id}`);
    return {
      ...view,
      props,
      field,
      type: (id, value) => fireEvent.change(field(id), { target: { value } }),
      continueButton: () => view.getByTestId('network-setup-continue'),
    };
  };

  const openFortress = (page) =>
    fireEvent.click(page.getByTestId('network-setup-fortress'));

  const connect = async (page, url = URL_LOCAL) => {
    openFortress(page);
    page.type('network-setup-rpc-url', url);
    fireEvent.click(page.getByText('connect'));
    await page.findByTestId('network-setup-node');
  };

  it('recommends and preselects the built-in networks', async function () {
    const page = renderPage();
    assert.ok(page.getByText('builtInNetworksRecommended'));
    assert.equal(page.getByTestId('network-setup-built-in').checked, true);
    fireEvent.click(page.continueButton());
    await waitFor(() =>
      assert.ok(
        page.props.navigate.calledOnceWithExactly('/initialize/select-action'),
      ),
    );
    assert.equal(page.props.chooseBuiltInNetworks.callCount, 1);
    assert.equal(page.props.probeRpc.called, false);
  });

  it('tests the node, shows what it serves and starts fortress mode on it', async function () {
    const page = renderPage();
    openFortress(page);
    assert.equal(page.continueButton().disabled, true);
    await connect(page);
    const { textContent } = page.getByTestId('network-setup-node');
    for (const text of ['1337 (0x539)', '5777', '16', 'anvil/v1.7.1']) {
      assert.ok(textContent.includes(text), text);
    }
    page.type('network-setup-name', 'My node');
    fireEvent.click(page.continueButton());
    await waitFor(() => assert.equal(page.props.navigate.callCount, 1));
    assert.deepEqual(page.props.chooseFortressNetwork.firstCall.args, [
      {
        rpcUrl: URL_LOCAL,
        chainId: '0x539',
        ticker: 'ETH',
        nickname: 'My node',
        postQuantum: null,
      },
    ]);
  });

  it('names a chain it knows', async function () {
    const page = renderPage(
      sinon.stub().resolves({ ...NODE, chainId: '0x89' }),
    );
    await connect(page);
    assert.equal(page.field('network-setup-name').value, 'Polygon');
    assert.equal(page.field('network-setup-ticker').value, 'POL');
    // Polygon has no such accounts, and a migration could be replayed there.
    assert.equal(page.getByTestId('post-quantum-network').disabled, true);
  });

  it('explains why it could not connect', async function () {
    const page = renderPage(
      sinon.stub().resolves({ ok: false, code: 'httpStatus', detail: '403' }),
    );
    openFortress(page);
    page.type('network-setup-rpc-url', URL_LOCAL);
    fireEvent.click(page.getByText('connect'));
    const error = await page.findByTestId('network-setup-error');
    assert.equal(error.textContent, 'rpcProbeHttpStatus(403)');
    assert.equal(page.continueButton().disabled, true);
  });

  it('ignores the answer for a URL that was edited since', async function () {
    let answer;
    const page = renderPage(
      sinon.stub().returns(
        new Promise((resolve) => {
          answer = resolve;
        }),
      ),
    );
    openFortress(page);
    page.type('network-setup-rpc-url', URL_LOCAL);
    fireEvent.click(page.getByText('connect'));
    page.type('network-setup-rpc-url', 'http://192.168.1.11:8545');
    await act(async () => answer(NODE));
    assert.equal(page.queryByTestId('network-setup-node'), null);
    assert.equal(page.continueButton().disabled, true);
  });

  it('needs a new test after the URL changes', async function () {
    const page = renderPage();
    await connect(page);
    page.type('network-setup-rpc-url', 'http://192.168.1.11:8545');
    assert.equal(page.queryByTestId('network-setup-node'), null);
    assert.equal(page.continueButton().disabled, true);
  });

  it('warns about plain http only beyond the local network', function () {
    const page = renderPage();
    openFortress(page);
    const warned = (url) => {
      page.type('network-setup-rpc-url', url);
      return page.queryByTestId('network-setup-http-warning') !== null;
    };
    for (const url of [
      URL_LOCAL,
      'http://10.0.0.2:8545',
      'http://localhost:8545',
      'http://127.0.0.1:8545',
      'http://node.local:8545',
      'https://rpc.example.com',
      '',
    ]) {
      assert.equal(warned(url), false, url);
    }
    assert.equal(warned('http://rpc.example.com'), true);
    assert.equal(warned('http://8.8.8.8:8545'), true);
  });

  it('saves quantum settings, prefilled and editable, if the box is ticked', async function () {
    const page = renderPage();
    await connect(page);
    assert.equal(page.field('post-quantum-verifier'), null);
    fireEvent.click(page.getByTestId('post-quantum-network'));
    assert.equal(
      page.field('post-quantum-verifier').value,
      '0x00000000000000000000000000000000000081a3',
    );
    assert.equal(page.field('post-quantum-proofGas').value, '21300');
    assert.match(
      page.field('post-quantum-template').placeholder,
      /^0x[0-9a-f]{40}$/u,
    );

    page.type('post-quantum-proofGas', 'lots');
    assert.equal(page.continueButton().disabled, true);
    page.type('post-quantum-proofGas', '30000');
    fireEvent.click(page.continueButton());
    await waitFor(() => assert.equal(page.props.navigate.callCount, 1));
    const [{ postQuantum }] = page.props.chooseFortressNetwork.firstCall.args;
    assert.equal(postQuantum.proofGas, '30000');
  });

  it('stays on the page if the choice cannot be saved', async function () {
    const page = renderPage();
    page.props.chooseBuiltInNetworks.rejects(new Error('already set up'));
    fireEvent.click(page.continueButton());
    const error = await page.findByTestId('network-setup-error');
    assert.equal(error.textContent, 'already set up');
    assert.equal(page.props.navigate.called, false);
  });
});
