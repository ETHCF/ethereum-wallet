import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import SelectAction from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import {
  INITIALIZE_CREATE_PASSWORD_ROUTE,
  INITIALIZE_IMPORT_WITH_SEED_PHRASE_ROUTE,
  INITIALIZE_NETWORK_ROUTE,
} from '../../../../helpers/constants/routes';

describe('Selection Action', function () {
  let getByText;

  const props = {
    isInitialized: false,
    setFirstTimeFlowType: sinon.spy(),
    navigate: sinon.spy(),
  };

  beforeEach(function () {
    ({ getByText } = renderWithProvider(
      <SelectAction.WrappedComponent {...props} />,
      undefined,
      { t: (str) => str, pathname: '/' },
    ));
  });

  afterEach(function () {
    props.setFirstTimeFlowType.resetHistory();
    props.navigate.resetHistory();
  });

  it('clicks import wallet to route to import FTF', function () {
    fireEvent.click(getByText('importWallet'));

    assert(props.setFirstTimeFlowType.calledOnce);
    assert.equal(props.setFirstTimeFlowType.getCall(0).args[0], 'import');
    assert(
      props.navigate.calledOnceWithExactly(
        INITIALIZE_IMPORT_WITH_SEED_PHRASE_ROUTE,
      ),
    );
  });

  it('clicks create wallet to route to create FTF ', function () {
    fireEvent.click(getByText('createAWallet'));

    assert(props.setFirstTimeFlowType.calledOnce);
    assert.equal(props.setFirstTimeFlowType.getCall(0).args[0], 'create');
    assert(
      props.navigate.calledOnceWithExactly(INITIALIZE_CREATE_PASSWORD_ROUTE),
    );
  });

  it('goes back to the choice of networks if none was made', function () {
    renderWithProvider(
      <SelectAction.WrappedComponent {...props} networksChosen={false} />,
      undefined,
      { t: (str) => str, pathname: '/' },
    );
    assert(props.navigate.calledOnceWithExactly(INITIALIZE_NETWORK_ROUTE));
  });
});
