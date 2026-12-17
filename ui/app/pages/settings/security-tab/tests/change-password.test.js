import { act, fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { INCORRECT_PASSWORD_MESSAGE } from '../../../../../../app/scripts/lib/enums';
import { I18nContext } from '../../../../contexts/i18n';
import ChangePassword from '../change-password';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((_resolve, _reject) => {
    resolve = _resolve;
    reject = _reject;
  });
  return { promise, resolve, reject };
}

describe('Change password', function () {
  let changePassword;
  let container;

  const field = (id) => container.querySelector(`input#change-password-${id}`);
  const type = (id, value) =>
    fireEvent.change(field(id), { target: { value } });
  const submitButton = () => container.querySelector('button[type="submit"]');
  const errors = () =>
    [...container.querySelectorAll('.text-field__helper-text')].map(
      (node) => node.textContent,
    );
  const submit = () => fireEvent.submit(container.querySelector('form'));
  const status = () => container.querySelector('[role="status"]');
  const fill = (current, next, confirm = next) => {
    type('current', current);
    type('new', next);
    type('confirm', confirm);
  };

  beforeEach(function () {
    changePassword = sinon.stub();
    ({ container } = render(
      <I18nContext.Provider value={(key) => key}>
        <ChangePassword changePassword={changePassword} />
      </I18nContext.Provider>,
    ));
  });

  it('is disabled until the form is filled in', function () {
    assert.equal(submitButton().disabled, true);
    fill('old-password', 'new-password');
    assert.equal(submitButton().disabled, false);
    assert.deepEqual(errors(), []);
  });

  it('flags a short new password, a mismatch, and reuse of the current password', function () {
    fill('old-password', 'short', 'shorter');
    assert.deepEqual(errors(), ['passwordNotLongEnough', 'passwordsDontMatch']);
    assert.equal(submitButton().disabled, true);

    fill('old-password', 'old-password');
    assert.deepEqual(errors(), ['newPasswordSameAsCurrent']);
    assert.equal(submitButton().disabled, true);

    submit();
    assert.equal(changePassword.called, false);
  });

  it('changes the password, disabling the form while pending, then clears it', async function () {
    const pending = deferred();
    changePassword.returns(pending.promise);
    fill('old-password', 'new-password');
    submit();
    assert(
      changePassword.calledOnceWithExactly('old-password', 'new-password'),
    );
    assert.equal(submitButton().disabled, true);
    assert.equal(field('current').disabled, true);

    submit();
    assert(changePassword.calledOnce, 'a second submit is ignored');

    await act(async () => pending.resolve());
    assert.equal(field('current').value, '');
    assert.equal(field('new').value, '');
    assert.equal(field('confirm').value, '');
    assert.equal(status().textContent, 'passwordChanged');
    assert.equal(submitButton().disabled, true);
  });

  it('reports a wrong current password on that field and keeps the input', async function () {
    const pending = deferred();
    changePassword.returns(pending.promise);
    fill('wrong-password', 'new-password');
    submit();
    await act(async () =>
      pending.reject(new Error(INCORRECT_PASSWORD_MESSAGE)),
    );
    assert.deepEqual(errors(), ['incorrectPassword']);
    assert.equal(field('new').value, 'new-password');
    assert.equal(status(), null);

    type('current', 'old-password');
    assert.deepEqual(errors(), []);
  });
});
