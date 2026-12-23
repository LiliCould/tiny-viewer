/**
 * tiny-viewer/no-hardcoded-ui-text
 *
 * Disallows user-visible string literals in JSX: text children, user-visible
 * attribute values, and static string parts anywhere inside a JSX child or
 * user-visible attribute expression (ternary, concatenation, template literals,
 * fragments, etc.). All UI copy must come from i18n resources via `t('...')`
 * or from a constant derived from translated text.
 */

const USER_VISIBLE_ATTRIBUTES = new Set([
  'aria-label',
  'aria-description',
  'aria-placeholder',
  'aria-roledescription',
  'aria-valuetext',
  'alt',
  'label',
  'placeholder',
  'title',
  'tooltip',
]);

const SKIPPED_WALK_KEYS = new Set([
  'parent',
  'loc',
  'range',
  'start',
  'end',
  'tokens',
  'comments',
  'leadingComments',
  'trailingComments',
  'innerComments',
]);

function isNonEmptyText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isTranslationCall(node) {
  return (
    Boolean(node) &&
    node.type === 'CallExpression' &&
    node.callee &&
    node.callee.type === 'Identifier' &&
    node.callee.name === 't'
  );
}

function isInsideTranslationCall(node) {
  let current = node.parent;
  while (current) {
    if (isTranslationCall(current)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function getTemplateQuasiText(quasi) {
  const value = quasi.value ?? {};
  if (typeof value.cooked === 'string') {
    return value.cooked;
  }
  return typeof value.raw === 'string' ? value.raw : '';
}

function isAstNode(value) {
  return Boolean(value) && typeof value === 'object' && typeof value.type === 'string';
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow hardcoded user-visible text in JSX; use i18n keys instead.',
    },
    schema: [],
    messages: {
      hardcodedText:
        'Hardcoded UI text "{{text}}" is not allowed. Use t(\'...\') with a locale resource key.',
      hardcodedAttribute:
        'Hardcoded user-visible attribute "{{attribute}}" is not allowed. Use t(\'...\').',
    },
  },

  create(context) {
    function reportText(node, text, attributeName) {
      if (!isNonEmptyText(text) || isInsideTranslationCall(node)) {
        return;
      }
      if (attributeName) {
        context.report({
          node,
          messageId: 'hardcodedAttribute',
          data: { attribute: attributeName },
        });
        return;
      }
      const trimmed = text.trim();
      const display = trimmed.length > 40 ? `${trimmed.slice(0, 37)}...` : trimmed;
      context.report({
        node,
        messageId: 'hardcodedText',
        data: { text: display },
      });
    }

    function walkExpression(node, attributeName) {
      if (!isAstNode(node)) {
        return;
      }
      // Nested JSX elements/fragments are handled by their own visitors.
      if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
        return;
      }
      // Translation calls and everything inside them are allowed.
      if (isTranslationCall(node)) {
        return;
      }
      if (node.type === 'Literal') {
        if (typeof node.value === 'string') {
          reportText(node, node.value, attributeName);
        }
        return;
      }
      if (node.type === 'TemplateLiteral') {
        for (const quasi of node.quasis) {
          reportText(quasi, getTemplateQuasiText(quasi), attributeName);
        }
        for (const expression of node.expressions) {
          walkExpression(expression, attributeName);
        }
        return;
      }
      if (node.type === 'TemplateElement') {
        return;
      }

      for (const key of Object.keys(node)) {
        if (SKIPPED_WALK_KEYS.has(key)) {
          continue;
        }
        const child = node[key];
        if (Array.isArray(child)) {
          for (const item of child) {
            if (isAstNode(item)) {
              walkExpression(item, attributeName);
            }
          }
        } else if (isAstNode(child)) {
          walkExpression(child, attributeName);
        }
      }
    }

    return {
      JSXText(node) {
        reportText(node, node.value, null);
      },

      JSXAttribute(node) {
        if (!node.name || node.name.type !== 'JSXIdentifier') {
          return;
        }
        const attributeName = node.name.name;
        if (!USER_VISIBLE_ATTRIBUTES.has(attributeName)) {
          return;
        }
        if (!node.value) {
          return;
        }
        if (node.value.type === 'Literal') {
          if (typeof node.value.value === 'string') {
            reportText(node.value, node.value.value, attributeName);
          }
          return;
        }
        if (node.value.type === 'JSXExpressionContainer') {
          walkExpression(node.value.expression, attributeName);
        }
      },

      JSXExpressionContainer(node) {
        if (!node.parent) {
          return;
        }
        // Attribute expressions are handled by JSXAttribute to apply visibility filtering.
        if (node.parent.type === 'JSXAttribute') {
          return;
        }
        if (node.parent.type === 'JSXElement' || node.parent.type === 'JSXFragment') {
          walkExpression(node.expression, null);
        }
      },
    };
  },
};
