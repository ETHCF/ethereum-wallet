import { render } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';

import { I18nContext } from '../../ui/app/contexts/i18n';

/**
 * Renders a component with React Testing Library, inside the providers the UI
 * expects.
 *
 * @param {React.ReactElement} component - The element to render.
 * @param {object} [store] - A redux store; omit it for components that need none.
 * @param {object} [options] - Optional providers.
 * @param {Function} [options.t] - The translation function components receive.
 * Omitted, they get I18nContext's default, which renders a key as `[key]`.
 * @param {string} [options.pathname] - Renders inside a MemoryRouter at this
 * path, for components that use the router.
 * @returns {object} Testing Library's render result.
 */
export function renderWithProvider(component, store, { t, pathname } = {}) {
  let tree = component;
  if (t) {
    tree = <I18nContext.Provider value={t}>{tree}</I18nContext.Provider>;
  }
  if (pathname) {
    tree = (
      <MemoryRouter initialEntries={[{ pathname }]} initialIndex={0}>
        {tree}
      </MemoryRouter>
    );
  }
  if (store) {
    tree = <Provider store={store}>{tree}</Provider>;
  }
  const Wrapper = () => tree;

  return render(<Wrapper />);
}
