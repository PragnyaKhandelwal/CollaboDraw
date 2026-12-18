const board = document.querySelector('main');
const statusText = document.querySelector('[role=status]');
const stream = new EventSource(location.pathname + '/events');

function clearBoard(message) {
    board.replaceChildren();
    board.hidden = true;
    statusText.hidden = false;
    statusText.textContent = message;
}

function image(src) {
    if (!/^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,/i.test(src)) return null;
    const img = new Image();
    img.src = src;
    return img;
}

function render(snapshot) {
    // read the saved markup in an inert template and rebuild only board content
    const template = document.createElement('template');
    template.innerHTML = snapshot.elements || '';
    const content = template.content;
    const drawing = image(content.querySelector('#wb-snapshot')?.getAttribute('src') || snapshot.image);
    const view = document.createDocumentFragment();
    if (drawing) view.append(drawing);

    for (const source of content.querySelectorAll('.canvas-element')) {
        const item = document.createElement('div');
        if (source.classList.contains('sticky-note')) {
            item.className = 'sticky-note';
            const title = document.createElement('b');
            title.textContent = source.querySelector('.sticky-title')?.value || '';
            item.append(title, source.querySelector('textarea')?.value || '');
        } else if (source.classList.contains('text-element')) {
            const input = source.querySelector('input');
            if (!input) continue;
            item.textContent = input.value;
            item.style.color = input.style.color;
        } else if (source.classList.contains('image-element')) {
            const img = image(source.querySelector('img')?.getAttribute('src'));
            if (!img) continue;
            item.className = 'image-element';
            item.append(img);
        } else {
            continue;
        }
        for (const prop of ['left', 'top', 'width', 'height', 'zIndex', 'backgroundColor', 'borderColor', 'opacity']) {
            item.style[prop] = source.style[prop];
        }
        view.append(item);
    }
    board.replaceChildren(view);
    statusText.hidden = true;
    board.hidden = false;
}

stream.addEventListener('board', event => render(JSON.parse(event.data)));
stream.addEventListener('revoked', () => {
    stream.close();
    clearBoard('This link is no longer active.');
});
stream.onerror = () => clearBoard(stream.readyState === EventSource.CLOSED
    ? 'This link is no longer active.' : 'Connection lost. Reconnecting…');
window.addEventListener('offline', () => {
    if (stream.readyState === EventSource.CLOSED) return;
    stream.close();
    clearBoard('Connection lost. Waiting to reconnect…');
    window.addEventListener('online', () => location.reload(), { once: true });
});
window.addEventListener('pagehide', () => {
    stream.close();
    clearBoard('Connecting to the board…');
});
window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
});
