const { test } = require('node:test');
const assert = require('node:assert/strict');
const ElementManager = require('../../main/resources/static/modules/elements.js');

test('restored notes bind listeners even if saved HTML contained the old listener flag', () => {
    ElementManager._globalHandlersInstalled = true;
    const events = [];
    const note = {
        dataset: { hasListeners: 'true' },
        style: { zIndex: '11' },
        addEventListener: name => events.push(name)
    };
    ElementManager.setupElementInteraction(note);
    ElementManager.setupElementInteraction(note);
    assert.deepEqual(events, ['pointerdown', 'dblclick']);
    assert.equal(note.dataset.hasListeners, undefined);
    assert.ok(ElementManager.getNextZIndex() > 11);
});
