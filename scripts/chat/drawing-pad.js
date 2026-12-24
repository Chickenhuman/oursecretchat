// 그림판: 획을 목록으로 기억해 두고 실행 취소할 때 처음부터 다시 그린다.
const LOGICAL_SIZE = 300;
const RENDER_SCALE = 3; // 고해상도 화면에서도 흐리지 않도록 내부는 900x900으로 그린다.
const COLORS = [
    { name: '검정', value: '#333333' },
    { name: '빨강', value: '#f03e3e' },
    { name: '노랑', value: '#fcc419' },
    { name: '초록', value: '#37b24d' },
    { name: '파랑', value: '#228be6' },
    { name: '분홍', value: '#f783ac' }
];
const SIZES = [
    { name: '얇게', width: 3, dot: 6 },
    { name: '보통', width: 7, dot: 11 },
    { name: '굵게', width: 14, dot: 17 }
];
const BACKGROUND = '#ffffff';
const ERASER_RATIO = 2.5;
const CLEAR = Symbol('clear');

// upload(blob)은 전송 성공 여부를 돌려줘야 한다. 실패하면 그림을 그대로 남긴다.
export function createDrawingPad({ upload }) {
    const modal = document.getElementById('drawing-modal');
    const canvas = document.getElementById('canvas-area');
    const colorsEl = document.getElementById('draw-colors');
    const sizeBtn = document.getElementById('draw-size-btn');
    const eraserBtn = document.getElementById('draw-eraser-btn');
    const undoBtn = document.getElementById('draw-undo-btn');
    const clearBtn = document.getElementById('clear-btn');
    const sendBtn = document.getElementById('send-draw-btn');

    canvas.width = canvas.height = LOGICAL_SIZE * RENDER_SCALE;
    const ctx = canvas.getContext('2d');
    ctx.scale(RENDER_SCALE, RENDER_SCALE);
    ctx.lineJoin = ctx.lineCap = 'round';

    let history = []; // 획 또는 CLEAR
    let stroke = null;
    let pointerId = null;
    let color = COLORS[0].value;
    let sizeIndex = 0;
    let erasing = false;
    let sending = false;

    const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

    function fillBackground() {
        ctx.fillStyle = BACKGROUND;
        ctx.fillRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);
    }

    function line(target, from, to, control = from) {
        ctx.strokeStyle = target.color;
        ctx.lineWidth = target.width;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.quadraticCurveTo(control.x, control.y, to.x, to.y);
        ctx.stroke();
    }

    // 점과 점 사이의 중간 지점을 곡선으로 이어 선이 각지지 않게 한다.
    function drawPoint(target, i) {
        const { points } = target;
        if (i === 0) {
            ctx.fillStyle = target.color;
            ctx.beginPath();
            ctx.arc(points[0].x, points[0].y, target.width / 2, 0, Math.PI * 2);
            ctx.fill();
            return;
        }
        const from = i === 1 ? points[0] : midpoint(points[i - 2], points[i - 1]);
        line(target, from, midpoint(points[i - 1], points[i]), points[i - 1]);
    }

    function drawEnd(target) {
        const { points } = target;
        if (points.length < 2) return;
        const last = points[points.length - 1];
        line(target, midpoint(points[points.length - 2], last), last);
    }

    // 마지막 '전체 지우기' 이후의 획만 화면에 보인다.
    function visibleStrokes() {
        return history.slice(history.lastIndexOf(CLEAR) + 1);
    }

    function redraw() {
        fillBackground();
        visibleStrokes().forEach((item) => {
            item.points.forEach((_, i) => drawPoint(item, i));
            drawEnd(item);
        });
    }

    function hasDrawing() {
        return visibleStrokes().some((item) => !item.eraser);
    }

    function updateControls() {
        colorsEl.querySelectorAll('button').forEach((button) => {
            button.setAttribute('aria-pressed', String(!erasing && button.dataset.color === color));
        });
        const size = SIZES[sizeIndex];
        sizeBtn.style.setProperty('--dot', `${size.dot}px`);
        sizeBtn.setAttribute('aria-label', `굵기: ${size.name}`);
        eraserBtn.setAttribute('aria-pressed', String(erasing));
        undoBtn.disabled = sending || history.length === 0;
        clearBtn.disabled = sendBtn.disabled = sending || !hasDrawing();
    }

    function getPoint(e) {
        const rect = canvas.getBoundingClientRect();
        return {
            x: (e.clientX - rect.left - canvas.clientLeft) * LOGICAL_SIZE / canvas.clientWidth,
            y: (e.clientY - rect.top - canvas.clientTop) * LOGICAL_SIZE / canvas.clientHeight
        };
    }

    function finishStroke(e) {
        if (!stroke || (e && e.pointerId !== pointerId)) return;
        drawEnd(stroke);
        history.push(stroke);
        stroke = null;
        pointerId = null;
        updateControls();
    }

    canvas.addEventListener('pointerdown', (e) => {
        if (stroke || sending || e.button !== 0) return;
        e.preventDefault();
        pointerId = e.pointerId;
        canvas.setPointerCapture(pointerId); // 캔버스 밖으로 나가도 획이 이어진다.
        const { width } = SIZES[sizeIndex];
        stroke = {
            eraser: erasing,
            color: erasing ? BACKGROUND : color,
            width: erasing ? width * ERASER_RATIO : width,
            points: [getPoint(e)]
        };
        drawPoint(stroke, 0);
    });
    canvas.addEventListener('pointermove', (e) => {
        if (!stroke || e.pointerId !== pointerId) return;
        const events = e.getCoalescedEvents?.() ?? [];
        (events.length ? events : [e]).forEach((event) => {
            stroke.points.push(getPoint(event));
            drawPoint(stroke, stroke.points.length - 1);
        });
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => {
        canvas.addEventListener(type, finishStroke);
    });

    COLORS.forEach(({ name, value }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'draw-tool draw-color';
        button.dataset.color = value;
        button.style.setProperty('--swatch', value);
        button.setAttribute('aria-label', name);
        button.addEventListener('click', () => {
            color = value;
            erasing = false;
            updateControls();
        });
        colorsEl.appendChild(button);
    });
    sizeBtn.addEventListener('click', () => {
        sizeIndex = (sizeIndex + 1) % SIZES.length;
        updateControls();
    });
    eraserBtn.addEventListener('click', () => {
        erasing = !erasing;
        updateControls();
    });
    undoBtn.addEventListener('click', () => {
        if (stroke || sending) return;
        history.pop();
        redraw();
        updateControls();
    });

    function clear() {
        if (stroke || sending || !hasDrawing()) return;
        history.push(CLEAR); // 실수로 지워도 실행 취소로 되돌릴 수 있다.
        redraw();
        updateControls();
    }

    function toggle() {
        finishStroke();
        modal.style.display = modal.style.display === 'flex' ? 'none' : 'flex';
    }

    async function send() {
        if (stroke || sending || !hasDrawing()) return;
        sending = true;
        updateControls();
        try {
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (blob && await upload(blob)) {
                history = [];
                redraw();
                modal.style.display = 'none';
            }
        } finally {
            sending = false;
            updateControls();
        }
    }

    fillBackground();
    updateControls();
    return { toggle, clear, send };
}
