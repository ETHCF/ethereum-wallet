import { render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';

import ModalContent from '../modal-content.component';

describe('ModalContent Component', function () {
  it('should render a title', function () {
    const { container } = render(<ModalContent title="Modal Title" />);

    const titles = container.querySelectorAll('.modal-content__title');
    assert.equal(titles.length, 1);
    assert.equal(titles[0].textContent, 'Modal Title');
    assert.equal(
      container.querySelectorAll('.modal-content__description').length,
      0,
    );
  });

  it('should render a description', function () {
    const { container } = render(
      <ModalContent description="Modal Description" />,
    );

    assert.equal(container.querySelectorAll('.modal-content__title').length, 0);
    const descriptions = container.querySelectorAll(
      '.modal-content__description',
    );
    assert.equal(descriptions.length, 1);
    assert.equal(descriptions[0].textContent, 'Modal Description');
  });

  it('should render both a title and a description', function () {
    const { container } = render(
      <ModalContent title="Modal Title" description="Modal Description" />,
    );

    const titles = container.querySelectorAll('.modal-content__title');
    assert.equal(titles.length, 1);
    assert.equal(titles[0].textContent, 'Modal Title');
    const descriptions = container.querySelectorAll(
      '.modal-content__description',
    );
    assert.equal(descriptions.length, 1);
    assert.equal(descriptions[0].textContent, 'Modal Description');
  });
});
