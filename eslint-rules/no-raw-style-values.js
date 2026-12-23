/**
 * tiny-viewer/no-raw-style-values
 *
 * Disallows inline JSX `style` attributes carrying raw style values. Styling
 * must use CSS Modules and design token variables (`var(--tv-*)`), or values
 * resolved from shared constants.
 */

const TOKEN_REFERENCE = /^var\(--tv-[a-z0-9-]+(?:,[^)]*)?\)$/i;

function isTokenReference(value) {
  return typeof value === 'string' && TOKEN_REFERENCE.test(value.trim());
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow raw style values in JSX inline styles; reference design tokens.',
    },
    schema: [],
    messages: {
      inlineStyle:
        'Inline JSX style attribute is not allowed. Use CSS Modules and design tokens (var(--tv-*)).',
      rawValue:
        'Raw style value is not allowed. Reference a design token with var(--tv-*) or a shared constant.',
    },
  },

  create(context) {
    function checkStyleObject(objectExpression) {
      for (const property of objectExpression.properties) {
        if (property.type !== 'Property') {
          continue;
        }
        const value = property.value;
        if (value.type === 'Literal') {
          if (typeof value.value === 'number' && value.value === 0) {
            context.report({ node: property, messageId: 'rawValue' });
            continue;
          }
          if (typeof value.value === 'boolean') {
            continue;
          }
          if (isTokenReference(value.value)) {
            continue;
          }
          context.report({ node: property, messageId: 'rawValue' });
          continue;
        }
        if (value.type === 'TemplateLiteral' && value.expressions.length === 0) {
          const raw = value.quasis[0]?.value.cooked ?? value.quasis[0]?.value.raw ?? '';
          if (!isTokenReference(raw)) {
            context.report({ node: property, messageId: 'rawValue' });
          }
          continue;
        }
        if (value.type === 'UnaryExpression' || value.type === 'BinaryExpression') {
          context.report({ node: property, messageId: 'rawValue' });
        }
      }
    }

    return {
      JSXAttribute(node) {
        if (!node.name || node.name.type !== 'JSXIdentifier' || node.name.name !== 'style') {
          return;
        }
        if (!node.value) {
          context.report({ node, messageId: 'inlineStyle' });
          return;
        }
        if (node.value.type === 'Literal') {
          if (typeof node.value.value === 'string' && node.value.value.trim().length > 0) {
            context.report({ node, messageId: 'rawValue' });
          }
          return;
        }
        if (node.value.type === 'JSXExpressionContainer') {
          const expression = node.value.expression;
          if (expression.type === 'ObjectExpression') {
            if (expression.properties.length === 0) {
              context.report({ node, messageId: 'inlineStyle' });
              return;
            }
            checkStyleObject(expression);
            return;
          }
          if (expression.type === 'Literal' || expression.type === 'TemplateLiteral') {
            context.report({ node, messageId: 'rawValue' });
            return;
          }
          // Identifier, member expression or call: resolved from a shared constant. Allowed.
          return;
        }
        context.report({ node, messageId: 'inlineStyle' });
      },
    };
  },
};
