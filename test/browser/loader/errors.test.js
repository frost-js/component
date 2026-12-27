import { expect, test } from '#test';
import { mockComponents } from '../../support/utils.js';

test.describe('Component autoload errors', () => {
    test.describe('invalid templates', () => {
        for (const [name, template, message] of [
            ['throws when autoloaded template is empty', '', 'Components must render a single element'],
            ['throws when autoloaded template has multiple root elements', '<div></div><div></div>', 'Components must render a single element'],
            ['throws when autoloaded template renders a root slot element', '<slot></slot>', 'Components cannot render a root slot element'],
        ]) {
            test.describe(() => {
                test.use({
                    expectedBrowserErrors: [expect.stringContaining(message)],
                });

                test(name, async ({ page }) => {
                    await mockComponents(page, {
                        'x-invalid': template,
                    });

                    const errorPromise = page.waitForEvent('pageerror');
                    await page.evaluate(() => {
                        window.Component.bootstrap({ baseUrl: 'http://test.local/components' });
                        document.body.innerHTML = '<x-invalid></x-invalid>';
                    });
                    const error = await errorPromise;
                    expect(error.message).toContain(message);
                    await expect(page.locator('[x\\:component="x-invalid"]')).toHaveCount(0);
                });
            });
        }

        test.describe(() => {
            test.use({
                expectedBrowserErrors: [expect.stringContaining('Components cannot render a root x-suspense element')],
            });

            test('throws when autoloaded template renders a root x-suspense element', async ({ page }) => {
                await page.route('**/components/x-bad', (route) => route.fulfill({
                    contentType: 'text/html',
                    body: '<x-suspense><span>{count}</span></x-suspense>',
                }));

                const errorPromise = page.waitForEvent('pageerror');
                await page.evaluate(() => {
                    window.Component.bootstrap({ baseUrl: 'http://test.local/components' });
                    document.body.innerHTML = '<x-bad count="1"></x-bad>';
                });
                const error = await errorPromise;
                expect(error.message).toContain('Components cannot render a root x-suspense element');
                expect(await page.evaluate(() => customElements.get('x-bad'))).toBeUndefined();
            });
        });

        for (const shadowMode of [null, 'open', 'closed']) {
            for (const directive of ['x:if', 'x:else-if', 'x:else', 'x:each']) {
                test.describe(() => {
                    test.use({
                        expectedBrowserErrors: [expect.stringContaining('Slot elements cannot have conditional or loop directives')],
                    });

                    test(`rejects ${directive} directly on autoloaded slots in ${shadowMode || 'light'} mode`, async ({ page }) => {
                        await page.route('**/components/x-bad', (route) => route.fulfill({
                            contentType: 'text/html',
                            body: `${shadowMode ? `<!-- shadow:${shadowMode} -->` : ''}<div><slot ${directive}="items"></slot></div>`,
                        }));

                        const errorPromise = page.waitForEvent('pageerror');
                        await page.evaluate(() => {
                            window.Component.bootstrap({ baseUrl: 'http://test.local/components' });
                            document.body.innerHTML = '<x-bad></x-bad>';
                        });
                        const error = await errorPromise;
                        expect(error.message).toContain('Slot elements cannot have conditional or loop directives');
                    });
                });
            }
        }
    });

    test.describe('retries', () => {
        test.describe(() => {
            test.use({
                expectedBrowserErrors: [expect.stringContaining('Failed to load component "x-retry" (500)')],
            });

            test('retries autoload after a failed fetch', async ({ page }) => {
                let requests = 0;

                await page.route('**/components/*', async (route) => {
                    const url = route.request().url();
                    if (url.endsWith('/x-retry')) {
                        requests += 1;

                        if (requests === 1) {
                            await route.fulfill({
                                status: 500,
                                contentType: 'text/plain',
                                body: 'boom',
                            });
                        } else {
                            await route.fulfill({
                                status: 200,
                                contentType: 'text/html',
                                body: '<div id="ok">ok</div>',
                            });
                        }
                        return;
                    }

                    await route.fulfill({ status: 404 });
                });

                const errorPromise = page.waitForEvent('pageerror');
                await page.evaluate(() => {
                    window.Component.bootstrap({ baseUrl: 'http://test.local/components' });
                    document.body.innerHTML = '<x-retry></x-retry>';
                });
                const error = await errorPromise;

                expect(error.message).toContain('Failed to load component "x-retry" (500)');
                await expect(page.locator('[x\\:component="x-retry"]')).toHaveCount(0);

                await page.evaluate(() => {
                    document.body.innerHTML = '';
                    document.body.innerHTML = '<x-retry></x-retry>';
                });

                await expect(page.locator('[x\\:component="x-retry"]')).toHaveCount(1);
                await expect(page.locator('[x\\:component="x-retry"]')).toHaveText('ok');
                expect(requests).toBe(2);
            });
        });

        test.describe(() => {
            test.use({
                expectedBrowserErrors: [expect.stringContaining('Components must render a single element')],
            });

            test('retries autoload after an invalid template response', async ({ page }) => {
                let requests = 0;

                await page.route('**/components/*', async (route) => {
                    const url = route.request().url();
                    if (url.endsWith('/x-invalid-retry')) {
                        requests += 1;

                        if (requests === 1) {
                            await route.fulfill({
                                status: 200,
                                contentType: 'text/html',
                                body: `
                                <div></div>
                                <div></div>
                            `,
                            });
                        } else {
                            await route.fulfill({
                                status: 200,
                                contentType: 'text/html',
                                body: '<div id="ok">ok</div>',
                            });
                        }
                        return;
                    }

                    await route.fulfill({ status: 404 });
                });

                const errorPromise = page.waitForEvent('pageerror');
                await page.evaluate(() => {
                    window.Component.bootstrap({ baseUrl: 'http://test.local/components' });
                    document.body.innerHTML = '<x-invalid-retry></x-invalid-retry>';
                });
                const error = await errorPromise;

                expect(error.message).toContain('Components must render a single element');
                await expect(page.locator('[x\\:component="x-invalid-retry"]')).toHaveCount(0);

                await page.evaluate(() => {
                    document.body.innerHTML = '';
                    document.body.innerHTML = '<x-invalid-retry></x-invalid-retry>';
                });

                await expect(page.locator('[x\\:component="x-invalid-retry"]')).toHaveCount(1);
                await expect(page.locator('[x\\:component="x-invalid-retry"]')).toHaveText('ok');
                expect(requests).toBe(2);
            });
        });

        test.describe(() => {
            test.use({
                expectedBrowserErrors: [expect.stringContaining('Failed to load script "http://test.local/shared.js"')],
            });

            test('retries autoload after a failed external script dependency', async ({ page }) => {
                let componentRequests = 0;
                let scriptRequests = 0;

                await page.route('**/components/*', async (route) => {
                    const url = route.request().url();
                    if (url.endsWith('/x-script-retry')) {
                        componentRequests += 1;
                        await route.fulfill({
                            status: 200,
                            contentType: 'text/html',
                            body: `
                            <style id="retry-style">#ok { color: green }</style>
                            <script src="http://test.local/shared.js"></script>
                            <div id="ok">ok</div>
                        `,
                        });
                        return;
                    }

                    await route.fulfill({ status: 404 });
                });

                await page.route('**/shared.js', async (route) => {
                    scriptRequests += 1;

                    if (scriptRequests === 1) {
                        await route.fulfill({
                            status: 404,
                            contentType: 'text/plain',
                            body: 'missing',
                        });
                    } else {
                        await route.fulfill({
                            status: 200,
                            contentType: 'text/javascript',
                            body: 'window._sharedLoaded = true;',
                        });
                    }
                });

                const errorPromise = page.waitForEvent('pageerror');
                await page.evaluate(() => {
                    window.Component.bootstrap({ baseUrl: 'http://test.local/components' });
                    document.body.innerHTML = '<x-script-retry></x-script-retry>';
                });
                const error = await errorPromise;

                await expect(page.locator('head #retry-style')).toHaveCount(0);
                expect(error.message).toContain('Failed to load script "http://test.local/shared.js"');
                await expect(page.locator('[x\\:component="x-script-retry"]')).toHaveCount(0);

                await page.evaluate(() => {
                    document.body.innerHTML = '';
                    document.body.innerHTML = '<x-script-retry></x-script-retry>';
                });

                await expect(page.locator('[x\\:component="x-script-retry"]')).toHaveCount(1);
                await expect(page.locator('[x\\:component="x-script-retry"]')).toHaveText('ok');
                expect(componentRequests).toBe(2);
                await expect(page.locator('head #retry-style')).toHaveCount(1);
                expect(scriptRequests).toBe(2);
            });
        });
    });
});
