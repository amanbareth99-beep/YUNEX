import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

// Keep Android's hardware/system Back button in the same navigation flow
// already handled by script.js. Do not let Android close the WebView while
// an ABAROX screen or overlay is still open.
if (Capacitor.isNativePlatform()) {
  const isVisible = (id) => {
    const element = document.getElementById(id);
    return Boolean(element && !element.hidden && getComputedStyle(element).display !== 'none');
  };

  const dispatchWebBack = () => {
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  };

  App.addListener('backButton', () => {
    const state = window.history.state || {};
    const hasOverlay = [
      'chatListOverlay',
      'studyHubOverlay',
      'gamesOverlay'
    ].some(isVisible);

    // These states have matching entries in the existing browser history.
    if (
      state.abaroxPhotoDetails ||
      state.abaroxChatList ||
      state.abaroxStudyHub ||
      state.abaroxGames ||
      (state.yunex && state.view && state.view !== 'feed')
    ) {
      window.history.back();
      return;
    }

    // Close a visible overlay even if it was opened without a history marker.
    if (hasOverlay) {
      dispatchWebBack();
      return;
    }

    // At the Home Feed, use the existing two-press exit warning instead of
    // allowing the native Back button to terminate the app immediately.
    dispatchWebBack();
  }).catch((error) => {
    console.error('ABAROX Android Back listener failed:', error);
  });
}
