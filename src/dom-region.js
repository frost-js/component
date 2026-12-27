import { callDomMethod, getDomProperty } from './helpers.js';

/**
 * Keeps a group of DOM nodes between stable comment markers.
 */
export default class DomRegion {
    #fragment;

    /**
     * Creates a region without moving its content.
     * @param {Comment} start The start marker.
     * @param {Comment} end The end marker.
     */
    constructor(start, end) {
        this.start = start;
        this.end = end;
    }

    /**
     * Detaches the content while leaving the markers in place.
     */
    hide() {
        this.#fragment ??= callDomMethod(document, 'createDocumentFragment');
        let node;
        while ((node = getDomProperty(this.start, 'nextSibling')) !== this.end) {
            callDomMethod(this.#fragment, 'appendChild', node);
        }
    }

    /**
     * Moves the whole region, including its markers, before a sibling.
     * @param {Node} node The node to insert before.
     */
    moveBefore(node) {
        if (node === this.start || getDomProperty(this.end, 'nextSibling') === node) {
            return;
        }

        const parent = getDomProperty(node, 'parentNode');

        // New rows start in a fragment. Only reorder existing siblings in place.
        if (getDomProperty(this.start, 'parentNode') !== parent || typeof getDomProperty(parent, 'moveBefore') !== 'function') {
            callDomMethod(node, 'before', this.#getRange().extractContents());
            return;
        }

        let current = this.start;
        while (current !== this.end) {
            const next = getDomProperty(current, 'nextSibling');
            callDomMethod(parent, 'moveBefore', current, node);
            current = next;
        }

        callDomMethod(parent, 'moveBefore', this.end, node);
    }

    /**
     * Removes the whole region, including its markers.
     */
    remove() {
        this.#getRange().deleteContents();
    }

    /**
     * Restores hidden content without moving content that is already shown.
     */
    show() {
        if (this.#fragment && callDomMethod(this.#fragment, 'hasChildNodes')) {
            callDomMethod(this.end, 'before', this.#fragment);
        }
    }

    /**
     * Gets a range covering the current content and both markers.
     * @returns {Range} The region's current DOM range.
     */
    #getRange() {
        const range = callDomMethod(document, 'createRange');
        range.setStartBefore(this.start);
        range.setEndAfter(this.end);
        return range;
    }
}
