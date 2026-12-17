import { render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import withModalProps from '../with-modal-props';

const mockState = {
  appState: {
    modal: {
      modalState: {
        props: {
          prop1: 'prop1',
          prop2: 2,
          prop3: true,
        },
      },
    },
  },
};

describe('withModalProps', function () {
  it('should return a component wrapped with modal state props', function () {
    const receivedProps = sinon.spy();
    const TestComponent = (props) => {
      receivedProps(props);
      return <div className="test">Testing</div>;
    };
    const WrappedComponent = withModalProps(TestComponent);
    const store = configureMockStore()(mockState);
    const { container } = render(<WrappedComponent store={store} />);

    const tests = container.querySelectorAll('.test');
    assert.equal(tests.length, 1);
    assert.equal(tests[0].textContent, 'Testing');
    assert.ok(receivedProps.called);
    const testComponentProps = receivedProps.lastCall.args[0];
    assert.equal(testComponentProps.prop1, 'prop1');
    assert.equal(testComponentProps.prop2, 2);
    assert.equal(testComponentProps.prop3, true);
    assert.equal(typeof testComponentProps.hideModal, 'function');
  });
});
