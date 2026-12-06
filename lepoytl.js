// ID: ext_lepoytl
// NAME: Lepoy TL
// TYPE: comic
// VERSION: 1.0.0
// COLOR: #8E24AA
// ICON: https://www.google.com/s2/favicons?domain=lepoytl.my.id&sz=64
// REFERER: https://www.lepoytl.my.id/

const BASE = 'https://www.lepoytl.my.id';
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    'Referer': 'https://www.lepoytl.my.id/',
    'Accept-Language': 'id,en;q=0.8',
};
const PAGE_SIZE = 20;

// ---------- Helper ----------

async function fetchText(url) {
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
}

async function fetchFeed(url) {
    const text = await fetchText(url);
    const json = JSON.parse(text);
    return (json.feed && json.feed.entry) || [];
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

function imgUrl(tag) {
    if (!tag) return '';
    let u = getAttr(tag, 'data-src') || getAttr(tag, 'data-lazy-src') || getAttr(tag, 'src');
    if (u.startsWith('data:')) u = '';
    return absUrl(u);
}

function firstMatch(regex, str, def) {
    const m = str.match(regex);
    return m && m[1] !== undefined ? m[1] : (def === undefined ? '' : def);
}

// Perbesar thumbnail Blogger (s72-c, w180, dst.) jadi ukuran layak
function bigCover(u) {
    if (!u) return '';
    return u.replace(/\/(?:s\d+(?:-c)?|w\d+(?:-h\d+)?(?:-[a-z-]+)?)\//, '/w340/');
}

function entryLink(entry) {
    const links = entry.link || [];
    for (let i = 0; i < links.length; i++) {
        if (links[i].rel === 'alternate') return links[i].href;
    }
    return '';
}

function entryCover(entry) {
    const content = (entry.content && entry.content.$t) || (entry.summary && entry.summary.$t) || '';
    const imgTag = (content.match(/<img\b[^>]*>/i) || [''])[0];
    let cover = imgUrl(imgTag);
    if (!cover && entry.media$thumbnail) cover = entry.media$thumbnail.url;
    return bigCover(cover);
}

function looksLikeChapter(text) {
    return /(?:chapter|chap|ch)[\s.\-_]*\d+/i.test(text || '');
}

function chapterNum(text) {
    const m = (text || '').match(/(?:chapter|chap|ch)[\s.\-_]*(\d+(?:[.\-]\d+)?)/i);
    if (!m) return null;
    return parseFloat(m[1].replace('-', '.'));
}

function mapSeriesEntries(entries) {
    const list = [];
    const seen = {};
    for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const title = cleanText(e.title && e.title.$t);
        const href = entryLink(e);
        if (!title || !href || seen[href]) continue;
        if (looksLikeChapter(title)) continue;
        seen[href] = true;
        list.push({
            id: href,
            title: title,
            cover_url: entryCover(e),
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
        const start = (page - 1) * PAGE_SIZE + 1;
        const q = query && query.trim().length > 0 ? '&q=' + encodeURIComponent(query.trim()) : '';
        const paging = '&alt=json&max-results=' + PAGE_SIZE + '&start-index=' + start;

        let entries = [];
        try {
            entries = await fetchFeed(BASE + '/feeds/posts/default/-/Series?' + paging.substring(1) + q);
        } catch (e) { /* lanjut ke cadangan */ }

        let list = mapSeriesEntries(entries);

        if (list.length === 0 && page === 1 && !q) {
            // Cadangan: semua post, buang post bab
            try {
                const all = await fetchFeed(BASE + '/feeds/posts/default?alt=json&max-results=150');
                list = mapSeriesEntries(all);
            } catch (e) { /* abaikan */ }
        }
        return { manga_list: list };
    },

    async getDetail(id) {
        const url = id.startsWith('http') ? id : absUrl(id);
        const html = await fetchText(url);

        let title = cleanText(firstMatch(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html))
            || cleanText(firstMatch(/property=["']og:title["'][^>]*content=["']([^"']+)["']/i, html));
        if (!title) title = 'Tanpa Judul';

        // Cover
        let cover = firstMatch(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i, html)
            || firstMatch(/content=["']([^"']+)["'][^>]*property=["']og:image["']/i, html);
        cover = absUrl(cover).replace(/\/w1200-h630-p-k-no-nu\//, '/w340/');

        // Sinopsis: paragraf setelah <h2> berjudul sama dengan judul seri
        let description = '';
        const h2Regex = /<h2[^>]*>([\s\S]*?)<\/h2>/gi;
        let hm;
        while ((hm = h2Regex.exec(html)) !== null) {
            if (cleanText(hm[1]).toLowerCase() === title.toLowerCase()) {
                const region = html.substring(hm.index + hm[0].length, hm.index + hm[0].length + 6000);
                const paras = [];
                const pRegex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
                let pm;
                while ((pm = pRegex.exec(region)) !== null) {
                    const t = cleanText(pm[1]);
                    if (t) paras.push(t);
                    if (paras.length >= 8) break;
                }
                description = paras.join('\n\n');
                if (!description) description = cleanText(region.split(/<(?:div|ul|section)\b/i)[0]);
                break;
            }
        }
        if (!description) {
            description = decodeEntities(firstMatch(/property=["']og:description["'][^>]*content=["']([^"']*)["']/i, html)).trim();
        }
        if (!description) description = 'Tidak ada deskripsi.';

        // Info (Type, Genre, Author, Artist, Update ...)
        const text = cleanText(html);
        const author = (firstMatch(/Author:\s*(.+?)\s+(?:Artist|Chapter|Published|Tags):/i, text) || 'Unknown').trim();
        const artist = (firstMatch(/Artist:\s*(.+?)\s+(?:Chapter|Published|Tags):/i, text) || author).trim();
        const status = firstMatch(/\b(Ongoing|Completed|Hiatus|Dropped)\b/i, text);
        const rating = firstMatch(/(\d+(?:\.\d+)?)\s*\/\s*10(?:\.0)?/i, text) || '-';

        const genres = [];
        const gStart = html.search(/Genre:/i);
        const gEnd = html.search(/Comments:/i);
        if (gStart !== -1) {
            const gHtml = html.substring(gStart, gEnd > gStart ? gEnd : gStart + 3000);
            const gRegex = /<a\b[^>]*href=["'][^"']*\/search\/label\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
            let gm;
            while ((gm = gRegex.exec(gHtml)) !== null) {
                const g = cleanText(gm[1]);
                if (g && genres.indexOf(g) === -1) genres.push(g);
            }
        }

        // Bab
        let chapters = await this._chaptersFromFeed(title, url);
        if (chapters.length === 0) chapters = this._chaptersFromHtml(html, url);
        if (chapters.length === 0) {
            try {
                const labelHtml = await fetchText(BASE + '/search/label/' + encodeURIComponent(title) + '?max-results=500');
                chapters = this._chaptersFromHtml(labelHtml, url);
            } catch (e) { /* abaikan */ }
        }

        // Urutkan: Bab paling awal -> terbaru
        const decorated = chapters.map(function (c, i) {
            return { c: c, n: chapterNum(c.id) !== null ? chapterNum(c.id) : chapterNum(c.title), i: i };
        });
        const allNumbered = decorated.length > 0 && decorated.every(function (x) { return x.n !== null; });
        let sorted;
        if (allNumbered) {
            decorated.sort(function (a, b) { return a.n - b.n || b.i - a.i; });
            sorted = decorated.map(function (x) { return x.c; });
        } else {
            sorted = chapters.slice().sort(function (a, b) { return a.ts - b.ts; });
        }
        sorted.forEach(function (c) { delete c.ts; });

        return {
            title: title,
            cover_url: cover,
            description: description,
            author: author,
            artist: artist,
            status: status,
            rating: rating,
            views: '-',
            genres: genres.length ? genres : ['Manga'],
            chapters: sorted,
        };
    },

    async getChapterImages(endpoint) {
        const html = await fetchText(absUrl(endpoint));
        const images = [];
        const seen = {};
        const push = function (u) {
            u = absUrl(u);
            if (u && !seen[u]) {
                seen[u] = true;
                images.push(u);
            }
        };
        const isImageFile = function (u) { return /\.(?:jpe?g|png|webp|avif|gif)(?:\?|$)/i.test(u); };

        // 1) <img> dari host galeri / path /images/
        let m;
        const imgRegex = /<img\b[^>]*>/gi;
        while ((m = imgRegex.exec(html)) !== null) {
            const u = imgUrl(m[0]);
            if (u && isImageFile(u) && /galeri-lepoy\.my\.id|\/images\/\d{4}\//i.test(u)) push(u);
        }

        // 2) Cadangan: URL mentah di HTML
        if (images.length === 0) {
            const raw = /https?:\/\/galeri-lepoy\.my\.id\/[^"'\s)<>]+\.(?:jpe?g|png|webp|avif)/gi;
            while ((m = raw.exec(html)) !== null) push(m[0]);
        }

        // 3) Cadangan: semua <img> setelah tombol "Show Chapter List", buang logo
        if (images.length === 0) {
            const idx = html.search(/Show Chapter List/i);
            const area = idx !== -1 ? html.substring(idx) : html;
            const re3 = /<img\b[^>]*>/gi;
            while ((m = re3.exec(area)) !== null) {
                const u = imgUrl(m[0]);
                if (u && isImageFile(u) && !/s909|favicon|logo/i.test(u)) push(u);
            }
        }
        return images;
    },

    // ---------- internal ----------

    async _chaptersFromFeed(seriesTitle, seriesUrl) {
        const chapters = [];
        const seen = {};
        let start = 1;
        for (let loop = 0; loop < 6; loop++) {
            let entries;
            try {
                entries = await fetchFeed(
                    BASE + '/feeds/posts/default/-/' + encodeURIComponent(seriesTitle) +
                    '?alt=json&max-results=500&start-index=' + start
                );
            } catch (e) {
                break;
            }
            for (let i = 0; i < entries.length; i++) {
                const e = entries[i];
                const href = entryLink(e);
                const rawTitle = cleanText(e.title && e.title.$t);
                if (!href || href === seriesUrl || seen[href]) continue;
                if (!looksLikeChapter(rawTitle) && !looksLikeChapter(href)) continue;
                seen[href] = true;

                let label = rawTitle;
                if (label.toLowerCase().indexOf(seriesTitle.toLowerCase()) === 0) {
                    label = label.substring(seriesTitle.length).replace(/^[\s\-:–]+/, '');
                }
                const published = (e.published && e.published.$t) || '';
                chapters.push({
                    id: href,
                    title: label || rawTitle,
                    endpoint: href,
                    date: published ? published.substring(0, 10) : '-',
                    ts: published ? Date.parse(published) || 0 : 0,
                });
            }
            if (entries.length < 500) break;
            start += 500;
        }
        return chapters;
    },

    _chaptersFromHtml(html, seriesUrl) {
        const chapters = [];
        const seen = {};
        const aRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        let m;
        while ((m = aRegex.exec(html)) !== null) {
            const href = absUrl(m[1]);
            if (href === seriesUrl || seen[href]) continue;
            if (!/\/\d{4}\/\d{2}\/[^\/]+\.html$/i.test(href)) continue;
            if (!looksLikeChapter(href)) continue;
            seen[href] = true;
            const t = cleanText(m[2]);
            const num = firstMatch(/chapter[\s.\-_]*(\d+(?:[.\-]\d+)?)/i, href);
            chapters.push({
                id: href,
                title: /chapter|ch\./i.test(t) && t.length < 40 ? t : (num ? 'Chapter ' + num.replace('-', '.') : t || 'Chapter'),
                endpoint: href,
                date: '-',
                ts: 0,
            });
        }
        return chapters;
    },
};
