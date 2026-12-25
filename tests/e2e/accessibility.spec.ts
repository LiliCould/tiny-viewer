import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  cleanup,
  createTempDir,
  createTempWorkspace,
  killApp,
  launchApp,
  waitForEditor,
  zhCommon,
} from './helpers';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const apps: ElectronApplication[] = [];

async function expectNoSeriousViolations(page: Page): Promise<void> {
  await page.evaluate(axeSource);
  const results = await page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: {
          run: (
            context: Document,
            options: unknown,
          ) => Promise<{
            violations: Array<{
              id: string;
              impact: string | null;
              nodes: Array<{ target: unknown[] }>;
            }>;
          }>;
        };
      }
    ).axe;
    return axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
  });
  const serious = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(
    serious.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      targets: violation.nodes.map((node) => node.target),
      summary: violation.nodes.map(
        (node) => (node as unknown as { failureSummary?: string }).failureSummary,
      ),
    })),
  ).toEqual([]);
}

test.afterEach(async () => {
  for (const app of apps.splice(0)) {
    await killApp(app).catch(() => undefined);
  }
  cleanup();
});

test('welcome page has no serious accessibility violations', async () => {
  const { app, page } = await launchApp({ userDataDir: createTempDir() });
  apps.push(app);
  await expect(page.getByRole('heading', { name: zhCommon.welcome.title })).toBeVisible();
  await expectNoSeriousViolations(page);
});

test('editor modes, outline tab and table overlay have no serious accessibility violations', async () => {
  const workspace = createTempWorkspace({
    'a.md': [
      '# 标题',
      '',
      '正文 **加粗**。',
      '',
      '- 项目一',
      '',
      '| 列一 | 列二 |',
      '| --- | --- |',
      '| 甲 | 乙 |',
      '',
      '```ts',
      'const a = 1;',
      '```',
      '',
      '[链接](b.md)',
    ].join('\n'),
    'b.md': '# 第二个文档\n',
  });
  const { app, page } = await launchApp({
    userDataDir: createTempDir(),
    args: [path.join(workspace, 'a.md')],
  });
  apps.push(app);
  await waitForEditor(page);
  await expectNoSeriousViolations(page);

  const modeGroup = page.getByRole('radiogroup', { name: zhCommon.editor.modeLegend });
  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeRead }).click();
  await expect(page.getByRole('region', { name: zhCommon.reader.label })).toBeVisible();
  await expectNoSeriousViolations(page);

  await page.getByRole('tab', { name: zhCommon.outline.title }).click();
  await expectNoSeriousViolations(page);

  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeSource }).click();
  await waitForEditor(page);
  await expectNoSeriousViolations(page);

  await modeGroup.getByRole('radio', { name: zhCommon.editor.modeEdit }).click();
  await page.locator('.tv-table-widget td').first().click();
  await expect(page.getByRole('group', { name: zhCommon.table.toolbarLabel })).toBeVisible();
  await expectNoSeriousViolations(page);
});
