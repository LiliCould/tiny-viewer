import mermaid from './mermaid.esm.min.mjs';

let counter = 0;

export default {
  async activate(context) {
    context.registerCodeBlockRenderer('mermaid', async (source, element) => {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base' });
      counter += 1;
      const { svg } = await mermaid.render(`tv-mermaid-${String(counter)}`, source);
      element.innerHTML = svg;
    });
  },
};
