/** @import { default as Component } from './component.js'; */

import { callDomMethod, getDomProperty } from '@fr0st/core';
import { bind, templateBindings } from './bind.js';
import DomRegion from './dom-region.js';
import EffectScope from './effect-scope.js';
import { evaluator } from './evaluator.js';
import { isComponent, skipSubtree } from './helpers.js';
import { setInitialState } from './state.js';

/**
 * @typedef {object} ConditionalCase
 * @property {string} condition The condition expression for the case.
 * @property {Element} element The template element for the case.
 * @property {DomRegion} region The case's DOM boundaries and retained content.
 */

/**
 * @typedef {object} LoopBlock
 * @property {string} iterable The expression that resolves to the loop items.
 * @property {string} identifier The property name used as the item key.
 * @property {Element} element The component template cloned for each item.
 * @property {Comment} start The start marker for the loop block.
 * @property {Comment} end The end marker for the loop block.
 */

/**
 * Renders a template using the component and effect scope that declared it.
 * @param {Component} component The component to use when the template has no binding owner.
 * @param {HTMLTemplateElement} template The template to render.
 * @returns {() => void} Stops the rendered template's bindings.
 */
export function bindTemplate(component, template) {
    const binding = templateBindings.get(template) || { component, scope: EffectScope.get(component) };
    const fragment = callDomMethod(getDomProperty(template, 'content'), 'cloneNode', true);
    let dispose = () => { };

    binding.scope.run(() => {
        const [conditionals, loops] = parseBlocks(fragment);

        dispose = EffectScope.collect(binding.component, () => {
            bind(binding.component, fragment);
            processConditionals(binding.component, conditionals);
            processLoops(binding.component, loops);
        });
    });

    callDomMethod(template, 'replaceWith', fragment);
    return dispose;
}

/**
 * Parses top-level conditional and loop blocks from an element subtree.
 * @param {Element|DocumentFragment|Comment} element The root element, template content, or fallback start marker to parse.
 * @param {ConditionalCase[][]} [conditionals=[]] The collected conditional blocks.
 * @param {LoopBlock[]} [loops=[]] The collected loop blocks.
 * @returns {[ConditionalCase[][], LoopBlock[]]} The collected conditionals and loops.
 */
export function parseBlocks(element, conditionals = [], loops = []) {
    const end = getDomProperty(element, 'nodeType') === Node.COMMENT_NODE ? element.fallback.end : null;
    const walker = callDomMethod(document, 'createTreeWalker',
        end ? getDomProperty(element, 'parentNode') : element,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT,
        {
            acceptNode(node) {
                if (getDomProperty(node, 'nodeType') === Node.COMMENT_NODE) {
                    return node === end || node.fallback ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
                }

                if (callDomMethod(node, 'hasAttribute', 'x:else') || callDomMethod(node, 'hasAttribute', 'x:else-if')) {
                    return NodeFilter.FILTER_REJECT;
                }

                return (callDomMethod(node, 'hasAttribute', 'x:if') || callDomMethod(node, 'hasAttribute', 'x:each')) ?
                    NodeFilter.FILTER_ACCEPT :
                    NodeFilter.FILTER_SKIP;
            },
        },
    );

    const nodes = [];
    walker.currentNode = element;
    let node = walker.nextNode();
    while (node && node !== end) {
        if (getDomProperty(node, 'nodeType') === Node.COMMENT_NODE) {
            walker.currentNode = node.fallback.end;
            node = walker.nextNode();
        } else {
            nodes.push(node);
            node = skipSubtree(walker);
        }
    }

    for (const node of nodes) {
        const hasConditional = callDomMethod(node, 'hasAttribute', 'x:if');
        const hasLoop = callDomMethod(node, 'hasAttribute', 'x:each');

        if (hasConditional && hasLoop) {
            throw new Error('Conditional elements cannot be looped');
        }

        if (hasConditional) {
            conditionals.push(parseConditional(node));
        } else if (hasLoop) {
            loops.push(parseLoop(node));
        }
    }

    return [conditionals, loops];
}

/**
 * Parses a conditional element.
 * @param {Element} element The element to parse.
 * @returns {ConditionalCase[]} The conditional cases for the element.
 */
function parseConditional(element) {
    const condition = callDomMethod(element, 'getAttribute', 'x:if');
    callDomMethod(element, 'removeAttribute', 'x:if');

    const start = callDomMethod(document, 'createComment', `if[${condition}]`);
    const end = callDomMethod(document, 'createComment', `/if[${condition}]`);

    callDomMethod(element, 'before', start);
    callDomMethod(element, 'after', end);

    const cases = [];
    cases.push({ condition, element, start, end });

    let next = element;
    while (next = getDomProperty(next, 'nextElementSibling')) {
        if (callDomMethod(next, 'hasAttribute', 'x:else-if')) {
            const condition = callDomMethod(next, 'getAttribute', 'x:else-if');
            callDomMethod(next, 'removeAttribute', 'x:else-if');

            const start = callDomMethod(document, 'createComment', `else-if[${condition}]`);
            const end = callDomMethod(document, 'createComment', `/else-if[${condition}]`);

            callDomMethod(next, 'before', start);
            callDomMethod(next, 'after', end);

            cases.push({ condition, element: next, start, end });
            continue;
        }

        if (callDomMethod(next, 'hasAttribute', 'x:else')) {
            callDomMethod(next, 'removeAttribute', 'x:else');

            const start = callDomMethod(document, 'createComment', `else`);
            const end = callDomMethod(document, 'createComment', `/else`);

            callDomMethod(next, 'before', start);
            callDomMethod(next, 'after', end);

            cases.push({ condition: '{true}', element: next, start, end });
        }

        break;
    }

    return cases.map(({ condition, element, start, end }) => {
        start.slot = callDomMethod(element, 'getAttribute', 'slot') || '';
        end.slot = start.slot;

        const region = new DomRegion(start, end);
        region.hide();

        return { condition, element, region };
    });
}

/**
 * Parses a loop element.
 * @param {Element} element The element to parse as a loop block.
 * @returns {LoopBlock} The parsed loop metadata.
 */
function parseLoop(element) {
    if (!isComponent(getDomProperty(element, 'localName'))) {
        throw new Error('Loop elements must be components');
    }

    const iterable = callDomMethod(element, 'getAttribute', 'x:each') || 'items';
    const identifier = callDomMethod(element, 'getAttribute', 'x:id') || 'id';
    callDomMethod(element, 'removeAttribute', 'x:each');
    callDomMethod(element, 'removeAttribute', 'x:id');

    const start = callDomMethod(document, 'createComment', `each[${iterable}]`);
    const end = callDomMethod(document, 'createComment', `/each[${iterable}]`);
    start.slot = callDomMethod(element, 'getAttribute', 'slot') || '';
    end.slot = start.slot;

    const parent = getDomProperty(element, 'parentNode');
    callDomMethod(parent, 'insertBefore', start, element);
    callDomMethod(parent, 'insertBefore', end, element);
    callDomMethod(element, 'remove');

    return { iterable, identifier, element, start, end };
}

/**
 * Processes conditional elements.
 * @param {Component} component The component that owns the conditionals.
 * @param {ConditionalCase[][]} conditionals The conditional cases to evaluate.
 */
export function processConditionals(component, conditionals) {
    for (const cases of conditionals) {
        const conditions = [];
        for (const { condition, element, region } of cases) {
            conditions.push({
                attached: false,
                callback: evaluator(component, condition, ['conditional']),
                element,
                region,
            });
        }

        const getActiveCondition = () => conditions.find((condition) => condition.callback());

        component.effect(() => {
            const activeCondition = getActiveCondition();
            for (const condition of conditions) {
                if (condition === activeCondition) {
                    if (!condition.attached) {
                        const [nestedConditionals, nestedLoops] = parseBlocks(condition.element);

                        EffectScope.collect(component, () => {
                            bind(component, condition.element);
                            processConditionals(component, nestedConditionals);
                            processLoops(component, nestedLoops);
                        }, () => condition === getActiveCondition());

                        condition.attached = true;
                    }

                    condition.region.show();
                } else {
                    condition.region.hide();
                }
            }
        });
    }
}

/**
 * Processes loop elements.
 * @param {Component} component The component that owns the loops.
 * @param {LoopBlock[]} loops The loop descriptors to render.
 */
export function processLoops(component, loops) {
    for (const { iterable, identifier, element, start, end } of loops) {
        let loopRecords = new Map();
        const callback = evaluator(component, iterable, ['loop'], []);

        component.effect(() => {
            const items = callback();

            if (!Array.isArray(items)) {
                throw new Error(`Iterable "${iterable}" must be an array`);
            }

            const previousRecords = loopRecords;

            loopRecords = new Map();
            let previousNode = start;

            for (const item of items) {
                if (!(identifier in item)) {
                    throw new Error(`Item in "${iterable}" must have a "${identifier}" property`);
                }

                const id = item[identifier];

                if (loopRecords.has(id)) {
                    throw new Error(`Duplicate identifier "${id}" in "${iterable}"`);
                }

                let record = previousRecords.get(id);
                if (record) {
                    const loopComponent = record.component;
                    const state = { ...item };

                    for (const key of record.stateKeys) {
                        if (!Object.hasOwn(item, key)) {
                            state[key] = undefined;
                        }
                    }

                    if (loopComponent.initialized) {
                        loopComponent.state.set(state);
                    } else {
                        setInitialState(loopComponent, state);
                    }
                } else {
                    const loopComponent = callDomMethod(element, 'cloneNode', true);
                    setInitialState(loopComponent, item);

                    const [nestedConditionals, nestedLoops] = parseBlocks(loopComponent);

                    const dispose = EffectScope.collect(component, () => {
                        bind(component, loopComponent);
                        processConditionals(component, nestedConditionals);
                        processLoops(component, nestedLoops);
                    });

                    // Keep row boundaries when a component replaces or unwraps its root.
                    const region = new DomRegion(callDomMethod(document, 'createComment', 'item'), callDomMethod(document, 'createComment', '/item'));
                    region.start.slot = start.slot;
                    region.end.slot = end.slot;

                    const fragment = callDomMethod(document, 'createDocumentFragment');
                    callDomMethod(fragment, 'append', region.start, loopComponent, region.end);

                    record = { component: loopComponent, dispose, region };
                }

                record.region.moveBefore(getDomProperty(previousNode, 'nextSibling'));
                previousNode = record.region.end;

                record.stateKeys = Object.keys(item);
                loopRecords.set(id, record);
            }

            for (const [id, record] of previousRecords) {
                if (loopRecords.has(id)) {
                    continue;
                }

                record.dispose();
                record.region.remove();
            }
        });
    }
}
