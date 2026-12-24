// 테마 저장/만료 규칙. 첫 화면이 그려지기 전에 적용해야 해서 <head>에서 일반 스크립트로 불러온다.
(function (root) {
    const THEMES = ['default', 'excel', 'xmas-knit', 'xmas-night'];
    // 한국 시간 2026-12-31이 끝나는 순간
    const XMAS_END = Date.parse('2027-01-01T00:00:00+09:00');
    const KEY = 'chat_theme';
    const PREV_KEY = 'chat_theme_before_xmas';
    const UNTIL_KEY = 'chat_theme_until';
    const SNOW_KEY = 'chat_xmas_snow';
    const POPUP_KEY = 'seen_xmas_theme_popup';

    const isXmas = (theme) => String(theme).startsWith('xmas-');
    const isSeason = (now = Date.now()) => now < XMAS_END;

    function read(key) {
        const value = localStorage.getItem(key);
        return THEMES.includes(value) ? value : 'default';
    }

    // 현재 테마. 시즌 중에 고른 크리스마스 테마는 기한이 지나면 이전 테마로 되돌린다.
    function current(now = Date.now()) {
        const theme = read(KEY);
        const until = Number(localStorage.getItem(UNTIL_KEY));
        if (!isXmas(theme) || !until || now < until) return theme;

        const previous = read(PREV_KEY);
        const restored = isXmas(previous) ? 'default' : previous;
        localStorage.setItem(KEY, restored);
        localStorage.removeItem(UNTIL_KEY);
        localStorage.removeItem(PREV_KEY);
        return restored;
    }

    function select(theme, now = Date.now()) {
        const next = THEMES.includes(theme) ? theme : 'default';
        const before = current(now);
        if (isXmas(next) && isSeason(now)) {
            if (!isXmas(before)) localStorage.setItem(PREV_KEY, before);
            localStorage.setItem(UNTIL_KEY, String(XMAS_END));
        } else {
            // 시즌이 끝난 뒤 직접 고른 크리스마스 테마는 기한 없이 유지한다.
            localStorage.removeItem(UNTIL_KEY);
            localStorage.removeItem(PREV_KEY);
        }
        localStorage.setItem(KEY, next);
        return next;
    }

    // 만료까지 남은 시간(ms). 만료 예정이 없으면 null.
    function msUntilExpiry(now = Date.now()) {
        const until = Number(localStorage.getItem(UNTIL_KEY));
        return isXmas(read(KEY)) && until ? Math.max(0, until - now) : null;
    }

    const isSnowOn = () => localStorage.getItem(SNOW_KEY) !== 'false';
    const setSnow = (on) => localStorage.setItem(SNOW_KEY, String(!!on));
    const shouldShowPopup = (now = Date.now()) => isSeason(now) && !localStorage.getItem(POPUP_KEY);
    const markPopupSeen = () => localStorage.setItem(POPUP_KEY, 'true');

    function paint(theme) {
        const classes = document.documentElement.classList;
        classes.toggle('excel-theme', theme === 'excel');
        classes.toggle('xmas-theme', isXmas(theme));
        classes.toggle('xmas-knit', theme === 'xmas-knit');
        classes.toggle('xmas-night', theme === 'xmas-night');
        classes.toggle('xmas-no-snow', !isSnowOn());
        if (isXmas(theme) && !document.getElementById('xmas-font')) {
            const link = document.createElement('link');
            link.id = 'xmas-font';
            link.rel = 'stylesheet';
            link.href = 'https://fonts.googleapis.com/css2?family=Jua&display=swap';
            document.head.appendChild(link);
        }
    }

    root.ChatTheme = { XMAS_END, isXmas, isSeason, current, select, msUntilExpiry, isSnowOn, setSnow, shouldShowPopup, markPopupSeen, paint };
})(globalThis);
