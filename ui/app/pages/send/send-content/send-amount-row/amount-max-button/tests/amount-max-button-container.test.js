import assert from 'assert';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

let mapDispatchToProps;

const actionSpies = {
  updateSendAmount: sinon.spy(),
};
const duckActionSpies = {
  updateSendErrors: sinon.spy(),
};

proxyquire('../amount-max-button.container.js', {
  'react-redux': {
    connect: (_, md) => {
      mapDispatchToProps = md;
      return () => ({});
    },
  },
  './amount-max-button.utils.js': {
    calcMaxAmount: () => 'c',
  },
  '../../../../../store/actions': actionSpies,
  '../../../../../ducks/send/send.duck': duckActionSpies,
});

describe('amount-max-button container', function () {
  describe('mapDispatchToProps()', function () {
    let dispatchSpy;
    let mapDispatchToPropsObject;

    beforeEach(function () {
      dispatchSpy = sinon.spy();
      duckActionSpies.updateSendErrors.resetHistory();
      actionSpies.updateSendAmount.resetHistory();
      mapDispatchToPropsObject = mapDispatchToProps(dispatchSpy);
    });

    describe('clearMaxAmount()', function () {
      const clear = (balance) => {
        duckActionSpies.updateSendErrors.resetHistory();
        actionSpies.updateSendAmount.resetHistory();
        mapDispatchToPropsObject.clearMaxAmount({ balance, gasTotal: '0x3' });
        assert.deepEqual(actionSpies.updateSendAmount.args, [['0']]);
        return duckActionSpies.updateSendErrors.firstCall.args[0].amount;
      };

      it('checks the cleared amount, so an earlier error does not stay', function () {
        assert.equal(clear('0xf'), null);
        assert.equal(clear('0x1'), 'insufficientFunds');
      });
    });

    describe('setAmountToMax()', function () {
      it('should dispatch an action', function () {
        mapDispatchToPropsObject.setAmountToMax({
          balance: '0xf',
          gasTotal: '0x3',
        });
        assert(dispatchSpy.calledTwice);
        assert(duckActionSpies.updateSendErrors.calledOnce);
        assert.deepEqual(duckActionSpies.updateSendErrors.getCall(0).args[0], {
          amount: null,
        });
        assert(actionSpies.updateSendAmount.calledOnce);
        assert.equal(actionSpies.updateSendAmount.getCall(0).args[0], 'c');
      });
    });
  });
});
