const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function isAllowedGitHubStarsUrl(rawUrl) {
  let target;
  try {
    target = new URL(rawUrl);
  } catch {
    return null;
  }
  if (target.protocol !== "https:" || target.hostname !== "github.com") {
    return null;
  }
  const path = target.pathname;
  const isUserTab = /^\/[A-Za-z0-9-]+$/.test(path) && target.searchParams.get("tab") === "stars";
  const isStarList = /^\/stars\/[A-Za-z0-9-]+(?:\/lists\/[A-Za-z0-9_.-]+)?$/.test(path);
  if (!isUserTab && !isStarList) {
    return null;
  }
  return target;
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "GET") {
      return new Response("Method Not Allowed", { status: 405, headers: CORS_HEADERS });
    }

    const reqUrl = new URL(request.url);
    const targetParam = reqUrl.searchParams.get("url") || "";
    const target = isAllowedGitHubStarsUrl(targetParam);
    if (!target) {
      return new Response(
        JSON.stringify({ error: "Only public github.com Stars and Star List URLs are allowed." }),
        {
          status: 403,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
        }
      );
    }

    const upstream = await fetch(target.toString(), {
      headers: {
        "User-Agent": "github-stars-share-worker/1.0",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
      },
      cf: { cacheTtl: 120, cacheEverything: true },
    });

    const body = await upstream.text();
    return new Response(body, {
      status: upstream.status,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": upstream.headers.get("content-type") || "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=120",
      },
    });
  },
};
