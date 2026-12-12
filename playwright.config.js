export default {
    projects: [
        {
            name: 'chromium',
            use: { browserName: 'chromium' },
        },
        {
            name: 'firefox',
            use: { browserName: 'firefox' },
        },
        {
            name: 'webkit',
            use: { browserName: 'webkit' },
        },
    ],
    testDir: './test/browser',
    use: {
        headless: true,
        trace: process.env.CI ? 'retain-on-failure' : 'off',
    },
};
