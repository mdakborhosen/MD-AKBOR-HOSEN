/**
 * Cloudflare Pages Function: /api/search-match-link
 * Enables automated match link generation by team names on md-akbor-hosen.pages.dev
 */

export async function onRequestPost(context: any): Promise<Response> {
  const corsHeaders = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store, no-cache, must-revalidate'
  };

  try {
    const body = await context.request.json().catch(() => ({}));
    const { team1 = '', team2 = '', match = '', query = '', sport = '' } = body || {};

    let t1 = String(team1).trim();
    let t2 = String(team2).trim();
    const rawMatchOrQuery = String(match || query || '')
      .replace(/\b(?:crex|sofascore|espncricinfo|cricbuzz|flashscore|live\s*score|live\s*match|scorecard|cricket|football|soccer)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if ((!t1 || !t2) && rawMatchOrQuery) {
      const parts = rawMatchOrQuery.split(/\s+(?:vs\.?|v\/s|v|-|–|—)\s+/i);
      if (parts.length >= 2) {
        t1 = t1 || parts[0].trim();
        t2 = t2 || parts.slice(1).join(' ').trim();
      }
    }

    if (!t1 && !t2) {
      return new Response(JSON.stringify({ error: 'Team names required' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const combined = `${sport} ${match} ${query} ${t1} ${t2}`.toLowerCase();
    const hasFootballClub = /\b(?:football|soccer|sofascore|fc|cf|sc|fk|sk|united|city|real\s+madrid|barcelona|arsenal|chelsea|liverpool|bayern|juventus|milan|inter|psg)\b/i.test(combined);
    const hasCricketTerm = /\b(?:cricket|crex|t20|odi|test|ipl|bpl|psl|pakistan|sri\s*lanka|india|bangladesh|australia|england|west\s*indies|south\s*africa|new\s*zealand|zimbabwe|afghanistan)\b/i.test(combined);
    const isFb = sport
      ? /football|soccer/i.test(sport)
      : (hasFootballClub || !hasCricketTerm);

    const cleanSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    let directUrl = '';

    if (isFb) {
      try {
        const q = encodeURIComponent(`${t1} ${t2}`.trim());
        const sfRes = await fetch(`https://api.sofascore.com/api/v1/search/all?q=${q}`, {
          headers: { Accept: 'application/json' }
        });
        if (sfRes.ok) {
          const json: any = await sfRes.json();
          const results = Array.isArray(json?.results) ? json.results : [];
          const evHit = results.find((item: any) => item?.type === 'event' && item?.entity);
          if (evHit?.entity?.id) {
            directUrl = `https://www.sofascore.com/football/match/${cleanSlug(t1)}-${cleanSlug(t2)}/${evHit.entity.id}#id:${evHit.entity.id}`;
          }
        }
      } catch {}
      if (!directUrl) {
        directUrl = `https://www.sofascore.com/football/match/${cleanSlug(t1)}-${cleanSlug(t2)}`;
      }
    } else {
      directUrl = `https://crex.com/cricket-live-score/${cleanSlug(t1)}-vs-${cleanSlug(t2)}`;
    }

    return new Response(
      JSON.stringify({
        success: true,
        team1: t1,
        team2: t2,
        sport: isFb ? 'football' : 'cricket',
        matchUrl: directUrl,
        directUrl,
        url: directUrl,
        source: isFb ? 'sofascore' : 'crex'
      }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Search failed' }), {
      status: 500,
      headers: corsHeaders
    });
  }
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400'
    }
  });
}
