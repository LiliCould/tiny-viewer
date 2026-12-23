/**
 * tiny-viewer/no-hardcoded-ui-text
 *
 * Disallows user-visible string literals in JSX: text children and literal
 * values passed to user-visible attributes. All UI copy must come from i18n
 * resources via `t('...')` or from a constant derived from translated text.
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

function isNonEmptyText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isInsideTranslationCall(node) {
  let current = node.parent;
  while (current) {
    if (
      current.type === 'CallExpression' &&
      current.callee &&
      current.callee.type === 'Identifier' &&
      current.callee.name === 't'
    ) {
      return true;
    }
    current = current.parent;
  }
  return false;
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
    const sourceCode = context.sourceCode ?? context.getSourceCode();

    function reportLiteral(node, attributeName) {
      if (!isNonEmptyText(node.value)) {
        return;
      }
      if (isInsideTranslationCall(node)) {
        return;
      }
      const text = sourceCode.getText(node);
      if (attributeName) {
        context.report({
          node,
          messageId: 'hardcodedAttribute',
          data: { attribute: attributeName },
        });
      } else {
        context.report({
          node,
          messageId: 'hardcodedText',
          data: { text: text.length > 40 ? `${text.slice(0, 37)}...` : text },
        });
      }
    }

    return {
      JSXText(node) {
        if (isNonEmptyText(node.value)) {
          reportLiteral(node);
        }
      },

      Literal(node) {
        if (typeof node.value !== 'string' || !isNonEmptyText(node.value)) {
          return;
        }
        const parent = node.parent;
        if (parent && parent.type === 'JSXExpressionContainer') {
          const grandParent = parent.parent;
          if (grandParent && grandParent.type === 'JSXAttribute') {
            const attributeName =
              grandParent.name && grandParent.name.type === 'JSXIdentifier'
                ? grandParent.name.name
                : null;
            if (attributeName && USER_VISIBLE_ATTRIBUTES.has(attributeName)) {
              reportLiteral(node, attributeName);
            }
            return;
          }
          if (grandParent && grandParent.type === 'JSXElement') {
            reportLiteral(node);
          }
        }
      },

      TemplateLiteral(node) {
        if (node.expressions.length > 0) {
          return;
        }
        const firstQuasi = node.quasis[0];
        if (!firstQuasi || !isNonEmptyText(firstQuasi.value.cooked ?? firstQuasi.value.raw)) {
          return;
        }
        const parent = node.parent;
        if (parent && parent.type === 'JSXExpressionContainer') {
          const grandParent = parent.parent;
          if (grandParent && grandParent.type === 'JSXAttribute') {
            const attributeName =
              grandParent.name && grandParent.name.type === 'JSXIdentifier'
                ? grandParent.name.name
                : null;
            if (attributeName && USER_VISIBLE_ATTRIBUTES.has(attributeName)) {
              reportLiteral(node, attributeName);
            }
            return;
          }
          if (grandParent && grandParent.type === 'JSXElement') {
            reportLiteral(node);
          }
        }
      },

      JSXAttribute(node) {
        if (!node.name || node.name.type !== 'JSXIdentifier') {
          return;
        }
        const attributeName = node.name.name;
        if (!USER_VISIBLE_ATTRIBUTES.has(attributeName)) {
          return;
        }
        if (node.value && node.value.type === 'Literal') {
          reportLiteral(node.value, attributeName);
        }
      },
    };
  },
};
