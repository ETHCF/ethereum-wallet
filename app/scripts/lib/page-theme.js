import {
  applyTheme,
  onSystemThemeChange,
} from '../../../ui/app/helpers/utils/theme';
import extension from './extension-api';
import LocalStore from './local-store';

const getTheme = (data) => data?.PreferencesController?.preferences?.theme;

/**
 * Applies the theme chosen in the wallet's settings to this page, and keeps
 * following it. For extension pages that do not load the wallet UI and its
 * background connection: the preference is read from the saved wallet state.
 *
 * @returns {Promise<void>} Resolves once the theme is applied.
 */
export async function followWalletTheme() {
  let theme;
  const update = (data) => {
    theme = getTheme(data);
    applyTheme(theme);
  };
  onSystemThemeChange(() => applyTheme(theme));
  extension.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.data?.newValue) {
      update(changes.data.newValue);
    }
  });
  try {
    update((await new LocalStore().get())?.data);
  } catch (error) {
    // Fall back to the system's theme.
    applyTheme(theme);
    throw error;
  }
}
