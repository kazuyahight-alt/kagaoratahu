// ID: ext_mangasusuku
// NAME: Mangasusu
// TYPE: comic
// VERSION: 1.0.0
// COLOR: #E53935
// ICON: https://www.google.com/s2/favicons?domain=mangasusuku.com&sz=64
// REFERER: https://mangasusuku.com/

const BASE_URL = 'https://mangasusuku.com';

const DEFAULT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Referer': BASE_URL + '/',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'
};

async function fetchHtml(url) {
  const response = await fetch(url, {
    method: 'GET',
    headers: DEFAULT_HEADERS
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} saat mengambil ${url}`);
  }
  return await response.text();
}

function cleanText(str) {
  if (!str) return '';
  return String(str)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUrl(url) {
  if (!url) return '';
  const trimmed = String(url).trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed || trimmed.startsWith('data:image')) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('//')) return 'https:' + trimmed;
  if (trimmed.startsWith('/')) return BASE_URL + trimmed;
  return `${BASE_URL}/${trimmed}`;
}

function extractImageUrlFromTag(tagHtml) {
  if (!tagHtml) return '';
  const attrs = ['data-src', 'data-lazy-src', 'data-original', 'data-url', 'src'];
  for (const attr of attrs) {
    const regex = new RegExp(`${attr}\\s*=\\s*["']([^"']+)["']`, 'i');
    const match = tagHtml.match(regex);
    if (match && match[1]) {
      const normalized = normalizeUrl(match[1]);
      if (normalized) return normalized;
    }
  }
  return '';
}

function extractChapterNumber(title) {
  const cleaned = cleanText(title);
  const match =
    cleaned.match(/(?:chapter|ch\.?|bab|episode|ep\.?)\s*[-:#]?\s*(\d+(?:\.\d+)?)/i) ||
    cleaned.match(/\b(\d+(?:\.\d+)?)\b/);
  return match ? parseFloat(match[1]) : Number.POSITIVE_INFINITY;
}

function sortChaptersAscending(chapters) {
  return chapters.slice().sort((a, b) => {
    const numA = extractChapterNumber(`${a.title || ''} ${a.endpoint || ''} ${a.id || ''}`);
    const numB = extractChapterNumber(`${b.title || ''} ${b.endpoint || ''} ${b.id || ''}`);
    if (numA !== numB) return numA - numB;
    return String(a.title || '').localeCompare(String(b.title || ''));
  });
}

function buildListUrl(page, query, filters) {
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  if (query && String(query).trim().length > 0) {
    const q = encodeURIComponent(String(query).trim());
    return safePage > 1 ? `${BASE_URL}/page/${safePage}/?s=${q}` : `${BASE_URL}/?s=${q}`;
  }

  const sort = filters && filters.sort ? String(filters.sort).toLowerCase() : 'latest';
  if (sort === 'popular') {
    return safePage > 1
      ? `${BASE_URL}/manga/page/${safePage}/?orderby=popular`
      : `${BASE_URL}/manga/?orderby=popular`;
  }
  return safePage > 1
    ? `${BASE_URL}/manga/page/${safePage}/?orderby=update`
    : `${BASE_URL}/manga/?orderby=update`;
}

function parseMangaCards(html) {
  const items = [];
  const seen = new Set();

  // Pola kartu umum pada situs komik WordPress / Manga theme
  const cardRegex = /<(?:article|div)[^>]*class=["'][^"']*(?:bsx|utao|listupd|item|box|post)[^"']*["'][^>]*>([\s\S]*?)<\/(?:article|div)>/gi;
  let cardMatch;

  while ((cardMatch = cardRegex.exec(html)) !== null) {
    const block = cardMatch[1];
    const linkMatch = block.match(/<a[^>]+href=["']([^"']+)["'][^>]*(?:title=["']([^"']*)["'])?[^>]*>/i);
    if (!linkMatch) continue;

    const href = normalizeUrl(linkMatch[1]);
    if (!href || href === BASE_URL || href === BASE_URL + '/') continue;
    if (seen.has(href)) continue;

    const imgTagMatch = block.match(/<img[^>]*>/i);
    const coverUrl = imgTagMatch ? extractImageUrlFromTag(imgTagMatch[0]) : '';

    let rawTitle = linkMatch[2] || '';
    if (!rawTitle) {
      const titleMatch =
        block.match(/<div[^>]*class=["'][^"']*tt["'][^>]*>([\s\S]*?)<\/div>/i) ||
        block.match(/<h[234][^>]*>([\s\S]*?)<\/h[234]>/i) ||
        (imgTagMatch ? imgTagMatch[0].match(/alt=["']([^"']+)["']/i) : null);
      if (titleMatch) rawTitle = titleMatch[1];
    }

    const title = cleanText(rawTitle);
    if (!title) continue;

    const latestMatch =
      block.match(/(?:class=["'][^"']*epxs[^"']*["'][^>]*>|<a[^>]*href=["'][^"']*(?:chapter|ch|bab)[^"']*["'][^>]*>)([\s\S]*?)<\//i);
    const latestChapter = latestMatch ? cleanText(latestMatch[1]) : '';

    const ratingMatch = block.match(/class=["'][^"']*(?:numscore|rating)[^"']*["'][^>]*>([^<]+)</i);
    const rating = ratingMatch ? cleanText(ratingMatch[1]) : '';

    seen.add(href);
    items.push({
      id: href,
      title: title,
      cover_url: coverUrl,
      latest_chapter: latestChapter,
      rating: rating,
      views: ''
    });
  }

  // Fallback jika struktur kartu berbeda (mengambil tautan komik & thumbnail)
  if (items.length === 0) {
    const anchorRegex = /<a[^>]+href=["'](https?:\/\/[^"']*mangasusuku\.com\/(?:manga|komik|series)\/[^"']+\/?)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let aMatch;
    while ((aMatch = anchorRegex.exec(html)) !== null) {
      const href = normalizeUrl(aMatch[1]);
      if (!href || seen.has(href)) continue;

      const inner = aMatch[2];
      const imgMatch = inner.match(/<img[^>]*>/i);
      const titleAttr = inner.match(/title=["']([^"']+)["']/i) || (imgMatch ? imgMatch[0].match(/alt=["']([^"']+)["']/i) : null);
      const title = cleanText(titleAttr ? titleAttr[1] : inner);
      if (!title || title.length < 2) continue;

      seen.add(href);
      items.push({
        id: href,
        title: title,
        cover_url: imgMatch ? extractImageUrlFromTag(imgMatch[0]) : '',
        latest_chapter: '',
        rating: '',
        views: ''
      });
    }
  }

  return items;
}

function parseChaptersFromDetail(html) {
  const chapters = [];
  const seenUrls = new Set();

  const chapterListMatch =
    html.match(/<(?:ul|div)[^>]+id=["']chapterlist["'][^>]*>([\s\S]*?)<\/(?:ul|div)>/i) ||
    html.match(/<(?:ul|div)[^>]+class=["'][^"']*chapterlist[^"']*["'][^>]*>([\s\S]*?)<\/(?:ul|div)>/i);

  const scopeHtml = chapterListMatch ? chapterListMatch[1] : html;

  const liRegex = /<li[^>]*>([\s\S]*?)<\/li>/gi;
  let liMatch;

  while ((liMatch = liRegex.exec(scopeHtml)) !== null) {
    const liContent = liMatch[1];
    const linkMatch = liContent.match(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;

    const chapUrl = normalizeUrl(linkMatch[1]);
    if (!chapUrl || seenUrls.has(chapUrl)) continue;
    if (!/(?:chapter|ch|bab|episode|ep)/i.test(chapUrl) && !/(?:chapter|ch|bab|episode|ep)/i.test(linkMatch[2])) {
      continue;
    }

    const titleSpanMatch = liContent.match(/<span[^>]*class=["'][^"']*chapternum[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const dateSpanMatch = liContent.match(/<span[^>]*class=["'][^"']*chapterdate[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);

    const chapTitle = cleanText(titleSpanMatch ? titleSpanMatch[1] : linkMatch[2]);
    const chapDate = cleanText(dateSpanMatch ? dateSpanMatch[1] : '');

    seenUrls.add(chapUrl);
    chapters.push({
      id: chapUrl,
      title: chapTitle || `Chapter ${chapters.length + 1}`,
      endpoint: chapUrl,
      date: chapDate
    });
  }

  return sortChaptersAscending(chapters);
}

var KonmikExtension = {
  async getList(page, query, filters) {
    const url = buildListUrl(page, query, filters);
    const html = await fetchHtml(url);
    const mangaList = parseMangaCards(html);
    return {
      manga_list: mangaList
    };
  },

  async getDetail(slug) {
    const detailUrl = normalizeUrl(slug);
    const html = await fetchHtml(detailUrl);

    const titleMatch =
      html.match(/<h1[^>]*class=["'][^"']*entry-title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i) ||
      html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = cleanText(titleMatch ? titleMatch[1] : 'Unknown Title');

    const thumbBlockMatch =
      html.match(/<div[^>]*class=["'][^"']*thumb[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
      html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["'][^>]*>/i);
    let coverUrl = '';
    if (thumbBlockMatch) {
      if (thumbBlockMatch[1] && thumbBlockMatch[1].includes('<img')) {
        coverUrl = extractImageUrlFromTag(thumbBlockMatch[1]);
      } else {
        coverUrl = normalizeUrl(thumbBlockMatch[1]);
      }
    }

    const descMatch =
      html.match(/<div[^>]*class=["'][^"']*(?:entry-content|sinopsis|synopsis|desc)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const description = descMatch ? cleanText(descMatch[1]) : '';

    const authorMatch = html.match(/(?:Author|Pengarang|Penulis)[\s:]*<\/[^>]+>\s*<[^>]+>([^<]+)</i);
    const artistMatch = html.match(/(?:Artist|Ilustrator)[\s:]*<\/[^>]+>\s*<[^>]+>([^<]+)</i);
    const author = authorMatch ? cleanText(authorMatch[1]) : '';
    const artist = artistMatch ? cleanText(artistMatch[1]) : author;

    const genres = [];
    const genreRegex = /<a[^>]+href=["'][^"']*\/genre\/[^"']+["'][^>]*>([^<]+)<\/a>/gi;
    let gMatch;
    while ((gMatch = genreRegex.exec(html)) !== null) {
      const g = cleanText(gMatch[1]);
      if (g && !genres.includes(g)) genres.push(g);
    }

    const ratingMatch = html.match(/class=["'][^"']*(?:numscore|rating|score)[^"']*["'][^>]*>([0-9.]+)</i);
    const rating = ratingMatch ? cleanText(ratingMatch[1]) : '';

    const chapters = parseChaptersFromDetail(html);

    return {
      title: title,
      cover_url: coverUrl,
      description: description,
      author: author,
      artist: artist,
      rating: rating,
      views: '',
      genres: genres,
      chapters: chapters
    };
  },

  async getChapterImages(endpoint) {
    const chapterUrl = normalizeUrl(endpoint);
    const html = await fetchHtml(chapterUrl);

    const readerMatch =
      html.match(/<div[^>]*id=["']readerarea["'][^>]*>([\s\S]*?)<\/div>\s*(?:<div[^>]*class=["'][^"']*(?:nav|chapter|bottom|comment)[^"']*["']|<\/article>)/i) ||
      html.match(/<div[^>]*id=["']readerarea["'][^>]*>([\s\S]*?)<\/div>/i) ||
      html.match(/<div[^>]*class=["'][^"']*reader-area[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);

    const readerHtml = readerMatch ? readerMatch[1] : html;
    const images = [];
    const seenImgs = new Set();

    // 1. Ekstrak tag <img> di area pembaca
    const imgRegex = /<img[^>]*>/gi;
    let imgMatch;
    while ((imgMatch = imgRegex.exec(readerHtml)) !== null) {
      const imgUrl = extractImageUrlFromTag(imgMatch[0]);
      if (imgUrl && !seenImgs.has(imgUrl)) {
        seenImgs.add(imgUrl);
        images.push(imgUrl);
      }
    }

    // 2. Fallback jika daftar gambar disuntikkan via array JSON/script di halaman chapter
    if (images.length === 0) {
      const jsonArrayMatch = html.match(/["']images["']\s*:\s*\[([\s\S]*?)\]/i);
      if (jsonArrayMatch) {
        const urlRegex = /["'](https?:\/\/[^"'\s]+)["']/gi;
        let uMatch;
        while ((uMatch = urlRegex.exec(jsonArrayMatch[1])) !== null) {
          const imgUrl = normalizeUrl(uMatch[1].replace(/\\\//g, '/'));
          if (imgUrl && !seenImgs.has(imgUrl)) {
            seenImgs.add(imgUrl);
            images.push(imgUrl);
          }
        }
      }
    }

    return images;
  }
};
  
