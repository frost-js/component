import { callDomMethod, getDomProperty } from '@fr0st/core';
import Component from './component.js';
import { createFunction } from './evaluator.js';
import { isComponent } from './helpers.js';
import { setShadowAssets } from './shadow-assets.js';

const loadedScripts = new Map();
const loadedStylesheets = new Map();
const loadingComponents = new Set();

/**
 * Defines a component class from its HTML template.
 * @param {string} tagName The custom element tag name.
 * @param {string} html The HTML template string.
 * @param {string} templateUrl The fetched template URL.
 * @returns {Promise<void>} A promise that resolves once the component is defined.
 */
function define(tagName, html, templateUrl) {
    if (!isComponent(tagName)) {
        throw new Error('Components must begin with "x-"');
    }

    if (customElements.get(tagName)) {
        throw new Error('Element has already been defined');
    }

    const container = callDomMethod(document, 'createElement', 'div');
    container.innerHTML = html;
    const componentShadowMode = parseShadowMode(container);

    const elements = callDomMethod(container, 'querySelectorAll', ':scope > :not(script, link[rel="stylesheet"], style)');

    if (elements.length !== 1) {
        throw new Error('Components must render a single element');
    }

    if (callDomMethod(elements[0], 'matches', 'slot')) {
        throw new Error('Components cannot render a root slot element');
    }

    if (callDomMethod(elements[0], 'matches', 'x-suspense')) {
        throw new Error('Components cannot render a root x-suspense element');
    }

    const sourceScripts = callDomMethod(container, 'querySelectorAll', ':scope > script[src]');
    const connectedScripts = callDomMethod(container, 'querySelectorAll', ':scope > script[connected]:not([src])');
    const initializedScripts = callDomMethod(container, 'querySelectorAll', ':scope > script:not([connected], [src])');
    const stylesheets = callDomMethod(container, 'querySelectorAll', ':scope > link[rel="stylesheet"]');
    const styleBlocks = callDomMethod(container, 'querySelectorAll', ':scope > style');

    // load scripts
    const promises = [];

    for (const sourceScript of sourceScripts) {
        const source = callDomMethod(sourceScript, 'getAttribute', 'src')?.trim();

        if (!source) {
            continue;
        }

        const src = new URL(source, templateUrl).href;
        const script = callDomMethod(document, 'createElement', 'script');

        callDomMethod(script, 'setAttribute', 'src', src);
        callDomMethod(script, 'setAttribute', 'type', 'text/javascript');
        script.async = false;

        promises.push(loadResource(script));
    }

    // load stylesheets/style blocks
    for (const stylesheet of stylesheets) {
        const source = callDomMethod(stylesheet, 'getAttribute', 'href')?.trim();

        if (!source) {
            continue;
        }

        const href = new URL(source, templateUrl).href;
        callDomMethod(stylesheet, 'setAttribute', 'href', href);

        if (componentShadowMode) {
            continue;
        }

        promises.push(loadResource(stylesheet));
    }

    return Promise.all(promises).then(() => {
        const ComponentClass = class extends Component {
            static shadowMode = componentShadowMode;

            initialize() {
                super.initialize();

                for (const [index, script] of initializedScripts.entries()) {
                    createFunction(
                        tagName,
                        ['script', `initialized-${index}`],
                        getDomProperty(script, 'innerText'),
                    ).call(this);
                }
            }

            onConnected() {
                super.onConnected();

                for (const [index, script] of connectedScripts.entries()) {
                    createFunction(
                        tagName,
                        ['script', `connected-${index}`],
                        getDomProperty(script, 'innerText'),
                    ).call(this);
                }
            }

            render() {
                return callDomMethod(elements[0], 'cloneNode', true);
            }
        };

        if (componentShadowMode) {
            setShadowAssets(ComponentClass, { stylesheets, styleBlocks });
        }

        customElements.define(tagName, ComponentClass);

        if (!componentShadowMode) {
            for (const styleBlock of styleBlocks) {
                callDomMethod(getDomProperty(document, 'head'), 'appendChild', styleBlock);
            }
        }
    });
}

/**
 * Loads a configured script or stylesheet, sharing pending and completed loads.
 * @param {HTMLScriptElement|HTMLLinkElement} element The resource element to load.
 * @returns {Promise<void>} A promise that resolves once the resource has loaded.
 */
function loadResource(element) {
    const isScript = getDomProperty(element, 'localName') === 'script';
    const cache = isScript ? loadedScripts : loadedStylesheets;
    const url = isScript ? getDomProperty(element, 'src') : getDomProperty(element, 'href');

    if (cache.has(url)) {
        return cache.get(url);
    }

    const promise = new Promise((resolve, reject) => {
        element.onload = () => resolve();
        element.onerror = () => {
            callDomMethod(element, 'remove');
            cache.delete(url);
            reject(new Error(`Failed to load ${isScript ? 'script' : 'stylesheet'} "${url}"`));
        };
    });

    cache.set(url, promise);
    callDomMethod(getDomProperty(document, 'head'), 'appendChild', element);

    return promise;
}

/**
 * Parses a shadow mode directive from comment nodes.
 * @param {HTMLElement} container The container element to scan.
 * @returns {'open'|'closed'|null} The parsed shadow mode, or `null` if none was declared.
 */
function parseShadowMode(container) {
    for (const node of [...getDomProperty(container, 'childNodes')]) {
        if (getDomProperty(node, 'nodeType') !== Node.COMMENT_NODE) {
            continue;
        }

        const value = getDomProperty(node, 'nodeValue')?.trim().toLowerCase();
        if (value === 'shadow' || value === 'shadow:open') {
            callDomMethod(node, 'remove');
            return 'open';
        }

        if (value === 'shadow:closed') {
            callDomMethod(node, 'remove');
            return 'closed';
        }
    }

    return null;
}

/**
 * Starts loading undefined components found in a node collection.
 * @param {Iterable<Node>} nodes The nodes to scan for components.
 * @param {object} [options] The options for loading components.
 * @param {string|null} [options.baseUrl=null] The base URL to fetch component templates.
 * @param {string|null} [options.extension=null] The file extension to append to component URLs.
 */
export function load(nodes, { baseUrl = null, extension = null } = {}) {
    if (!baseUrl) {
        throw new Error('Base URL for components is not set');
    }

    for (const node of nodes) {
        if (getDomProperty(node, 'nodeType') !== Node.ELEMENT_NODE) {
            continue;
        }

        const tagName = getDomProperty(node, 'localName');

        if (!isComponent(tagName) || customElements.get(tagName)) {
            continue;
        }

        if (loadingComponents.has(tagName)) {
            continue;
        }

        loadingComponents.add(tagName);

        const url = `${baseUrl}/${tagName}${extension ? '.' + extension : ''}`;

        fetch(url)
            .then(async (response) => {
                if (!response.ok) {
                    throw new Error(`Failed to load component "${tagName}" (${response.status})`);
                }

                const content = await response.text();
                return define(tagName, content, response.url || url);
            })
            .finally(() => loadingComponents.delete(tagName));
    }
}

/**
 * Registers scripts and stylesheets that are already present in a document.
 * @param {Document|Element} [root=document] The root whose resources should be registered.
 */
export function registerLoadedResources(root = document) {
    for (const script of callDomMethod(root, 'querySelectorAll', 'script[src]')) {
        const src = getDomProperty(script, 'src');
        if (!callDomMethod(script, 'getAttribute', 'src')?.trim() || loadedScripts.has(src)) {
            continue;
        }

        loadedScripts.set(src, Promise.resolve());
    }

    for (const stylesheet of callDomMethod(root, 'querySelectorAll', 'link[rel="stylesheet"]')) {
        const href = getDomProperty(stylesheet, 'href');
        if (!callDomMethod(stylesheet, 'getAttribute', 'href')?.trim() || loadedStylesheets.has(href)) {
            continue;
        }

        loadedStylesheets.set(href, Promise.resolve());
    }
}
