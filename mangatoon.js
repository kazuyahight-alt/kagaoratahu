// ID: ext_mangatoon
// NAME: MangaToon
// TYPE: comic
// VERSION: 1.0.0
// COLOR: #FF6A00
// ICON: https://mangatoon.mobi/images/icon/mangatoon.png
// REFERER: https://mangatoon.mobi/

const BASE = 'https://mangatoon.mobi';
const LANG = 'en'; // ganti ke 'id' untuk versi Bahasa Indonesia
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    'Referer': 'https://mangatoon.mobi/',
    'Accept-Language': 'en,id;q=0.8',
};

// ---------- Helper ----------

async function fetchText(url) {
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
}

function decodeEntities(str) {
    return str
        .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
        .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&nbsp;/g, ' ');
}

function cleanText(str) {
    if (!str) return '';
    return decodeEntities(str.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function absUrl(u) {
    if (!u) return '';
    u = decodeEntities(u.trim());
    if (u.startsWith('//')) return 'https:' + u;
    if (u.startsWith('http')) return u;
    if (u.startsWith('/')) return BASE + u;
    return BASE + '/' + u;
}

function getAttr(tag, name) {
    const m = tag.match(new RegExp('(?:^|[\\s<])' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i'));
    return m ? m[1].trim() : '';
}

const BAD_IMG = /content_cover_default|\/official\/|\/images\/icon\/|\/images\/contribute\/|logo|appstore|googleplay|office-webgift|bottom_dl|loading\.gif|favicon|cartoon-posters|avatar/i;

function realImg(u) {
    if (!u || u.startsWith('data:')) return '';
    u = absUrl(u);
    return BAD_IMG.test(u) ? '' : u;
}

function imgFromTag(tag) {
    if (!tag) return '';
    const attrs = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'src'];
    for (let i = 0; i < attrs.length; i++) {
        const v = realImg(getAttr(tag, attrs[i]));
        if (v) return v;
    }
    return '';
}

function firstMatch(regex, str, def) {
    const m = str.match(regex);
    return m && m[1] !== undefined ? m[1] : (def === undefined ? '' : def);
}

function titleFromSlug(url) {
    const m = url.match(/\/(?:[a-z]{2})\/([^\/?#]+)\?content_id=/i);
    if (!m) return '';
    return decodeURIComponent(m[1]).replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
}

function contentIdOf(url) {
    return firstMatch(/content_id=(\d+)/i, url);
}

// ---------- Parser daftar ----------

function parseItems(html) {
    const anchorRegex = /<a\b[^>]*href=["']((?:https?:\/\/mangatoon\.mobi)?\/[a-z]{2}\/[^"'?#\/]+\?content_id=\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const map = {};
    const order = [];
    let m;
    while ((m = anchorRegex.exec(html)) !== null) {
        const id = absUrl(m[1]);
        const inner = m[2];
        if (!map[id]) {
            map[id] = { cover: '', heading: '', text: '', alt: '' };
            order.push(id);
        }
        const rec = map[id];

        const imgTag = (inner.match(/<img\b[^>]*>/i) || [''])[0];
        if (imgTag) {
            if (!rec.cover) {
                // cover boleh berasal dari poster kartun
                const raw = getAttr(imgTag, 'data-src') || getAttr(imgTag, 'data-original') || getAttr(imgTag, 'src');
                if (raw && !raw.startsWith('data:') && !/loading\.gif|logo|content_cover_default/i.test(raw)) rec.cover = absUrl(raw);
            }
            const alt = getAttr(imgTag, 'alt');
            if (alt && !/^mangatoon$/i.test(alt) && !rec.alt) rec.alt = cleanText(alt);
        }

        const heading = firstMatch(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i, inner);
        if (heading && !rec.heading) rec.heading = cleanText(heading);

        const text = cleanText(inner);
        // teks pendek tanpa pemisah genre dianggap judul
        if (text && text.length <= 80 && text.indexOf(' / ') === -1 && !rec.text) rec.text = text;
    }

    const list = [];
    for (let i = 0; i < order.length; i++) {
        const id = order[i];
        const rec = map[id];
        const title = rec.heading || rec.text || rec.alt || titleFromSlug(id);
        if (!title) continue;
        list.push({
            id: id,
            title: title,
            cover_url: rec.cover,
            rating: '-',
            views: '-',
        });
    }
    return list;
}

// ---------- Ekstensi ----------

var KonmikExtension = {
    async getList(page, query, filters) {
        page = page || 1;
        let url;
        if (query && query.trim().length > 0) {
            if (page > 1) return { manga_list: [] };
            url = BASE + '/' + LANG + '/search?word=' + encodeURIComponent(query.trim());
        } else {
            const sort = filters && filters.sort === 'new' ? 'new' : 'hot';
            url = BASE + '/' + LANG + '/genre/' + sort + (page > 1 ? '?page=' + page : '');
        }
        let html;
        try {
            html = await fetchText(url);
        } catch (e) {
            return { manga_list: [] };
        }
        return { manga_list: parseItems(html) };
    },

    async getDetail(id) {
        const url = id.startsWith('http') ? id : absUrl(id);
        const html = await fetchText(url);

        const title = cleanText(firstMatch(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html))
            || cleanText(firstMatch(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i, html))
            || 'Tanpa Judul';

        let cover = firstMatch(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i, html)
            || firstMatch(/content=["']([^"']+)["'][^>]*property=["']og:image["']/i, html);
        cover = absUrl(cover);

        let description = decodeEntities(
            firstMatch(/property=["']og:description["'][^>]*content=["']([^"']*)["']/i, html)
        ).replace(/MangaToon got authorization[\s\S]*$/i, '').replace(/\s+/g, ' ').trim();
        if (!description) description = 'Tidak ada deskripsi.';

        const text = cleanText(html);
        let author = 'Unknown';
        const aIdx = text.search(/Author Name:/i);
        if (aIdx !== -1) {
            let rest = text.substring(aIdx).replace(/^Author Name:\s*/i, '');
            const cut = description.substring(0, 15);
            const cIdx = cut ? rest.indexOf(cut) : -1;
            author = (cIdx > 0 ? rest.substring(0, cIdx) : rest.substring(0, 40)).trim() || 'Unknown';
        }
        const status = firstMatch(/\b(on going|ongoing|completed|finished)\b/i, text);

        const genres = [];
        const h1Idx = html.search(/<h1/i);
        const aStart = html.search(/Author Name:/i);
        if (h1Idx !== -1) {
            const region = html.substring(h1Idx, aStart > h1Idx ? aStart : h1Idx + 4000);
            const gRegex = /<a\b[^>]*href=["'][^"']*\/genre\/tags\/\d+["'][^>]*>([\s\S]*?)<\/a>/gi;
            let gm;
            while ((gm = gRegex.exec(region)) !== null) {
                const g = cleanText(gm[1]);
                if (g && genres.indexOf(g) === -1) genres.push(g);
            }
        }

        // Bab (episode)
        const chapters = [];
        const seen = {};
        const epRegex = /<a\b[^>]*href=["']((?:https?:\/\/mangatoon\.mobi)?\/[a-z]{2}\/watch\/\d+\/\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        let em;
        while ((em = epRegex.exec(html)) !== null) {
            const epUrl = absUrl(em[1]);
            if (seen[epUrl]) continue;
            const t = cleanText(em[2]);
            const num = firstMatch(/Episode\s+(\d+(?:\.\d+)?)/i, t) || firstMatch(/^(\d+(?:\.\d+)?)\b/, t);
            if (!num) continue; // lewati tombol "READ EP.1", "Next Episode", dll.
            seen[epUrl] = true;
            chapters.push({
                id: epUrl,
                title: 'Episode ' + num,
                endpoint: epUrl,
                date: firstMatch(/(\d{4}-\d{2}-\d{2})/, t) || '-',
                n: parseFloat(num),
                i: chapters.length,
            });
        }
        // Urutkan: episode paling awal -> terbaru
        chapters.sort(function (a, b) { return a.n - b.n || a.i - b.i; });
        chapters.forEach(function (c) { delete c.n; delete c.i; });

        return {
            title: title,
            cover_url: cover,
            description: description,
            author: author,
            artist: author,
            status: status,
            rating: '-',
            views: '-',
            genres: genres.length ? genres : ['Komik'],
            chapters: chapters,
        };
    },

    async getChapterImages(endpoint) {
        const url = absUrl(endpoint);
        const html = await fetchText(url);
        const images = [];
        const seen = {};
        const push = function (u) {
            u = realImg(u);
            if (u && !seen[u]) {
                seen[u] = true;
                images.push(u);
            }
        };
        const isImageFile = function (u) { return /\.(?:jpe?g|png|webp|avif|gif)(?:\?|$)/i.test(u); };

        // 1) <img> yang sudah berisi URL asli (data-src / src)
        let m;
        const imgRegex = /<img\b[^>]*>/gi;
        while ((m = imgRegex.exec(html)) !== null) {
            const u = imgFromTag(m[0]);
            if (u && isImageFile(u)) push(u);
        }

        // 2) Cadangan: URL gambar di dalam JSON/script halaman
        if (images.length === 0) {
            const raw = /https?:\\?\/\\?\/[^"'\s\\<>]+(?:\\\/[^"'\s\\<>]+)*\.(?:jpe?g|png|webp|avif)/gi;
            while ((m = raw.exec(html)) !== null) push(m[0].replace(/\\\//g, '/').replace(/\\u002F/gi, '/'));
        }

        // 3) Cadangan: endpoint JSON (BELUM DIVERIFIKASI, mungkin berbeda)
        if (images.length === 0) {
            const ids = url.match(/\/watch\/(\d+)\/(\d+)/);
            if (ids) {
                try {
                    const txt = await fetchText(BASE + '/api/cartoons/pictures?id=' + ids[1] + '&episode_id=' + ids[2] + '&_language=' + LANG);
                    const json = JSON.parse(txt);
                    const arr = json.data || json.pictures || json.images || [];
                    for (let i = 0; i < arr.length; i++) {
                        const item = arr[i];
                        push(typeof item === 'string' ? item : (item.url || item.image_url || ''));
                    }
                } catch (e) { /* abaikan */ }
            }
        }
        return images;
    },
};
