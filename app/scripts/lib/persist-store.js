import log from 'loglevel';

/**
 * Saves a store's state now and after every change. One write runs at a time:
 * changes made during it are saved together, as the latest state, as soon as
 * it ends. So a burst of changes takes two writes rather than one each, and
 * no change waits on a timer, which the browser could stop the service worker
 * before.
 *
 * @param {object} store - An observable store.
 * @param {Function} write - Saves a state, returning a promise.
 */
export default function persistStore(store, write) {
  let isWriting = false;
  let hasUnsavedState = false;

  const save = async () => {
    hasUnsavedState = true;
    if (isWriting) {
      return;
    }
    isWriting = true;
    while (hasUnsavedState) {
      hasUnsavedState = false;
      try {
        const state = store.getState();
        if (!state) {
          throw new Error('ecf-wallet - updated state is missing');
        }
        await write(state);
      } catch (error) {
        // The next change is saved regardless.
        log.error('error setting state in local store:', error);
      }
    }
    isWriting = false;
  };

  store.subscribe(save);
  save();
}
