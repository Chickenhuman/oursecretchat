export function escapeHtml(value = "") {
    return String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    }[char]));
}

export function escapeAttribute(value = "") {
    return escapeHtml(value).replace(/\n/g, "&#10;");
}

export function encodeInlineParam(value = "") {
    // encodeURIComponent는 작은따옴표를 그대로 두므로 onclick="fn('...')" 안에서 문자열이 끊긴다.
    return encodeURIComponent(String(value)).replace(/'/g, "%27");
}

export function decodeInlineParam(value = "") {
    try {
        return decodeURIComponent(value);
    } catch (e) {
        return String(value);
    }
}

export function getMessagePreviewText(data) {
    if (data.type === "sticker") return "(이모티콘)";
    if (data.type === "file") {
        return data.fileName ? `(파일) ${data.fileName}` : "파일을 보냈습니다.";
    }
    if (data.type === "meal") {
        return data.cardSubtitle
            ? `(식단) ${data.cardSubtitle}`
            : "(식단) 칠암캠퍼스 학생식당";
    }
    return data.text || "";
}

export function linkify(text) {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    return String(text || "").split(urlRegex).map((part) => {
        if (/^https?:\/\/[^\s]+$/.test(part)) {
            return `<a href="${escapeAttribute(part)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part)}</a>`;
        }
        return escapeHtml(part).replace(/\n/g, "<br>");
    }).join("");
}

export function getStickerCount(pack) {
    return pack.images ? pack.images.length : pack.count;
}

// 스티커 한 칸을 size(px) 정사각형에 그리는 배경 스타일. 표시할 수 없으면 null.
export function getStickerBackground(pack, index, size) {
    if (pack.hidden) return null;
    if (pack.images) {
        const url = pack.images[index];
        return url ? { url, size: `${size}px ${size}px`, position: "0px 0px" } : null;
    }
    const col = index % pack.cols;
    const row = Math.floor(index / pack.cols);
    const scale = size / (pack.totalWidth / pack.cols);
    return {
        url: pack.url,
        size: `${pack.totalWidth * scale}px ${pack.totalHeight * scale}px`,
        position: `${-col * size}px ${-row * size}px`
    };
}
