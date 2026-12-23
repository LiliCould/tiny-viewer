/**
 * tiny-viewer/no-inline-ipc-channel
 *
 * Disallows string literals for IPC channel names in Electron IPC calls.
 * Channel names must come from the centralized constants module.
 */

const IPC_METHODS = new Set([
  'invoke',
  'send',
  'sendSync',
  'sendTo',
  'sendToFrame',
  'on',
  'once',
  'addListener',
  'removeListener',
  'removeAllListeners',
  'handle',
  'handleOnce',
]);

const IPC_OWNERS = new Set(['ipcRenderer', 'ipcMain']);

const WEB_CONTENTS_SEND_METHODS = new Set(['send', 'sendToFrame']);

function getCalleeName(node) {
  if (!node || node.type !== 'MemberExpression') {
    return null;
  }
  if (node.property.type !== 'Identifier') {
    return null;
  }
  return node.property.name;
}

function getOwnerName(node) {
  if (!node) {
    return null;
  }
  if (node.type === 'Identifier') {
    return node.name;
  }
  if (node.type === 'MemberExpression' && node.property.type === 'Identifier') {
    return node.property.name;
  }
  return null;
}

function isIpcOwner(node) {
  const name = getOwnerName(node);
  if (!name) {
    return false;
  }
  return IPC_OWNERS.has(name) || /ipc/i.test(name);
}

function isWebContentsOwner(node) {
  const name = getOwnerName(node);
  return name === 'webContents';
}

function getStaticString(node) {
  if (!node) {
    return null;
  }
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? node.quasis[0]?.value.raw ?? null;
  }
  return null;
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow inline string literals for IPC channel names.',
    },
    schema: [],
    messages: {
      inlineChannel:
        'IPC channel "{{channel}}" must be referenced from the centralized channel constants module, not an inline string literal.',
    },
  },

  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (!callee || callee.type !== 'MemberExpression') {
          return;
        }
        const methodName = getCalleeName(callee);
        if (!methodName || !IPC_METHODS.has(methodName)) {
          return;
        }
        const ipcOwner = isIpcOwner(callee.object);
        const webContentsSend =
          WEB_CONTENTS_SEND_METHODS.has(methodName) && isWebContentsOwner(callee.object);
        if (!ipcOwner && !webContentsSend) {
          return;
        }
        const channel = getStaticString(node.arguments[0]);
        if (channel !== null) {
          context.report({
            node: node.arguments[0],
            messageId: 'inlineChannel',
            data: { channel },
          });
        }
      },
    };
  },
};
