import { act, fireEvent } from '@testing-library/react';
import assert from 'assert';
import React, { useState } from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import EnsInput from '../ens-input.component';

const ALICE = '0xa11ce00000000000000000000000000000000001';
const BOB = '0xb0b0000000000000000000000000000000000002';

function deferred() {
  let settle;
  const promise = new Promise((resolve) => {
    settle = resolve;
  });
  return { promise, resolve: settle };
}

describe('EnsInput', function () {
  let clock;
  let setNetwork;

  beforeEach(function () {
    clock = sinon.useFakeTimers();
  });

  afterEach(function () {
    clock.restore();
  });

  // Holds the network in state, so a test can switch it on the mounted input.
  function Harness(props) {
    const [network, updateNetwork] = useState('1');
    setNetwork = updateNetwork;
    return <EnsInput {...props} network={network} />;
  }

  function render(props) {
    const { container, unmount } = renderWithProvider(
      <Harness
        onChange={() => undefined}
        onReset={() => undefined}
        updateEnsResolution={() => undefined}
        updateEnsResolutionError={() => undefined}
        {...props}
      />,
      undefined,
      { t: (key) => key },
    );
    const type = (value) =>
      fireEvent.change(container.querySelector('[data-testid="ens-input"]'), {
        target: { value },
      });
    type.unmount = unmount;
    return type;
  }

  it('never shows an earlier name’s address for the name now entered', async function () {
    const updateEnsResolution = sinon.spy();
    const lookups = { 'alice.eth': deferred(), 'bob.eth': deferred() };
    const type = render({
      updateEnsResolution,
      resolveEnsName: (name) => lookups[name].promise,
    });
    const settle = async () => {
      await clock.tickAsync(0);
    };

    type('alice.eth');
    await clock.tickAsync(250);
    type('bob.eth');
    // The field changed, so alice's pending result no longer applies.
    assert.equal(updateEnsResolution.lastCall.args[0], '');
    await clock.tickAsync(250);

    // Results arrive out of order: bob's first, then alice's.
    lookups['bob.eth'].resolve({ name: 'bob.eth', address: BOB });
    await settle();
    lookups['alice.eth'].resolve({ name: 'alice.eth', address: ALICE });
    await settle();

    assert.equal(updateEnsResolution.lastCall.args[0], BOB);
    assert(
      updateEnsResolution.args.every(([address]) => address !== ALICE),
      'alice’s address was never shown for bob.eth',
    );
  });

  it('looks up a name once typing pauses, not on every keystroke', async function () {
    const lookup = sinon.stub().resolves({ name: 'bob.eth', address: BOB });
    const type = render({ resolveEnsName: lookup });
    for (const value of ['bob.e', 'bob.et', 'bob.eth']) {
      type(value);
      await clock.tickAsync(50);
    }
    await clock.tickAsync(250);
    assert.deepEqual(lookup.args, [['bob.eth']]);
  });

  it('shows why a name did not resolve', async function () {
    const cases = {
      'vitаlik.eth': ['invalidName', 'ensIllegalName'],
      'alice.cb.id': ['offchainLookupFailed', 'ensOffchainLookupFailed'],
      'nobody.eth': ['notFound', 'ensNotFoundOnCurrentNetwork'],
      'empty.eth': ['noAddress', 'noAddressForName'],
      'broken.eth': ['failed', 'ensLookupFailed'],
    };
    for (const [name, [error, message]] of Object.entries(cases)) {
      const updateEnsResolution = sinon.spy();
      const updateEnsResolutionError = sinon.spy();
      const type = render({
        updateEnsResolution,
        updateEnsResolutionError,
        resolveEnsName: sinon.stub().resolves({ error }),
      });
      type(name);
      await clock.tickAsync(250);
      assert.equal(updateEnsResolutionError.lastCall.args[0], message, name);
      assert.ok(
        updateEnsResolution.args.every(([address]) => address === ''),
        name,
      );
      type.unmount();
    }
  });

  it('passes on the normalized name that was resolved', async function () {
    const updateEnsResolution = sinon.spy();
    const resolveEnsName = sinon
      .stub()
      .resolves({ name: 'paypai.eth', address: BOB });
    const type = render({ updateEnsResolution, resolveEnsName });
    type('paypaI.eth');
    await clock.tickAsync(250);
    await clock.tickAsync(0);
    assert.deepEqual(updateEnsResolution.lastCall.args, [BOB, 'paypai.eth']);
  });

  it('ignores an answer from before a network switch', async function () {
    const updateEnsResolution = sinon.spy();
    const first = deferred();
    const resolveEnsName = sinon.stub();
    resolveEnsName.onCall(0).returns(first.promise);
    resolveEnsName.onCall(1).resolves({ name: 'bob.eth', address: BOB });
    const type = render({ updateEnsResolution, resolveEnsName });
    type('bob.eth');
    await clock.tickAsync(250);
    act(() => setNetwork('11155111'));
    await clock.tickAsync(250);
    first.resolve({ name: 'bob.eth', address: ALICE });
    await clock.tickAsync(0);
    assert.equal(resolveEnsName.callCount, 2);
    assert.equal(updateEnsResolution.lastCall.args[0], BOB);
    assert.ok(updateEnsResolution.args.every(([address]) => address !== ALICE));
  });
});
