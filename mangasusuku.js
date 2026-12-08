// ID: ext_mangasusuku
// NAME: Mangasusu
// TYPE: comic
// VERSION: 1.0.0
// COLOR: #3367D6
// ICON: https://www.google.com/s2/favicons?domain=mangasusuku.com&sz=64
// REFERER: https://mangasusuku.com/

const BASE = 'https://mangasusuku.com';
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    'Referer': 'https://mangasusuku.com/',
    'Accept-Language': 'id,en;q=0.8',
};

// ---------- Helper ----------

async function fetchHtml(url) {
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

function imgUrl(tag) {
    if (!tag) return '';
    let u = getAttr(tag, 'data-src') || getAttr(tag, 'data-lazy-src') || getAttr(tag, 'data-cfsrc') || getAttr(tag, 'src');
    if (u.startsWith('data:')) u = '';
    return absUrl(u);
}

function firstMatch(regex, str, def) {
    const m = str.match(regex);
    return m && m[1] !== undefined ? m[1] : (def === undefined ? '' : def);
}

function normalizeSeriesUrl(id) {
    let url = id.startsWith('http') ? id : BASE + '/komik/' + id.replace(/^\/+|\/+$/g, '') + '/';
    url = url.split('?')[0].split('#')[0];
    if (!url.endsWith('/')) url += '/';
    return url;
}

// "...-chapter-12-5/" -> 12.5
function chapterNumFromUrl(url) {
    const m = (url || '').match(/-chapter-(\d+(?:-\d+)?)(?:-[a-z]+)*\/?$/i);
    if (!m) return null;
    return parseFloat(m[1].replace('-', '.'));
}

function isChapterUrl(u) {
    return /^https?:\/\/mangasusuku\.com\/[^\/]+-chapter-[^\/]+\/?$/i.test(u);
}

// ---------- Parser daftar ----------

function parseItems(html) {
    const anchorRegex = /<a\b[^>]*href=["']((?:https?:\/\/mangasusuku\.com)?\/komik\/[^"'#?\/]+\/?)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const map = {};
    const order = [];
    let m;
    while ((m = anchorRegex.exec(html)) !== null) {
        const tag = m[0].substring(0, m[0].indexOf('>') + 1);
        const inner = m[2];
        const id = absUrl(m[1]);
        if (!map[id]) {
            map[id] = { cover: '', title: '', rating: '' };
            order.push(id);
        }
        const rec = map[id];

        const imgTag = (inner.match(/<img\b[^>]*>/i) || [''])[0];
        if (imgTag && !rec.cover) rec.cover = imgUrl(imgTag);

        const t = getAttr(tag, 'title') || getAttr(imgTag, 'title') || getAttr(imgTag, 'alt');
        if (t && !rec.title) rec.title = cleanText(t);

        if (!rec.rating) {
            rec.rating = firstMatch(/class=["'][^"']*numscore[^"']*["'][^>]*>\s*([\d.]+)/i, inner)
                || firstMatch(/(?:^|\s)(\d{1,2}(?:\.\d)?)\s*(?:Manhwa|Manga|Manhua|Doujin)?\s*(?:Color)?\s*$/i, cleanText(inner));
        }
    }

    const list = [];
    for (let i = 0; i < order.length; i++) {
        const id = order[i];
        const rec = map[id];
        if (!rec.cover) continue; // buang tautan teks (menu/sidebar tanpa gambar)
        let title = rec.title;
        if (!title) {
            const slug = id.replace(/\/$/, '').split('/').pop();
            title = decodeURIComponent(slug).replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
        }
        list.push({
            id: id,
            title: title,
            cover_url: rec.cover,
            rating: rec.rating || '-',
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
            const q = encodeURIComponent(query.trim());
            url = page > 1 ? BASE + '/page/' + page + '/?s=' + q : BASE + '/?s=' + q;
        } else {
            const order = filters && filters.sort === 'popular' ? 'popular' : 'update';
            url = BASE + '/komik/?page=' + page + '&order=' + order;
        }
        let html;
        try {
            html = await fetchHtml(url);
        } catch (e) {
            return { manga_list: [] };
        }
        return { manga_list: parseItems(html) };
    },

    async getDetail(id) {
        const url = normalizeSeriesUrl(id);
        const html = await fetchHtml(url);

        const title = cleanText(firstMatch(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html))
            || cleanText(firstMatch(/<title>([\s\S]*?)<\/title>/i, html).replace(/\s*\|\s*Mangasusu.*$/i, ''))
            || 'Tanpa Judul';

        let cover = firstMatch(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i, html)
            || firstMatch(/content=["']([^"']+)["'][^>]*property=["']og:image["']/i, html);
        cover = absUrl(cover);

        // Sinopsis (og:description dipotong oleh situs, jadi ambil dari konten)
        let descHtml = firstMatch(/<div[^>]*class=["'][^"']*entry-content[^"']*["'][^>]*>([\s\S]*?)<\/div>/i, html);
        descHtml = descHtml.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n');
        let description = decodeEntities(descHtml.replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
        if (!description) {
            description = decodeEntities(firstMatch(/property=["']og:description["'][^>]*content=["']([^"']*)["']/i, html)).trim();
        }
        if (!description) description = 'Tidak ada deskripsi.';

        // Tabel info
        const row = function (label) {
            const re = new RegExp('<t[dh][^>]*>\\s*(?:<b>)?\\s*' + label + '\\s*(?:</b>)?\\s*</t[dh]>\\s*<t[dh][^>]*>([\\s\\S]*?)</t[dh]>', 'i');
            return cleanText(firstMatch(re, html));
        };
        const author = row('Author') || 'Unknown';
        const artist = row('Artist') || author;
        const status = row('Status');
        const type = row('Type');

        // Genre
        const genres = [];
        let gStart = html.search(/seriestugenre/i);
        if (gStart === -1) gStart = html.search(/Updated On/i);
        if (gStart !== -1) {
            const region = html.substring(gStart, gStart + 2500);
            const gRegex = /<a\b[^>]*href=["'][^"']*\/genres\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
            let gm;
            while ((gm = gRegex.exec(region)) !== null) {
                const g = cleanText(gm[1]);
                if (g && genres.indexOf(g) === -1) genres.push(g);
            }
        }
        if (genres.length === 0 && type) genres.push(type);

        const rating = firstMatch(/itemprop=["']ratingValue["'][^>]*>\s*([\d.]+)/i, html)
            || firstMatch(/class=["'][^"']*num["'][^>]*>\s*([\d.]+)\s*</i, html) || '-';

        // Bab
        const chapters = [];
        const seen = {};
        const startIdx = html.search(/id=["']chapterlist["']/i);
        const area = startIdx !== -1 ? html.substring(startIdx) : html;
        const aRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        let am;
        while ((am = aRegex.exec(area)) !== null) {
            const href = absUrl(am[1]);
            if (!isChapterUrl(href) || seen[href]) continue;
            const num = chapterNumFromUrl(href);
            if (num === null) continue;
            seen[href] = true;
            const text = cleanText(am[2]);
            const label = firstMatch(/(Chapter\s*\d+(?:[.\-]\d+)?)/i, text) || 'Chapter ' + String(num);
            chapters.push({
                id: href,
                title: label,
                endpoint: href,
                date: firstMatch(/([A-Z][a-z]+ \d{1,2}, \d{4})/, text) || '-',
                n: num,
                i: chapters.length,
            });
        }
        // Urutkan: bab paling awal -> terbaru
        chapters.sort(function (a, b) { return a.n - b.n || b.i - a.i; });
        chapters.forEach(function (c) { delete c.n; delete c.i; });

        return {
            title: title,
            cover_url: cover,
            description: description,
            author: author,
            artist: artist,
            status: status,
            rating: rating,
            views: '-',
            genres: genres.length ? genres : ['Komik'],
            chapters: chapters,
        };
    },

    async getChapterImages(endpoint) {
        const html = await fetchHtml(absUrl(endpoint));
        const images = [];
        const seen = {};
        const AD = /cdnfgo\.xyz|cdnasu\.xyz|readerarea\.svg|\/wp-content\/(?:themes|uploads\/20\d\d\/\d\d\/(?:logo))|logo|banner|\.gif(?:\?|$)/i;
        const push = function (u) {
            u = absUrl(u);
            if (u && !seen[u] && !AD.test(u) && /\.(?:jpe?g|png|webp|avif)(?:\?|$)/i.test(u)) {
                seen[u] = true;
                images.push(u);
            }
        };

        // 1) <img> dengan path /uploads/manga-images/ (host CDN gambar)
        let m;
        const imgRegex = /<img\b[^>]*>/gi;
        while ((m = imgRegex.exec(html)) !== null) {
            const u = imgUrl(m[0]);
            if (/\/manga-images\/|\/uploads\/manga/i.test(u)) push(u);
        }

        // 2) Cadangan: JSON ts_reader.run({... "images":[...]})
        if (images.length === 0) {
            const arr = firstMatch(/"images"\s*:\s*\[([^\]]+)\]/i, html);
            const re2 = /"([^"]+)"/g;
            while ((m = re2.exec(arr)) !== null) push(m[1].replace(/\\\//g, '/'));
        }

        // 3) Cadangan: semua <img> di luar domain situs sendiri
        if (images.length === 0) {
            const re3 = /<img\b[^>]*>/gi;
            while ((m = re3.exec(html)) !== null) {
                const u = imgUrl(m[0]);
                if (u && u.indexOf('mangasusuku.com') === -1) push(u);
            }
        }
        return images;
    },
};
