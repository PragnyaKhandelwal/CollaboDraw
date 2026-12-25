const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const History = require('../../main/resources/static/modules/history.js');

beforeEach(() => {
    History.operationHistories.clear();
    global.AppState = {
        historyRestoring: false,
        CONFIG: { MAX_UNDO_HISTORY: 50 },
        generateId: () => 'test-id',
        getCurrentUser: () => ({ id: 'user-1' }),
        getBoardId: () => 'board-1'
    };

    global.window = { CD: { currentUserId: 'user-1' } };
    global.document = {
        getElementById: () => null,
        querySelector: () => null
    };
});

test('keeps undo histories separate for different users on the same board', () => {
    History.recordOperationFor(
        { type: 'move', targetId: 'element-1' },
        'user-1',
        'board-1'
    );

    History.recordOperationFor(
        { type: 'move', targetId: 'element-2' },
        'user-2',
        'board-1'
    );

    assert.equal(History.canUndo('user-1', 'board-1'), true);
    assert.equal(History.canUndo('user-2', 'board-1'), true);

    const user1History = History.getOperationHistory('user-1', 'board-1');
    const user2History = History.getOperationHistory('user-2', 'board-1');

    assert.equal(user1History.undoStack[0].targetId, 'element-1');
    assert.equal(user2History.undoStack[0].targetId, 'element-2');
});

test('undo and redo restore the before and after positions of a move', () => {
    const element = {
        style: { left: '100px', top: '100px', zIndex: '1' }
    };

    global.document.querySelector = () => element;
    global.CollaboSocket = {
        publishElement: () => {}
    };

    const operation = {
        type: 'move',
        targetId: 'element-1',
        boardId: 'board-1',
        data: {
            before: { x: 10, y: 20 },
            after: { x: 100, y: 200 }
        }
    };

    assert.equal(History.applyOperation(operation, 'undo'), true);
    assert.equal(element.style.left, '10px');
    assert.equal(element.style.top, '20px');

    assert.equal(History.applyOperation(operation, 'redo'), true);
    assert.equal(element.style.left, '100px');
    assert.equal(element.style.top, '200px');
});

test('undo and redo restore the before and after dimensions of a resize', () => {
    const element = {
        style: {}
    };

    global.document.querySelector = () => element;
    global.CollaboSocket = {
        publishElement: () => {}
    };

    const operation = {
        type: 'resize',
        targetId: 'element-1',
        boardId: 'board-1',
        data: {
            before: { width: 100, height: 80, x: 10, y: 20 },
            after: { width: 200, height: 160, x: 30, y: 40 }
        }
    };

    assert.equal(History.applyOperation(operation, 'undo'), true);
    assert.equal(element.style.width, '100px');
    assert.equal(element.style.height, '80px');

    assert.equal(History.applyOperation(operation, 'redo'), true);
    assert.equal(element.style.width, '200px');
    assert.equal(element.style.height, '160px');
});

test('undo and redo restore the before and after text values', () => {
    const input = { value: 'Old text' };

    const element = {
        querySelector: () => input
    };

    global.document.querySelector = () => element;
    global.CSS = { escape: value => value };
    global.CollaboSocket = {
        publishElement: () => {}
    };

    const operation = {
        type: 'text-edit',
        targetId: 'element-1',
        boardId: 'board-1',
        data: {
            selector: '.canvas-text-input',
            before: 'Old text',
            after: 'New text'
        }
    };

    assert.equal(History.applyOperation(operation, 'undo'), true);
    assert.equal(input.value, 'Old text');

    assert.equal(History.applyOperation(operation, 'redo'), true);
    assert.equal(input.value, 'New text');
});

test('undoing an add operation removes the created element', () => {
    let removedId = null;

    global.ElementManager = {
        removeElementById: (id, options) => {
            removedId = id;
            return true;
        }
    };

    global.CollaboSocket = {
        publishElement: () => {}
    };

    const operation = {
        type: 'add',
        targetId: 'element-1',
        boardId: 'board-1'
    };

    assert.equal(History.applyOperation(operation, 'undo'), true);
    assert.equal(removedId, 'element-1');
});

test('redoing a delete operation removes the element again', () => {
    let removedId = null;

    global.ElementManager = {
        removeElementById: (id, options) => {
            removedId = id;
            return true;
        }
    };

    global.CollaboSocket = {
        publishElement: () => {}
    };

    const operation = {
        type: 'delete',
        targetId: 'element-1',
        boardId: 'board-1'
    };

    assert.equal(History.applyOperation(operation, 'redo'), true);
    assert.equal(removedId, 'element-1');
});