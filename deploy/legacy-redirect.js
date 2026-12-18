// Navigation-only migration. Never redirect API calls or credential-bearing POST bodies.
// Keep pointing at the live legacy site until the new `marketlab` Pages project is published and accepted.
// After that cutover, change destination to https://quantdash-marketlab.pages.dev/ — do not deploy over marketlab-web.
const destination = 'https://marketlab-web.pages.dev/';
export default {
  async fetch(request) {
    const original = new URL(request.url);
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
    if (!['GET', 'HEAD'].includes(request.method) || original.pathname.startsWith('/api/')) {
      return Response.json({ status: 'error', movedTo: destination, stdout: ['量研台已迁移，请打开 ' + destination + ' 并重新设置本页行情密钥。'] }, { status: 410, headers });
    }
    const target = new URL(destination);
    target.pathname = original.pathname;
    target.search = original.search;
    return new Response(null, { status: 308, headers: { ...headers, Location: target.href } });
  }
};
