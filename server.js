const port = Number(process.env.PORT ?? 3001);

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8"
};

const publicDir = new URL("./public/", import.meta.url);
const clientConfig = {
  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? ""
};

function resolvePath(pathname) {
  if (pathname === "/") {
    return "index.html";
  }

  return pathname.replace(/^\/+/, "");
}

function contentTypeFor(pathname) {
  const extension = pathname.slice(pathname.lastIndexOf("."));
  return mimeTypes[extension] ?? "text/plain; charset=utf-8";
}

Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/api/config") {
      return Response.json(clientConfig);
    }

    const assetPath = resolvePath(url.pathname);
    const file = Bun.file(new URL(assetPath, publicDir));

    if (!(await file.exists())) {
      return new Response("Not found", { status: 404 });
    }

    return new Response(file, {
      headers: {
        "Content-Type": contentTypeFor(assetPath)
      }
    });
  }
});

console.log(`Life to-do list running on http://localhost:${port}`);
