import noHardcodedUiText from './no-hardcoded-ui-text.js';
import noInlineIpcChannel from './no-inline-ipc-channel.js';
import noRawStyleValues from './no-raw-style-values.js';

/**
 * Project-local ESLint plugin enforcing tiny-viewer zero-hardcoding rules.
 * Rule IDs are exposed as `tiny-viewer/<name>` by eslint.config.js.
 */
export default {
  rules: {
    'no-hardcoded-ui-text': noHardcodedUiText,
    'no-raw-style-values': noRawStyleValues,
    'no-inline-ipc-channel': noInlineIpcChannel,
  },
};
