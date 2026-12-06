// ID: ext_klikmanga
// NAME: KlikManga
// TYPE: comic
// VERSION: 1.0.0
// COLOR: #E53935
// ICON: https://www.google.com/s2/favicons?domain=klikmanga.org&sz=64
// REFERER: https://klikmanga.org/

const BASE = 'https://klikmanga.org';
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    'Referer': 'https://klikmanga.org/',
    'Accept-Language': 'id,en;q=0.8',
};

// ---------- Helper ----------

async function fetchHtml(url) {
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
}

async function postForm(url, body) {
    const res = await fetch(url, {
        method: 'POST',
        headers: Object.assign({}, HEADERS, {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
        }),
        body: body,
    });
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
    u = u.trim();
    if (u.startsWith('//')) return 'https:' + u;
    if (u.startsWith('http')) return u;
    if (u.startsWith('/')) return BASE + u;
    return BASE + '/' + u;
}

function getAttr(tag, name) {
    const m = tag.match(new RegExp('\\b' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i'));
    return m ? m[1].trim() : '';
}

function imgUrl(tag) {
    let u = getAttr(tag, 'data-src') || getAttr(tag, 'data-lazy-src') || getAttr(tag, 'data-cfsrc') || getAttr(tag, 'src');
    if (u.startsWith('data:')) u = '';
    return absUrl(u);
}

function firstMatch(regex, str, def) {
    const m = str.match(regex);
    return m && m[1] !== undefined ? m[1] : (def === undefined ? '' : def);
}

function normalizeSeriesUrl(slug) {
    let url = slug.startsWith('http') ? slug : BASE + '/manga/' + slug.replace(/^\/+|\/+$/g, '') + '/';
    if (!url.endsWith('/')) url += '/';
    return url.split('?')[0];
}

function chapterNumber(title, url) {
    const m = (title || '').match(/(\d+(?:[.,]\d+)?)/) || (url || '').match(/chapter-(\d+(?:[-.]\d+)?)/i);
    if (!m) return null;
    return parseFloat(m[1].replace(',', '.').replace('-', '.'));
}

// ---------- Parser daftar komik ----------

function parseItems(html) {
    const marker = /<div[^>]+class="[^"]*\b(?:page-item-detail|c-tabs-item__content)\b/g;
    const positions = [];
    let m;
    while ((m = marker.exec(html)) !== null) positions.push(m.index);

    const list = [];
    const seen = {};
    for (let i = 0; i < positions.length; i++) {
        const end = i + 1 < positions.length ? positions[i + 1] : positions[i] + 6000;
        const block = html.substring(positions[i], end);

        const a = block.match(/<h[345][^>]*>\s*(?:<span[^>]*>[\s\S]*?<\/span>\s*)?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
            || block.match(/<a[^>]*href="([^"]*\/manga\/[^"]+)"[^>]*title="([^"]+)"/i);
        if (!a) continue;

        const id = absUrl(a[1]);
        if (seen[id]) continue;
        seen[id] = true;

        let title = cleanText(a[2]);
        const imgTag = firstMatch(/<img[^>]*>/i, block, '');
        // firstMatch memakai grup 1; ambil seluruh tag secara langsung
        const imgFull = (block.match(/<img[^>]*>/i) || [''])[0];

        const latest = cleanText(firstMatch(/class="chapter font-meta"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/i, block));
        const rating = cleanText(
            firstMatch(/class="score font-meta total_votes"[^>]*>([^<]+)</i, block) ||
            firstMatch(/class="post-total-rating[\s\S]*?<span[^>]*class="score[^"]*"[^>]*>([^<]+)</i, block)
        );

        list.push({
            id: id,
            title: title,
            cover_url: imgUrl(imgFull || imgTag),
            latest_chapter: latest,
            rating: rating || '-',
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
            url = page > 1
                ? BASE + '/page/' + page + '/?s=' + q + '&post_type=wp-manga'
                : BASE + '/?s=' + q + '&post_type=wp-manga';
        } else {
            const sort = filters && filters.sort === 'popular' ? 'views' : 'latest';
            url = page > 1
                ? BASE + '/manga/page/' + page + '/?m_orderby=' + sort
                : BASE + '/manga/?m_orderby=' + sort;
        }

        let html;
        try {
            html = await fetchHtml(url);
        } catch (e) {
            // Halaman di luar jangkauan biasanya 404 -> daftar kosong
            return { manga_list: [] };
        }
        return { manga_list: parseItems(html) };
    },

    async getDetail(slug) {
        const url = normalizeSeriesUrl(slug);
        const html = await fetchHtml(url);

        // Judul (buang badge HOT/NEW)
        let titleRaw = firstMatch(/<div class="post-title"[^>]*>\s*<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i, html)
            || firstMatch(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html);
        titleRaw = titleRaw.replace(/<span[^>]*class="[^"]*manga-title-badges[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '');
        let title = cleanText(titleRaw) || 'Tanpa Judul';

        // Cover
        let cover = '';
        const summaryImg = html.match(/<div class="summary_image"[^>]*>[\s\S]*?(<img[^>]*>)/i);
        if (summaryImg) cover = imgUrl(summaryImg[1]);
        if (!cover) {
            cover = firstMatch(/property="og:image"[^>]*content="([^"]+)"/i, html)
                || firstMatch(/content="([^"]+)"[^>]*property="og:image"/i, html);
            cover = absUrl(cover);
        }

        // Sinopsis
        let descHtml = firstMatch(/<div class="summary__content[^"]*"[^>]*>([\s\S]*?)<\/div>/i, html)
            || firstMatch(/<div class="description-summary"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i, html);
        descHtml = descHtml.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n');
        let description = decodeEntities(descHtml.replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
        if (!description) description = 'Tidak ada deskripsi.';

        // Author, artist, genre
        const author = cleanText(firstMatch(/class="author-content"[^>]*>([\s\S]*?)<\/div>/i, html)) || 'Unknown';
        const artist = cleanText(firstMatch(/class="artist-content"[^>]*>([\s\S]*?)<\/div>/i, html)) || author;
        const genres = [];
        const genreBlock = firstMatch(/class="genres-content"[^>]*>([\s\S]*?)<\/div>/i, html);
        const gRegex = /<a[^>]*>([\s\S]*?)<\/a>/gi;
        let gm;
        while ((gm = gRegex.exec(genreBlock)) !== null) {
            const g = cleanText(gm[1]);
            if (g && genres.indexOf(g) === -1) genres.push(g);
        }

        const rating = cleanText(firstMatch(/id="averagerating"[^>]*>([^<]+)</i, html)) || '-';

        // Bab
        let chapters = this._parseChapters(html);

        if (chapters.length === 0) {
            // Fallback 1: endpoint AJAX baru Madara
            try {
                const ajaxHtml = await postForm(url + 'ajax/chapters/', '');
                chapters = this._parseChapters(ajaxHtml);
            } catch (e) { /* lanjut */ }
        }
        if (chapters.length === 0) {
            // Fallback 2: admin-ajax.php lama
            const postId = firstMatch(/(?:data-post|data-id)=["'](\d+)["']/i, html)
                || firstMatch(/manga_id["']?\s*[:=]\s*["']?(\d+)/i, html)
                || firstMatch(/\bpostid-(\d+)/i, html);
            if (postId) {
                try {
                    const ajaxHtml = await postForm(BASE + '/wp-admin/admin-ajax.php', 'action=manga_get_chapters&manga=' + postId);
                    chapters = this._parseChapters(ajaxHtml);
                } catch (e) { /* abaikan */ }
            }
        }

        // Urutkan: Bab paling awal -> terbaru
        const withNum = chapters.map(function (c, i) {
            return { c: c, n: chapterNumber(c.title, c.id), i: i };
        });
        const allNumbered = withNum.length > 0 && withNum.every(function (x) { return x.n !== null; });
        if (allNumbered) {
            withNum.sort(function (a, b) { return a.n - b.n || b.i - a.i; });
            chapters = withNum.map(function (x) { return x.c; });
        } else {
            chapters = chapters.slice().reverse(); // situs menampilkan terbaru di atas
        }

        return {
            title: title,
            cover_url: cover,
            description: description,
            author: author,
            artist: artist,
            rating: rating,
            views: '-',
            genres: genres.length ? genres : ['Manga'],
            chapters: chapters,
        };
    },

    async getChapterImages(endpoint) {
        const base = absUrl(endpoint);
        const listUrl = base.indexOf('style=') === -1
            ? base + (base.indexOf('?') === -1 ? '?style=list' : '&style=list')
            : base;

        let images = this._extractImages(await fetchHtml(listUrl));
        if (images.length === 0 && listUrl !== base) {
            images = this._extractImages(await fetchHtml(base));
        }
        return images;
    },

    // ---------- internal ----------

    _parseChapters(html) {
        const chapters = [];
        const seen = {};
        const liRegex = /<li[^>]*class="[^"]*wp-manga-chapter[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
        let m;
        while ((m = liRegex.exec(html)) !== null) {
            const a = m[1].match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
            if (!a) continue;
            const id = absUrl(a[1]);
            if (seen[id]) continue;
            seen[id] = true;
            const date = cleanText(firstMatch(/chapter-release-date[^>]*>([\s\S]*?)<\/span>/i, m[1]));
            chapters.push({
                id: id,
                title: cleanText(a[2]) || 'Chapter',
                endpoint: id,
                date: date || '-',
            });
        }
        return chapters;
    },

    _extractImages(html) {
        const images = [];
        const seen = {};
        const push = function (tag) {
            const u = imgUrl(tag);
            if (u && !seen[u]) {
                seen[u] = true;
                images.push(u);
            }
        };

        const imgRegex = /<img[^>]*class="[^"]*wp-manga-chapter-img[^"]*"[^>]*>/gi;
        let m;
        while ((m = imgRegex.exec(html)) !== null) push(m[0]);

        if (images.length === 0) {
            const area = firstMatch(/<div class="reading-content"[^>]*>([\s\S]*?)<\/div>\s*(?:<div class="(?:c-select-bottom|entry-footer|code-block)|<\/div>|$)/i, html, '');
            const anyImg = /<img[^>]*>/gi;
            while ((m = anyImg.exec(area || html)) !== null) {
                if (/\/(wp-content\/uploads|WP-manga)\//i.test(m[0])) push(m[0]);
            }
        }
        return images;
    },
};
