import assert from 'assert';
import React from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';

import FirstTimeFlowSwitch from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import {
  DEFAULT_ROUTE,
  LOCK_ROUTE,
  INITIALIZE_ROUTE,
  INITIALIZE_WELCOME_ROUTE,
  INITIALIZE_UNLOCK_ROUTE,
} from '../../../../helpers/constants/routes';

const CurrentPath = () => (
  <div data-testid="current-path">{useLocation().pathname}</div>
);

describe('FirstTimeFlowSwitch', function () {
  const renderSwitch = (props = {}) =>
    renderWithProvider(
      <Routes>
        <Route
          path={INITIALIZE_ROUTE}
          element={<FirstTimeFlowSwitch.WrappedComponent {...props} />}
        />
        <Route path="*" element={<CurrentPath />} />
      </Routes>,
      undefined,
      { pathname: INITIALIZE_ROUTE },
    ).getByTestId('current-path').textContent;

  it('redirects to /welcome route with no props', function () {
    assert.equal(renderSwitch(), INITIALIZE_WELCOME_ROUTE);
  });

  it('redirects to / route when completedOnboarding is true', function () {
    const props = {
      completedOnboarding: true,
    };

    assert.equal(renderSwitch(props), DEFAULT_ROUTE);
  });

  it('redirects to /lock route when isUnlocked is true ', function () {
    const props = {
      completedOnboarding: false,
      isUnlocked: true,
    };

    assert.equal(renderSwitch(props), LOCK_ROUTE);
  });

  it('redirects to /unlock route when isInitialized is true', function () {
    const props = {
      completedOnboarding: false,
      isUnlocked: false,
      isInitialized: true,
    };

    assert.equal(renderSwitch(props), INITIALIZE_UNLOCK_ROUTE);
  });
});
