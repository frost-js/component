import { expect, test } from '#test';
import { defineComponent, mountComponent, updateState, waitForComponent } from '../../support/utils.js';

test.describe('Component loops', () => {
    test.describe('rendering and updates', () => {
        test('renders x:each loops from initial items', async ({ page }) => {
            await defineComponent(page, 'x-child', 'XChild', '<div class="item"></div>');
            await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
            await page.setContent('<x-parent items="[{ id: 1 }, { id: 2 }]"></x-parent>');

            const root = page.locator('[x\\:component="x-parent"]');
            await expect(root.locator('.item')).toHaveCount(2);
        });

        test('uses default iterable and identifier for x:each when omitted', async ({ page }) => {
            await defineComponent(page, 'x-child', 'XChild', '<div class="item"></div>');
            await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each></x-child></div>');
            await page.setContent('<x-parent items="[{ id: 1 }, { id: 2 }]"></x-parent>');

            const root = page.locator('[x\\:component="x-parent"]');
            await expect(root.locator('.item')).toHaveCount(2);
        });

        test('processes multiple sibling loop blocks', async ({ page }) => {
            await defineComponent(page, 'x-child', 'XChild', '<div class="item">{name}</div>');
            await defineComponent(
                page,
                'x-parent',
                'XParent',
                '<div><x-child x:each="first" x:id="id"></x-child><x-child x:each="second" x:id="id"></x-child></div>',
            );
            await page.setContent(`<x-parent first="[{ id: 1, name: 'a' }]" second="[{ id: 2, name: 'b' }, { id: 3, name: 'c' }]"></x-parent>`);

            await expect(page.locator('[x\\:component="x-parent"] .item')).toHaveText(['a', 'b', 'c']);
        });

        test('updates x:each loops when items change', async ({ page }) => {
            await defineComponent(page, 'x-child', 'XChild', '<div class="item"></div>');
            await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
            const parent = await mountComponent(page, '<x-parent items="[{ id: 1 }, { id: 2 }]"></x-parent>');

            const root = page.locator('[x\\:component="x-parent"]');
            await updateState(page, parent, { items: [{ id: 2 }] });
            await expect(root.locator('.item')).toHaveCount(1);
        });

        test('reuses initialized loop components and updates state', async ({ page }) => {
            await defineComponent(page, 'x-child', 'XChild', '<div class="item">{name}</div>');
            await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
            const parent = await mountComponent(page, '<x-parent items="[{ id: 1, name: \'a\' }]"></x-parent>');

            const item = page.locator('[x\\:component="x-parent"] .item');
            await expect(item).toHaveText('a');

            await updateState(page, parent, { items: [{ id: 1, name: 'b' }] });
            await expect(page.locator('[x\\:component="x-parent"] .item')).toHaveCount(1);
            await expect(item).toHaveText('b');
        });

        test('reorders x:each components by moving existing nodes', async ({ page }) => {
            await defineComponent(page, 'x-child', 'XChild', '<div class="item"></div>');
            await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
            const parent = await mountComponent(page, '<x-parent items="[{ id: 1 }, { id: 2 }]"></x-parent>');

            await page.waitForFunction(() => {
                return document.querySelectorAll('[x\\:component="x-parent"] .item').length === 2;
            });

            const initialMarkers = await parent.evaluate((parent) => {
                const items = parent.childComponents;
                const markers = {};
                for (const component of items) {
                    const id = component.state.id;
                    const marker = `m-${Math.random().toString(36).slice(2)}`;
                    component.element._marker = marker;
                    markers[id] = marker;
                }
                return markers;
            });

            await updateState(page, parent, { items: [{ id: 2 }, { id: 1 }] });

            const reordered = await parent.evaluate((parent) => {
                return parent.childComponents
                    .map((component) => ({
                        id: component.state.id,
                        marker: component.element._marker,
                    }));
            });

            expect(reordered.map((item) => item.id)).toEqual([2, 1]);
            expect(reordered.find((item) => item.id === 1).marker).toBe(initialMarkers[1]);
            expect(reordered.find((item) => item.id === 2).marker).toBe(initialMarkers[2]);
        });

        test('removes initialized loop components when items are removed', async ({ page }) => {
            await defineComponent(page, 'x-child', 'XChild', '<div class="item"></div>');
            await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
            const parent = await mountComponent(page, '<x-parent items="[{ id: 1 }, { id: 2 }]"></x-parent>');

            await page.waitForFunction(() => {
                return document.querySelectorAll('[x\\:component="x-parent"] .item').length === 2;
            });

            await updateState(page, parent, { items: [] });
            await expect(page.locator('[x\\:component="x-parent"] .item')).toHaveCount(0);
        });

        for (const fallback of [false, true]) {
            test(`reorders a focused keyed row (fallback=${fallback})`, async ({ page }) => {
                const native = await page.evaluate((fallback) => {
                    if (fallback) {
                        delete Element.prototype.moveBefore;
                    }
                    return typeof Element.prototype.moveBefore === 'function';
                }, fallback);
                await defineComponent(page, 'x-child', 'XChild', '<div class="item"><input value="Draft text"><span>{name}</span></div>');
                await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
                const parent = await mountComponent(page, '<x-parent items="[]"></x-parent>');
                const items = [{ id: 1, name: 'First' }, { id: 2, name: 'Second' }];
                await updateState(page, parent, { items });
                const rows = page.locator('.item');
                await expect(rows.locator('span')).toHaveText(['First', 'Second']);
                const input = await rows.last().locator('input').elementHandle();
                await input.focus();
                await input.evaluate((node) => node.setSelectionRange(1, 4));

                await updateState(page, parent, { items: items.reverse() });

                await expect(rows.locator('span')).toHaveText(['Second', 'First']);
                expect(await input.evaluate((node) => node === document.querySelector('.item input'))).toBe(true);
                if (native) {
                    await expect(rows.first().locator('input')).toBeFocused();
                    expect(await input.evaluate((node) => [node.selectionStart, node.selectionEnd])).toEqual([1, 4]);
                }
            });
        }

        for (const count of [1, 3]) {
            test(`preserves input focus when updating ${count} loop rows without reordering`, async ({ page }) => {
                await defineComponent(page, 'x-child', 'XChild', '<div class="item"><input value="Draft text"><span>{name}</span></div>');
                await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
                const parent = await mountComponent(page, '<x-parent items="[]"></x-parent>');

                const items = Array.from({ length: count }, (_, index) => ({ id: index, name: `Item ${index}` }));
                await updateState(page, parent, { items });

                const rows = page.locator('[x\\:component="x-parent"] .item');
                await expect(rows.locator('span')).toHaveText(items.map((item) => item.name));

                for (let index = 0; index < count; index++) {
                    const input = rows.nth(index).locator('input');
                    await input.focus();
                    await input.evaluate((element) => element.setSelectionRange(1, 4));

                    const updated = items.map((item) => ({ ...item, name: `Updated ${item.id} (${index})` }));
                    await updateState(page, parent, { items: updated });

                    await expect(rows.locator('span')).toHaveText(updated.map((item) => item.name));
                    await expect(input).toBeFocused();
                    expect(await input.evaluate((element) => [element.selectionStart, element.selectionEnd])).toEqual([1, 4]);
                }
            });
        }
    });

    test.describe('item state and identifiers', () => {
        test('clears omitted loop item fields without clearing child state', async ({ page }) => {
            await defineComponent(page, 'x-child', 'XChild', '<div class="item">{name}|{local}</div>');
            await defineComponent(
                page,
                'x-parent',
                'XParent',
                `<div><x-child local="'kept'" x:each="items" x:id="id"></x-child></div>`,
            );
            const parent = await mountComponent(page, `<x-parent items="[{ id: 1, name: 'a' }]"></x-parent>`);

            const item = page.locator('[x\\:component="x-parent"] .item');
            await expect(item).toHaveText('a|kept');

            await updateState(page, parent, { items: [{ id: 1 }] });
            await expect(item).toHaveText('|kept');

            const stateWasPreserved = await parent.evaluate((parent) => {
                const child = parent.childComponents[0];
                return child.state.name === undefined && child.state.local === 'kept';
            });
            expect(stateWasPreserved).toBe(true);
        });

        test('passes non-JSON loop item state before child initialization', async ({ page }) => {
            await page.addScriptTag({
                content: `
                    class XChild extends window.Component {
                        static get template() {
                            return '<div class="item"></div>';
                        }

                        initialize() {
                            window._loopState = {
                                callback: this.state.callback(),
                                id: String(this.state.id),
                                idType: typeof this.state.id,
                            };
                        }
                    }

                    class XParent extends window.Component {
                        static get template() {
                            return '<div><x-child x:each="items" x:id="id"></x-child></div>';
                        }

                        initialize() {
                            this.state.items = [{
                                callback: () => 'ok',
                                id: 1n,
                            }];
                        }
                    }

                    customElements.define('x-child', XChild);
                    customElements.define('x-parent', XParent);
                `,
            });

            await page.setContent('<x-parent></x-parent>');
            await page.waitForFunction(() => window._loopState);

            await expect(page.locator('[x\\:component="x-parent"] .item')).toHaveCount(1);

            const state = await page.evaluate(() => window._loopState);
            expect(state).toEqual({
                callback: 'ok',
                id: '1',
                idType: 'bigint',
            });
        });

        test('supports loop identifiers that collide with object property names', async ({ page }) => {
            await defineComponent(page, 'x-child', 'XChild', '<div class="item">{id}</div>');
            await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
            const parent = await mountComponent(page, '<x-parent items="[]"></x-parent>');

            await updateState(page, parent, {
                items: [
                    { id: 'toString' },
                    { id: '__proto__' },
                    { id: 1 },
                    { id: '1' },
                ],
            });

            await expect(page.locator('[x\\:component="x-parent"] .item')).toHaveText([
                'toString',
                '__proto__',
                '1',
                '1',
            ]);
        });
    });

    test.describe('pending components', () => {
        test('reuses pending loop components across rapid same-id updates', async ({ page }) => {
            await page.addScriptTag({
                content: `
                    class XChild extends window.Component {
                        static get template() {
                            return '<div class="item">{name}</div>';
                        }

                        initialize() {
                            window._loopInitializations = (window._loopInitializations || 0) + 1;
                        }
                    }

                    class XParent extends window.Component {
                        static get template() {
                            return '<div><x-child x:each="items" x:id="id"></x-child></div>';
                        }

                        initialize() {
                            this.state.items = [{ id: 1, name: 'old' }];
                            queueMicrotask(() => {
                                this.state.items = [{ id: 1, name: 'new' }];
                            });
                        }
                    }

                    customElements.define('x-child', XChild);
                    customElements.define('x-parent', XParent);
                `,
            });

            await page.setContent('<x-parent></x-parent>');

            const items = page.locator('[x\\:component="x-parent"] .item');
            await expect(items).toHaveCount(1);
            await expect(items).toHaveText('new');
            await expect.poll(() => page.evaluate(() => window._loopInitializations)).toBe(1);
        });

        for (const change of ['removes', 'reorders']) {
            test(`${change} loop rows during a late-defined root's first connection`, async ({ page }) => {
                await defineComponent(page, 'x-row', 'XRow', '<x-leaf></x-leaf>');
                await defineComponent(page, 'x-parent', 'XParent', '<div><x-row x:each="items"></x-row></div>');
                await page.evaluate(() => window.Component.bootstrap());
                const parent = await mountComponent(page, '<x-parent items="[{ id: 1 }, { id: 2 }]"></x-parent>');
                await page.waitForFunction((parent) => {
                    const rows = parent.childComponents;
                    return rows.length === 2 && rows.every((row) => row.initialized);
                }, parent);
                await parent.evaluate((parent, change) => {
                    window._parent = parent;
                    window._rows = parent.childComponents;
                    window._updatedOnce = false;

                    class XLeaf extends window.Component {
                        static get template() {
                            return '<article>{id}</article>';
                        }

                        initialize() {
                            this.state.id = this.parentComponent.state.id;
                        }

                        onConnected() {
                            if (!window._updatedOnce) {
                                window._updatedOnce = true;
                                window._parent.state.items = change === 'removes' ? [] : [{ id: 2 }, { id: 1 }];
                            }
                        }
                    }

                    customElements.define('x-leaf', XLeaf);
                }, change);

                await waitForComponent(page, parent);
                await expect(page.locator('article')).toHaveText(change === 'removes' ? [] : ['2', '1']);
                await expect(page.locator('x-leaf')).toHaveCount(0);
                if (change === 'reorders') {
                    expect(await page.locator('article').evaluateAll((elements) =>
                        elements[0] === window._rows[1].rootElement.element &&
                        elements[1] === window._rows[0].rootElement.element &&
                        window._rows.every((row) => row.rootElement.parentComponent === row),
                    )).toBe(true);
                }

                await updateState(page, parent, { items: [{ id: 1 }] });
                await expect(page.locator('article')).toHaveText(['1']);
                await updateState(page, parent, { items: [] });
                await expect(page.locator('article')).toHaveCount(0);
            });
        }
    });

    test.describe('invalid loops', () => {
        test.describe(() => {
            test.use({
                expectedBrowserErrors: [expect.stringContaining('Loop elements must be components')],
            });

            test('throws when x:each is used on a non-component element', async ({ page }) => {
                await defineComponent(page, 'x-component', 'XComponent', '<div><span x:each="items" x:id="id"></span></div>');
                const errorPromise = page.waitForEvent('pageerror');
                await page.setContent('<x-component items="[{ id: 1 }]"></x-component>');
                const error = await errorPromise;
                expect(error.message).toContain('Loop elements must be components');
            });
        });

        test.describe(() => {
            test.use({
                expectedBrowserErrors: [expect.stringContaining('Iterable "items" must be an array')],
            });

            test('throws when x:each iterable is not an array', async ({ page }) => {
                await defineComponent(page, 'x-child', 'XChild', '<div class="item"></div>');
                await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
                const errorPromise = page.waitForEvent('pageerror');
                await page.setContent('<x-parent items="{ id: 1 }"></x-parent>');
                const error = await errorPromise;
                expect(error.message).toContain('Iterable "items" must be an array');
            });
        });

        for (const [name, items, message] of [
            ['throws when x:each items are missing identifiers', [{ name: 'x' }], 'must have a "id" property'],
            ['throws when x:each items have duplicate identifiers', [{ id: 1 }, { id: 1 }], 'Duplicate identifier "1" in "items"'],
        ]) {
            test.describe(() => {
                test.use({
                    expectedBrowserErrors: [expect.stringContaining(message)],
                });

                test(name, async ({ page }) => {
                    await defineComponent(page, 'x-child', 'XChild', '<div class="item"></div>');
                    await defineComponent(page, 'x-parent', 'XParent', '<div><x-child x:each="items" x:id="id"></x-child></div>');
                    const parent = await mountComponent(page, '<x-parent items="[]"></x-parent>');
                    const errorPromise = page.waitForEvent('pageerror');
                    await updateState(page, parent, { items });
                    const error = await errorPromise;
                    expect(error.message).toContain(message);
                });
            });
        }
    });
});
