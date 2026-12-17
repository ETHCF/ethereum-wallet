import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import EndOfFlowScreen from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import { DEFAULT_ROUTE } from '../../../../helpers/constants/routes';

describe('End of Flow Screen', function () {
  const props = {
    navigate: sinon.spy(),
  };

  it('should navigate to the default route on click', async function () {
    const { container } = renderWithProvider(
      <EndOfFlowScreen.WrappedComponent {...props} />,
      undefined,
      { t: (str) => str, pathname: '/' },
    );
    fireEvent.click(
      container.querySelector('.btn-primary.first-time-flow__button'),
    );

    await waitFor(() =>
      assert(props.navigate.calledOnceWithExactly(DEFAULT_ROUTE)),
    );
  });
});
