import { act, fireEvent, render, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import {
  INITIALIZE_ROUTE,
  INITIALIZE_SEED_PHRASE_ROUTE,
  INITIALIZE_UNLOCK_ROUTE,
} from '../../../helpers/constants/routes';
import withRouter from '../../../helpers/higher-order-components/with-router';
import * as actions from '../../../store/actions';
import FirstTimeFlow from '../first-time-flow.component';

const SEED_PHRASE = 'dummy recovery phrase';

// Navigates for real, as the container does, and reports each navigation.
const RoutedFirstTimeFlow = withRouter(function RoutedFirstTimeFlow({
  navigate,
  onNavigate,
  navigateRef,
  ...props
}) {
  navigateRef.current = navigate;
  return (
    <FirstTimeFlow
      {...props}
      navigate={(...args) => {
        onNavigate(...args);
        navigate(...args);
      }}
    />
  );
});

describe('FirstTimeFlow', function () {
  const store = configureMockStore([thunk])({
    ecfWallet: { isInitialized: true, isUnlocked: false },
  });

  const wrapper = ({ children }) => (
    <Provider store={store}>
      <MemoryRouter initialEntries={[INITIALIZE_UNLOCK_ROUTE]}>
        <Routes>
          <Route path={`${INITIALIZE_ROUTE}/*`} element={children} />
        </Routes>
      </MemoryRouter>
    </Provider>
  );

  beforeEach(function () {
    // The unlock page refreshes the wallet state once unlocked.
    actions._setBackgroundConnection({ getState: (cb) => cb(null, {}) });
  });

  const renderFlow = (props) => {
    const navigate = sinon.spy();
    const navigateRef = {};
    const element = (moreProps) => (
      <RoutedFirstTimeFlow
        isInitialized
        nextRoute={INITIALIZE_SEED_PHRASE_ROUTE}
        unlockAccount={sinon.stub().resolves(SEED_PHRASE)}
        requestSeedPhrase={sinon.stub()}
        onNavigate={navigate}
        navigateRef={navigateRef}
        {...props}
        {...moreProps}
      />
    );
    const result = render(element(), { wrapper });
    const rerender = (moreProps) => result.rerender(element(moreProps));
    return { ...result, navigate, navigateRef, rerender };
  };

  const seedPhraseShown = (container) =>
    container.querySelector('.reveal-seed-phrase__secret-words')
      ?.textContent === SEED_PHRASE;

  // Unlocks on the unlock page, which hands the flow the seed phrase, and
  // goes on to show it.
  const renderWithSeedPhrase = async () => {
    const flow = renderFlow({ isUnlocked: false });
    fireEvent.change(flow.container.querySelector('input#password'), {
      target: { value: 'password' },
    });
    fireEvent.submit(flow.container.querySelector('form'));
    await waitFor(() => assert.ok(seedPhraseShown(flow.container)));
    flow.rerender({ isUnlocked: true });
    flow.navigate.resetHistory();
    return flow;
  };

  it('discards the seed phrase and goes to unlock when the wallet locks', async function () {
    const { container, navigate, navigateRef, rerender } =
      await renderWithSeedPhrase();

    rerender({ isUnlocked: false });

    assert(navigate.calledOnceWithExactly(INITIALIZE_UNLOCK_ROUTE));
    assert.ok(container.querySelector('input#password'));

    // Back on the seed phrase page, it is gone: the page asks for the password.
    act(() => navigateRef.current(INITIALIZE_SEED_PHRASE_ROUTE));
    assert.equal(container.textContent.includes(SEED_PHRASE), false);
    assert.ok(
      container.querySelector('[data-testid="seed-phrase-password-submit"]'),
    );
  });

  it('keeps the seed phrase while the wallet stays unlocked', async function () {
    const { container, navigate, rerender } = await renderWithSeedPhrase();

    rerender({ isUnlocked: true, seedPhraseBackedUp: true });

    assert.ok(seedPhraseShown(container));
    assert(navigate.notCalled);
  });

  it('does not navigate when the wallet unlocks', function () {
    const { navigate, rerender } = renderFlow({ isUnlocked: false });
    navigate.resetHistory();

    rerender({ isUnlocked: true });

    assert(navigate.notCalled);
  });
});
