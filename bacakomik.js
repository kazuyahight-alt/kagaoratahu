// ID: ext_bacakomik
// NAME: BacaKomik
// TYPE: comic
// VERSION: 1.0.0
// COLOR: #1E88E5
// ICON: https://www.google.com/s2/favicons?domain=bacakomik.my&sz=64
// REFERER: https://bacakomik.my/

const BASE = 'https://bacakomik.my';
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    'Referer': 'https://bacakomik.my/',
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

function stripTitlePrefix(t) {
    return cleanText(t).replace(/^Komik\s+/i, '').trim();
}

function normalizeSeriesUrl(id) {
    let url = id.startsWith('http') ? id : BASE + '/komik/' + id.replace(/^\/+|\/+$/g, '') + '/';
    url = url.split('?')[0].split('#')[0];
    if (!url.endsWith('/')) url += '/';
    return url;
}

// "…-chapter-178-2/" -> 178.2
function chapterNumFromUrl(url) {
    const m = (url || '').match(/-chapter-(\d+(?:-\d+)*)\/?$/i);
    if (!m) return null;
    return parseFloat(m[1].replace(/-/g, '.').replace(/\.(\d+)\.(\d+)/, '.$1$2'));
}

function chapterLabelFromUrl(url) {
    const m = (url || '').match(/-chapter-(\d+(?:-\d+)*)\/?$/i);
    return m ? 'Chapter ' + m[1].replace(/-/g, '.') : '';
}

// ---------- Parser daftar komik ----------

function parseItems(html) {
    // Kumpulkan semua anchor ke /komik/<slug>/ lalu gabungkan per URL
    const anchorRegex = /<a\b[^>]*href=["']((?:https?:\/\/bacakomik\.my)?\/komik\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const map = {};
    const order = [];
    let m;
    while ((m = anchorRegex.exec(html)) !== null) {
        const tag = m[0].substring(0, m[0].indexOf('>') + 1);
        const inner = m[2];
        const id = absUrl(m[1]);
        if (!map[id]) {
            map[id] = { cover: '', titleKomik: '', titleOther: '', rating: '', score: '' };
            order.push(id);
        }
        const rec = map[id];

        const imgTag = (inner.match(/<img\b[^>]*>/i) || [''])[0];
        if (imgTag && !rec.cover) rec.cover = imgUrl(imgTag);

        const titleAttr = getAttr(tag, 'title') || getAttr(imgTag, 'title');
        const altAttr = getAttr(imgTag, 'alt');
        const cand = titleAttr || altAttr;
        if (cand) {
            if (/^Komik\s+/i.test(cand)) { if (!rec.titleKomik) rec.titleKomik = stripTitlePrefix(cand); }
            else if (!rec.titleOther) rec.titleOther = cleanText(cand);
        }

        const heading = firstMatch(/<h[2-5][^>]*>([\s\S]*?)<\/h[2-5]>/i, inner);
        if (heading && !rec.titleOther) rec.titleOther = cleanText(heading);
    }

    const list = [];
    for (let i = 0; i < order.length; i++) {
        const id = order[i];
        const rec = map[id];
        // Abaikan tautan tanpa cover (menu/sidebar tanpa gambar)
        if (!rec.cover) continue;
        let title = rec.titleKomik || rec.titleOther;
        if (!title) {
            const slug = id.replace(/\/$/, '').split('/').pop();
            title = decodeURIComponent(slug).replace(/-/g, ' ');
        }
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
            const q = encodeURIComponent(query.trim());
            url = page > 1 ? BASE + '/page/' + page + '/?s=' + q : BASE + '/?s=' + q;
        } else {
            const popular = filters && filters.sort === 'popular';
            const path = popular ? '/komik-populer/' : '/komik-terbaru/';
            url = page > 1 ? BASE + path + 'page/' + page + '/' : BASE + path;
        }

        let html;
        try {
            html = await fetchHtml(url);
        } catch (e) {
            return { manga_list: [] }; // halaman di luar jangkauan (404)
        }
        return { manga_list: parseItems(html) };
    },

    async getDetail(id) {
        const url = normalizeSeriesUrl(id);
        const html = await fetchHtml(url);

        // Judul
        let title = stripTitlePrefix(firstMatch(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html));
        if (!title) title = stripTitlePrefix(firstMatch(/<title>([\s\S]*?)<\/title>/i, html).replace(/\s*-\s*BacaKomik.*$/i, ''));
        if (!title) title = 'Tanpa Judul';

        // Cover
        let cover = firstMatch(/property=["']og:image["'][^>]*content=["']([^"']+)["']/i, html)
            || firstMatch(/content=["']([^"']+)["'][^>]*property=["']og:image["']/i, html);
        cover = absUrl(cover);
        if (!cover) {
            const imgTag = (html.match(/<img\b[^>]*wp-content\/uploads[^>]*>/i) || [''])[0];
            cover = imgUrl(imgTag);
        }

        // Blok info (Judul Alternatif ... Sinopsis)
        const infoStart = html.search(/Judul Alternatif/i);
        const synIdx = html.search(/<h2[^>]*>\s*Sinopsis/i);
        let infoHtml = '';
        if (infoStart !== -1) {
            const end = synIdx > infoStart ? synIdx : infoStart + 4000;
            infoHtml = html.substring(infoStart, end);
        }
        const info = cleanText(infoHtml);

        const author = (firstMatch(/Author:\s*(.+?)\s+(?:Artis|Rilis|Serialisasi|Jumlah Pembaca):/i, info) || 'Unknown').trim();
        const artist = (firstMatch(/Artis:\s*(.+?)\s+(?:Rilis|Serialisasi|Jumlah Pembaca):/i, info) || author).trim();
        const status = firstMatch(/Status:\s*(\S+)/i, info);
        const views = firstMatch(/Jumlah Pembaca:\s*(.+?)\s*(?:orang|$)/i, info) || '-';

        // Genre
        const genres = [];
        const gRegex = /<a\b[^>]*href=["'][^"']*\/genres\/[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
        let gm;
        const genreSource = infoHtml || html;
        while ((gm = gRegex.exec(genreSource)) !== null) {
            const g = cleanText(gm[1]);
            if (g && genres.indexOf(g) === -1) genres.push(g);
        }

        // Sinopsis
        let descHtml = firstMatch(/<h2[^>]*>\s*Sinopsis[\s\S]*?<\/h2>\s*(?:<div[^>]*>\s*)*<p[^>]*>([\s\S]*?)<\/p>/i, html);
        descHtml = descHtml.replace(/<br\s*\/?>/gi, '\n');
        let description = decodeEntities(descHtml.replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim();
        if (!description) {
            description = decodeEntities(firstMatch(/property=["']og:description["'][^>]*content=["']([^"']+)["']/i, html)).trim();
        }
        if (!description) description = 'Tidak ada deskripsi.';

        const rating = firstMatch(/itemprop=["']ratingValue["'][^>]*>\s*([\d.]+)/i, html)
            || firstMatch(/class=["'][^"']*\b(?:rating|score)\b[^"']*["'][^>]*>\s*(?:<[^>]+>\s*)*([\d]{1,2}(?:\.\d+)?)\s*</i, html)
            || '-';

        // Bab
        const chapters = this._parseChapters(html);

        // Urutkan: Bab paling awal -> terbaru
        const decorated = chapters.map(function (c, i) {
            return { c: c, n: chapterNumFromUrl(c.id), i: i };
        });
        const allNumbered = decorated.length > 0 && decorated.every(function (x) { return x.n !== null; });
        let sorted;
        if (allNumbered) {
            decorated.sort(function (a, b) { return a.n - b.n || b.i - a.i; });
            sorted = decorated.map(function (x) { return x.c; });
        } else {
            sorted = chapters.slice().reverse(); // situs menampilkan terbaru di atas
        }

        return {
            title: title,
            cover_url: cover,
            description: description,
            author: author,
            artist: artist,
            status: status || '',
            rating: rating,
            views: views,
            genres: genres.length ? genres : ['Komik'],
            chapters: sorted,
        };
    },

    async getChapterImages(endpoint) {
        const html = await fetchHtml(absUrl(endpoint));
        const images = [];
        const seen = {};
        const push = function (u) {
            u = absUrl(u);
            if (u && !seen[u]) {
                seen[u] = true;
                images.push(u);
            }
        };

        // 1) Semua <img> di area pembaca / yang berasal dari path /media/…
        const imgRegex = /<img\b[^>]*>/gi;
        let m;
        while ((m = imgRegex.exec(html)) !== null) {
            const u = imgUrl(m[0]);
            if (u && /\/media\/[^\s"']+\.(?:webp|jpe?g|png|avif)/i.test(u)) push(u);
        }

        // 2) Cadangan: container pembaca
        if (images.length === 0) {
            const startIdx = html.search(/id=["'](?:chimg-auh|readerarea)["']/i);
            if (startIdx !== -1) {
                const area = html.substring(startIdx, startIdx + 400000);
                const re2 = /<img\b[^>]*>/gi;
                while ((m = re2.exec(area)) !== null) {
                    const u = imgUrl(m[0]);
                    if (u && /\.(?:webp|jpe?g|png|avif)(?:\?|$)/i.test(u) && !/\/wp-content\//i.test(u)) push(u);
                }
            }
        }

        // 3) Cadangan: JSON "images":[...] (tema ts_reader)
        if (images.length === 0) {
            const arr = firstMatch(/"images"\s*:\s*\[([^\]]+)\]/i, html);
            const re3 = /"([^"]+)"/g;
            while ((m = re3.exec(arr)) !== null) push(m[1].replace(/\\\//g, '/'));
        }

        return images;
    },

    // ---------- internal ----------

    _parseChapters(html) {
        const chapters = [];
        const seen = {};
        const isChapterUrl = function (u) { return /\/[^\/]*-chapter-[^\/]*\/?$/i.test(u); };

        const add = function (href, text, dateText) {
            const id = absUrl(href);
            if (!isChapterUrl(id) || seen[id]) return;
            seen[id] = true;
            const label = chapterLabelFromUrl(id) || cleanText(text) || 'Chapter';
            chapters.push({ id: id, title: label, endpoint: id, date: dateText || '-' });
        };

        // Pendekatan utama: per <li> yang berisi tautan bab
        const liRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
        let m;
        while ((m = liRegex.exec(html)) !== null) {
            const a = m[1].match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
            if (!a || !isChapterUrl(absUrl(a[1]))) continue;
            const date = cleanText(
                firstMatch(/class=["'][^"']*(?:chapterdate|dt|date)[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|a|div)>/i, m[1])
            ) || firstMatch(/(\d+\s+\S+\s+yang lalu)/i, cleanText(m[1]));
            add(a[1], a[2], date);
        }

        // Cadangan: semua anchor yang mengarah ke bab
        if (chapters.length === 0) {
            const aRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
            while ((m = aRegex.exec(html)) !== null) add(m[1], m[2], '');
        }
        return chapters;
    },
};
