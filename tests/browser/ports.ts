/**
 * Ports for the browser suites. They are read only from MONOLITH_TEST_*
 * variables, so a shell or script that sets WEB_PORT or API_PORT for
 * `npm run dev` cannot point a test run at another program.
 */
function port(name: string, fallback: number) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 1024 || value > 65535)
    throw new Error(`${name} is not a usable port`);
  if (value === 8787 || value === 8788)
    throw new Error(`${name} must not be 8787 or 8788`);
  return value;
}
function server(prefix: string, webPort: number, apiPort: number) {
  const web = port(`${prefix}_WEB_PORT`, webPort);
  return {
    web,
    api: port(`${prefix}_API_PORT`, apiPort),
    origin: `http://localhost:${web}`,
  };
}
export const standard = server("MONOLITH_TEST", 5373, 8941);
export const intelligence = server("MONOLITH_TEST_INTELLIGENCE", 5473, 8942);
export const csp = {
  ...server("MONOLITH_TEST_CSP", 5573, 8943),
  pages: port("MONOLITH_TEST_CSP_PAGES_PORT", 5175),
};
/** A server that is already running is used only when asked for. */
export const reuseExistingServer =
  process.env.MONOLITH_TEST_REUSE_SERVER === "1";
