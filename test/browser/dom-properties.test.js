import { expect, test } from '#test';
import { attachMethod, defineComponent, mockComponents } from '../support/utils.js';

test.describe('DOM prototype access', () => {
    test('renders, updates, and autoloads when named forms shadow document APIs', async ({ page }) => {
        await defineComponent(page, 'x-doc-row', 'XDocRow', '<span>{label}</span>');
        await defineComponent(page, 'x-doc', 'XDoc', `
            <section>
                <slot></slot>
                <output x:if="show">{label}</output>
                <x-doc-row x:each="items"></x-doc-row>
            </section>
        `);
        await attachMethod(page, 'XDoc', 'initialize', function() {
            this.state.set({ show: true, label: 'Visible', items: [{ id: 1, label: 'One' }] });
        });
        await mockComponents(page, {
            'x-doc-loaded': '<script src="https://example.test/asset.js"></script><style>.loaded { color: red; }</style><span class="loaded">Loaded</span>',
        });
        await page.route('https://example.test/asset.js', (route) => route.fulfill({
            contentType: 'text/javascript',
            body: 'window._resourceLoaded = true;',
        }));
        await page.evaluate(() => {
            const body = document.body;
            const names = [
                'body',
                'head',
                'querySelectorAll',
                'createElement',
                'createRange',
                'createComment',
                'createDocumentFragment',
                'createTreeWalker',
                'addEventListener',
                'removeEventListener',
                'nodeType',
                'children',
            ];
            body.innerHTML = names.map((name) => `<form name="${name}"></form>`).join('');
            window._documentComponent = Document.prototype.createElement.call(document, 'x-doc');
            window._documentComponent.innerHTML = '<x-doc-loaded></x-doc-loaded>';
            body.append(window._documentComponent);
            window.Component.bootstrap({ baseUrl: 'https://example.test/components' });
        });
        await expect.poll(() => page.evaluate(() => window._documentComponent.loaded)).toBe(true);
        expect(await page.evaluate(() => ({
            bodyShadowed: document.body instanceof HTMLFormElement,
            methodShadowed: document.createElement instanceof HTMLFormElement,
            content: window._documentComponent.rootElement.textContent.replace(/\s+/g, ''),
            resource: window._resourceLoaded,
            style: Document.prototype.querySelector.call(document, 'head style').textContent,
        }))).toEqual({
            bodyShadowed: true,
            methodShadowed: true,
            content: 'LoadedVisibleOne',
            resource: true,
            style: '.loaded { color: red; }',
        });

        await page.evaluate(() => window._documentComponent.state.set({
            show: false,
            items: [{ id: 2, label: 'Two' }, { id: 1, label: 'First' }],
        }));
        await expect.poll(() => page.evaluate(() => window._documentComponent.rootElement.textContent.replace(/\s+/g, '')))
            .toBe('LoadedTwoFirst');
        await page.evaluate(() => window._documentComponent.state.set({ show: true, label: 'Restored' }));
        await expect.poll(() => page.evaluate(() => window._documentComponent.rootElement.textContent.replace(/\s+/g, '')))
            .toBe('LoadedRestoredTwoFirst');
    });
});
