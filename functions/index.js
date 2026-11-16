/**
 * Root route — the shell lives at /shell/ (build output is web/).
 */
export function onRequest() {
  return new Response(null, {
    status: 302,
    headers: { Location: '/shell/' },
  });
}
