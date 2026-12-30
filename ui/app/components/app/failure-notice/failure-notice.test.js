import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import { combineReducers, createStore } from 'redux';

import { renderWithProvider } from '../../../../../test/lib/render-helpers';
import appState from '../../../ducks/app/app';
import { showFailureNotice } from '../../../store/actions';
import FailureNotice from './failure-notice.component';

describe('FailureNotice', function () {
  const render = (action = { type: 'none' }) => {
    const store = createStore(combineReducers({ appState }));
    store.dispatch(action);
    return renderWithProvider(<FailureNotice />, store, { t: (key) => key });
  };

  it('shows nothing until an action fails', function () {
    assert.equal(render().queryByRole('alert'), null);
  });

  it('shows why an action failed, until dismissed', function () {
    const { getByRole, getByText, queryByRole } = render(
      showFailureNotice('no funds'),
    );
    assert.ok(getByRole('alert').textContent.includes('no funds'));
    fireEvent.click(getByText('dismiss'));
    assert.equal(queryByRole('alert'), null);
  });
});
