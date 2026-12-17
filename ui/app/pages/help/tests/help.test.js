import { render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import Help from '..';
import en from '../../../../../app/_locales/en/messages.json';
import { HELP_TOPICS, getHelpUrl } from '../../../helpers/constants/help';
import { HELP_ROUTE } from '../../../helpers/constants/routes';

describe('Help page', function () {
  function renderAt(pathname) {
    return render(
      <MemoryRouter initialEntries={[pathname]}>
        <Routes>
          <Route path={`${HELP_ROUTE}/:topic?`} element={<Help />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('renders the requested topic and links to the others', function () {
    const { container } = renderAt(`${HELP_ROUTE}/add-tokens`);
    assert.equal(
      container.querySelector('.help__title').textContent,
      '[helpAddTokensTitle]',
    );
    assert.equal(
      container.querySelectorAll('.help__paragraph').length,
      HELP_TOPICS['add-tokens'].paragraphs.length,
    );
    assert.deepEqual(
      [...container.querySelectorAll('a.help__topic-link')].map((link) =>
        link.getAttribute('href'),
      ),
      ['/help/imported-accounts', '/help/import-json', '/help/safety-tips'],
    );
  });

  it('shows the safety tips for a missing or unknown topic', function () {
    for (const pathname of [HELP_ROUTE, `${HELP_ROUTE}/no-such-topic`]) {
      const { container, unmount } = renderAt(pathname);
      assert.equal(
        container.querySelector('.help__title').textContent,
        '[helpSafetyTipsTitle]',
      );
      unmount();
    }
  });

  it('has English text for every topic', function () {
    for (const { title, paragraphs } of Object.values(HELP_TOPICS)) {
      for (const key of [title, ...paragraphs]) {
        assert.ok(en[key], `missing ${key}`);
      }
    }
  });

  it('links into the full-screen view', function () {
    assert.equal(getHelpUrl('safety-tips'), 'home.html#/help/safety-tips');
  });
});
