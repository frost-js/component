/** @import { default as Component } from './component.js'; */

import { callDomMethod, getDomProperty } from '@fr0st/core';
import { createFunction } from './evaluator.js';

const initialStates = new WeakMap();

/**
 * Matches the plain records that StateStore wraps, excluding dictionaries and class instances.
 * @param {*} value The value of a state binding.
 * @returns {boolean} Whether the binding supplies individual state keys.
 */
export function isStateRecord(value) {
    return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * Adds initial state values for a component before it has initialized.
 * @param {Element} component The component element.
 * @param {object} values The state values to apply.
 */
export function setInitialState(component, values) {
    const state = initialStates.get(component) || {};

    Object.assign(state, values);
    initialStates.set(component, state);
}

/**
 * Consumes initial state values waiting for a component.
 * @param {Element} component The component element.
 * @returns {object|undefined} The pending state values, if any.
 */
function consumeInitialState(component) {
    const state = initialStates.get(component);

    initialStates.delete(component);
    return state;
}

/**
 * Parses component state from non-framework attributes and removes them from the host.
 * @param {Component} component The component to populate with state.
 */
export function parseState(component) {
    for (const attr of [...getDomProperty(component, 'attributes')]) {
        const name = getDomProperty(attr, 'name');
        const attributeValue = getDomProperty(attr, 'value');

        if (name === 'slot' || name.startsWith('x:')) {
            continue;
        }

        let value;
        try {
            value = createFunction(
                component,
                ['state', name],
                `return ${attributeValue};`,
            ).call(component);
        } catch {
            value = attributeValue;
        }

        if (name === 'state' && isStateRecord(value)) {
            component.state.set(value);
        } else {
            component.state[name] = value;
        }

        callDomMethod(component, 'removeAttribute', name);
    }

    const initialState = consumeInitialState(component);
    if (initialState) {
        component.state.set(initialState);
    }
}
