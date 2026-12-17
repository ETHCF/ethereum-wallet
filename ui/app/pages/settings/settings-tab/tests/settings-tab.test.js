import { fireEvent, within } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import SettingsTab from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';

describe('Settings Tab', function () {
  let props;

  const renderTab = () =>
    renderWithProvider(<SettingsTab.WrappedComponent {...props} />, undefined, {
      t: (str) => str,
    });

  beforeEach(function () {
    props = {
      displayWarning: sinon.spy(),
      updateCurrentLocale: sinon.spy(),
      warning: '',
      currentLocale: 'en',
      setAutoLockTimeLimit: sinon.spy(),
    };
  });

  it('selects locale', function () {
    const { container } = renderTab();
    const selectLocale = container.querySelectorAll('.simple-dropdown')[0];

    fireEvent.click(selectLocale);
    fireEvent.click(within(selectLocale).getByText('日本語'));
    assert(props.updateCurrentLocale.calledOnceWithExactly('ja'));
  });

  it('updates autoLockTimeLimit', function () {
    const { container, getByText } = renderTab();
    const input = container.querySelector('input#autoTimeout');

    fireEvent.change(input, { target: { value: '1440' } });
    assert.equal(input.value, '1440');

    fireEvent.click(getByText('save'));
    assert(props.setAutoLockTimeLimit.calledOnceWithExactly(1440));
  });
});
